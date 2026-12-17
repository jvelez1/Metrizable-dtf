//! One tab at a time, with manual pairing or an explicitly enabled Live credential. Never load current.mdtf for a read.
use super::garment_live;
use super::proposal::{patch, patch_with_studio, screened, Proposal, Settings};
use super::{error, Reply};
use std::io::Read;
use std::time::{Duration, Instant};

const PAIR: Duration = Duration::from_secs(120);
const SESSION: Duration = Duration::from_secs(900);
const LEASE: Duration = Duration::from_secs(15);
pub const LIMIT: usize = 2048;
pub const PREVIEW: usize = 1_398_100;

fn bounded_png(s: &str) -> bool {
    // Only the trusted editor may publish a PNG. Bound encoded length and IHDR dimensions.
    if s.len() < 44 || s.len() > PREVIEW || s.len() % 4 != 0 || !s.is_ascii() {
        return false;
    }
    let alphabet = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    if !s
        .bytes()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/' | b'='))
    {
        return false;
    }
    let mut header = Vec::new();
    for group in s.as_bytes()[..32].chunks_exact(4) {
        let mut v = 0u32;
        for c in group {
            let Some(i) = alphabet.iter().position(|k| k == c) else {
                return false;
            };
            v = v * 64 + i as u32;
        }
        header.extend_from_slice(&v.to_be_bytes()[1..]);
    }
    header.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        && header[16..]
            .chunks_exact(4)
            .all(|d| (1..=1024).contains(&u32::from_be_bytes(d.try_into().unwrap())))
}

pub fn hex(s: &str, len: usize) -> bool {
    s.len() == len && s.bytes().all(|b| b.is_ascii_hexdigit())
}

pub(super) fn random(bytes: usize) -> Result<String, u16> {
    let mut buf = vec![0; bytes];
    std::fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut buf))
        .map_err(|_| 503u16)?;
    Ok(buf.iter().map(|b| format!("{b:02x}")).collect())
}

fn ok(data: String) -> Reply {
    (200, "text/plain", data.into_bytes())
}

fn invalid(code: &str) -> Reply {
    (409, "text/plain", code.as_bytes().to_vec())
}

#[derive(Debug, PartialEq)]
struct Snapshot {
    seq: u64,
    revision: u64,
    sample: bool,
    source: u32,
    save: u32,
    render: u32,
    warnings: u32,
    cursor: u32,
    count: u32,
    settings: Settings,
    studio: Option<romy_dtf::live_effects::Studio>,
    garment: Option<garment_live::Garment>,
}

const SHAPES: [&str; 9] = [
    "circle",
    "square",
    "diamond",
    "rhombus",
    "ellipse",
    "lines",
    "crosshatch",
    "stochastic",
    "custom",
];
// Name, limits and whether the value is in micrometres. Same order as the render command.
pub const LATER: [(&str, u32, u32, bool); 9] = [
    ("shadows", 0, 100, false),
    ("highlights", 0, 100, false),
    ("detail", 0, 100, false),
    ("detailWidth", 50, 2000, true),
    ("edge", 0, 100, false),
    ("dot", 50, 2000, true),
    ("wear", 0, 100, false),
    ("wearSize", 200, 20_000, true),
    ("seed", 0, 9999, false),
];
const CODES: [&str; 12] = [
    "confirm_width",
    "icc",
    "low_output_ppi",
    "low_source_ppi",
    "sheet_size",
    "empty",
    "no_clear_pixels",
    "partial_or_screen",
    "aligned_screen",
    "size",
    "lpi",
    "render",
];
fn parse(text: &str) -> Option<Snapshot> {
    let (text, garment) = match text.split_once(" | ") {
        Some((base, data)) => (base, Some(garment_live::parse(data)?)),
        None => (text, None),
    };
    let mut parts = text.split(' ');
    let seq = parts.next()?.parse().ok()?;
    let revision = parts.next()?.parse().ok()?;
    let values: Vec<u32> = parts.map(str::parse).collect::<Result<_, _>>().ok()?;
    let [sample, source, save, render, warnings, cursor, count, rest @ ..] = values.as_slice()
    else {
        return None;
    };
    let (print, extension) = rest.split_at_checked(19)?;
    let settings: Settings = print.try_into().ok()?;
    let studio = if extension.is_empty() {
        None
    } else {
        Some(romy_dtf::live_effects::Studio::parse(
            extension,
            *source != 0,
        )?)
    };
    let [w, h, ppi, lpi, angle, flags, tolerance, rgb, reduction, shape, later @ ..] = settings;
    if seq == 0
        || *count > 100
        || cursor >= count
        || *sample > 1
        || *source > 16384
        || *save > 2
        || *render > 3
        || *warnings >= 1 << CODES.len()
        || !(1000..=2_000_000).contains(&w)
        || h == 0
        || h > 200_000_000
        || !(72..=1200).contains(&ppi)
        || !(1..=200).contains(&lpi)
        || angle > 180
        || flags > 255
        || tolerance > 100
        || rgb > 0xffffff
        || reduction > 100
        || shape as usize >= SHAPES.len()
        || later
            .iter()
            .zip(LATER)
            .any(|(v, (_, min, max, _))| !(min..=max).contains(v))
    {
        return None;
    }
    Some(Snapshot {
        seq,
        revision,
        sample: *sample != 0,
        source: *source,
        save: *save,
        render: *render,
        warnings: *warnings,
        cursor: *cursor,
        count: *count,
        settings,
        studio,
        garment,
    })
}

impl Snapshot {
    fn export_plan(&self, action: &str, fields: &str) -> Option<romy_dtf::Plan> {
        if action == "garment_export" {
            if self.save == 2 || self.render == 0 {
                return None;
            }
            return self
                .garment
                .as_ref()?
                .plans
                .get(fields.parse::<usize>().ok()?)
                .copied()
                .flatten();
        }
        let [w, h, ppi, lpi, ..] = self.settings;
        if !self.exportable() {
            return None;
        }
        romy_dtf::plan(w, h, ppi, lpi, screened(&self.settings)).ok()
    }
    fn exportable(&self) -> bool {
        self.save != 2
            && matches!(self.render, 1 | 2)
            && self.warnings & (1 | (1 << 5) | (7 << 9)) == 0
    }

    fn json(&self, id: &str, age: u128, op: &str) -> String {
        let [w, h, ppi, lpi, angle, flags, tolerance, rgb, reduction, shape, later @ ..] =
            self.settings;
        let width = w as f64 / 1000.;
        let height = h as f64 / 1000.;
        let png = self.source != 0;
        let kind = if png { "png" } else { "svg" };
        let save = ["sample", "saved", "pending"][self.save as usize];
        let render = ["pending", "draft", "exact", "failed"][self.render as usize];
        let base = format!(
            r#""documentId":"{id}","sequence":"{}","revision":"{}","ageMs":{age},"render":"{render}","save":"{save}""#,
            self.seq, self.revision
        );
        let mut warnings = self.warnings;
        let output = match romy_dtf::plan(w, h, ppi, lpi, screened(&self.settings)) {
            Ok(p) => format!(r#""widthPx":{},"heightPx":{}"#, p.width, p.height),
            Err(code) => {
                warnings |= if code == 2 { 1 << 10 } else { 1 << 9 };
                r#""widthPx":null,"heightPx":null"#.into()
            }
        };
        let source = if png {
            format!(
                r#","effectiveSourcePpi":{:.2}"#,
                self.source as f64 * 25.4 / width
            )
        } else {
            String::new()
        };
        let size = format!(r#""widthMm":{width},"heightMm":{height},"ppi":{ppi},{output}{source}"#);
        let screen = flags & 8 != 0;
        let pattern = SHAPES[shape as usize];
        let later: String = later
            .iter()
            .zip(LATER)
            .map(|(v, (name, _, _, um))| {
                format!(r#","{name}":{}"#, *v as f64 / if um { 1000. } else { 1. })
            })
            .collect();
        let details = match op {
            "state" => format!(
                r##""sample":{},"source":"{kind}","settings":{{"width":{width},"ppi":{ppi},"lpi":{lpi},"angle":{angle},"reduction":{reduction},"shape":"{pattern}","black":{},"white":{},"custom":{},"color":"#{rgb:06x}","tolerance":{tolerance},"screen":{screen},"fine":{},"glow":{},"smooth":{},"clean":{}{later}}}"##,
                self.sample,
                flags & 1 != 0,
                flags & 2 != 0,
                flags & 4 != 0,
                flags & 16 != 0,
                flags & 32 != 0,
                flags & 64 != 0,
                flags & 128 != 0
            ),
            "measure" if screen && shape == romy_dtf::STOCHASTIC => {
                // The printed size. The settings in document_state hold the requested one.
                let dot = romy_dtf::dot_pixels(self.settings[15], ppi);
                let mm = (dot as f64 * 254_000. / ppi as f64).round() / 10_000.;
                format!(r#"{size},"dotPx":{dot},"dotMm":{mm},"shape":"{pattern}""#)
            }
            "measure" if screen => {
                format!(r#"{size},"lpi":{lpi},"angle":{angle},"shape":"{pattern}""#)
            }
            "measure" => size,
            _ => {
                let issues = CODES
                    .iter()
                    .enumerate()
                    .filter(|(i, _)| warnings & (1 << i) != 0)
                    .map(|(i, c)| {
                        let level = if i >= 9 || (i == 5 && self.render == 2) {
                            "error"
                        } else {
                            "warning"
                        };
                        format!(r#"{{"code":"{c}","severity":"{level}"}}"#)
                    })
                    .collect::<Vec<_>>()
                    .join(",");
                format!(
                    r#"{size},"profile":"dtf-reference","supplierVerified":false,"pixelChecksPending":{},"issues":[{issues}]"#,
                    self.render != 2
                )
            }
        };
        format!("{{{base},{details}}}")
    }
}

struct Link {
    live: bool,
    owner: String,
    id: String,
    key: String,
    code: String,
    expires: Instant,
    updated: Instant,
    snapshot: Option<Snapshot>,
    preview: Option<(Instant, String)>,
    mockup: Option<(Instant, String)>,
    proposal: Option<Proposal>,
}
#[derive(Default)]
pub struct Bridge(Option<Link>);

impl Bridge {
    // A web bearer authorizes the tab. A separate local credential authorizes
    // the adapter. Neither party learns the other credential.
    pub fn attach(
        &mut self,
        live: &super::live::Live,
        owner: &str,
        data: &[u8],
        revision: u64,
        now: Instant,
    ) -> Reply {
        let Some(s) = std::str::from_utf8(data).ok().and_then(parse) else {
            return error(422);
        };
        if s.revision != revision || s.save == 2 {
            return invalid("conflict");
        }
        if let Some(link) = self
            .0
            .as_ref()
            .filter(|l| now < l.expires && now.duration_since(l.updated) < LEASE)
        {
            if link.live && link.owner == owner && link.key == live.key {
                return self.handle(true, owner, "sync", data, revision, now);
            }
            return invalid("in_use");
        }
        let Ok(id) = random(16) else {
            return error(503);
        };
        self.0 = Some(Link {
            live: true,
            owner: owner.to_owned(),
            key: live.key.clone(),
            code: String::new(),
            id,
            snapshot: Some(s),
            updated: now,
            expires: now + SESSION,
            preview: None,
            mockup: None,
            proposal: None,
        });
        ok("active".into())
    }

    pub fn publish(
        &mut self,
        live: &super::live::Live,
        owner: &str,
        body: &[u8],
        revision: u64,
        now: Instant,
    ) -> Reply {
        let Some(link) = self.0.as_mut().filter(|l| {
            l.live
                && l.owner == owner
                && l.key == live.key
                && now < l.expires
                && now.duration_since(l.updated) < LEASE
        }) else {
            return error(403);
        };
        let Some(s) = &link.snapshot else {
            return invalid("stale");
        };
        let Some((id, png)) = body.split_at_checked(32) else {
            return error(422);
        };
        let Some(p) = link.proposal.as_mut().filter(|p| {
            matches!(p.action.as_str(), "export" | "garment_export")
                && p.id.as_bytes() == id
                && p.status == "rendering"
                && p.fresh(now)
                && p.base == format!("{} {} {}", link.id, s.seq, revision)
        }) else {
            return invalid("stale");
        };
        if s.revision != revision || s.export_plan(&p.action, &p.fields).is_none() {
            return invalid("conflict");
        }
        let Some(plan) = s.export_plan(&p.action, &p.fields) else {
            return error(422);
        };
        // The authenticated editor sends the fixed RGBA8 + sRGB + pHYs layout in src/png.ts.
        if png.len() < 91
            || !png.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
            || png[16..20] != plan.width.to_be_bytes()
            || png[20..24] != plan.height.to_be_bytes()
            || png[24..26] != [8, 6]
            || &png[37..41] != b"sRGB"
            || &png[50..54] != b"pHYs"
            || png[54..58] != plan.ppm.to_be_bytes()
            || png[58..62] != plan.ppm.to_be_bytes()
            || png[62] != 1
            || &png[71..75] != b"IDAT"
            || !png.ends_with(b"IEND\xaeB`\x82")
        {
            return error(422);
        }
        if live.publish(&p.id, png).is_err() {
            p.status = "failed";
            return error(500);
        }
        p.status = "generated";
        ok(format!("RomyDTF-{}.png", p.id))
    }

    pub fn handle(
        &mut self,
        editor: bool,
        key: &str,
        op: &str,
        body: &[u8],
        revision: u64,
        now: Instant,
    ) -> Reply {
        let Ok(input) = std::str::from_utf8(body) else {
            return error(422);
        };
        if !hex(key, 64) {
            return error(401);
        }
        if self
            .0
            .as_ref()
            .is_some_and(|s| now >= s.expires || now.duration_since(s.updated) >= LEASE)
        {
            self.0 = None;
        }
        if editor && op == "open" && input.is_empty() {
            if self.0.is_some() {
                return invalid("in_use");
            }
            let (Ok(id), Ok(code)) = (random(16), random(4)) else {
                return error(503);
            };
            self.0 = Some(Link {
                live: false,
                owner: key.into(),
                id,
                key: String::new(),
                code,
                expires: now + PAIR,
                updated: now,
                snapshot: None,
                preview: None,
                mockup: None,
                proposal: None,
            });
            return ok("waiting".into());
        }
        let Some(link) = &mut self.0 else {
            return invalid("not_shared");
        };
        if editor {
            if key != link.owner {
                return error(403);
            }
            if link.live {
                link.expires = now + SESSION;
                if op == "export_generated" {
                    return error(403);
                }
            }
            if op == "stop" {
                self.0 = None;
                return ok("stopped".into());
            }
            if op == "poll" && link.snapshot.is_none() {
                link.updated = now;
                return ok(if link.key.is_empty() {
                    "waiting".into()
                } else {
                    link.code.clone()
                });
            }
            if link.key.is_empty() {
                return error(403);
            }
            if matches!(
                op,
                "export_begin"
                    | "export_tick"
                    | "export_generated"
                    | "export_failed"
                    | "export_cancelled"
            ) {
                let Some(s) = &link.snapshot else {
                    return error(403);
                };
                let Some(p) = link.proposal.as_mut().filter(|p| {
                    matches!(p.action.as_str(), "export" | "garment_export")
                        && p.id == input
                        && p.fresh(now)
                        && p.base == format!("{} {} {}", link.id, s.seq, revision)
                }) else {
                    return invalid("stale");
                };
                if s.revision != revision || s.export_plan(&p.action, &p.fields).is_none() {
                    return invalid("conflict");
                }
                p.status = match (op, p.status) {
                    ("export_begin", "requested") | ("export_tick", "rendering") => "rendering",
                    ("export_generated", "rendering") => "generated",
                    ("export_failed", "rendering") => "failed",
                    ("export_cancelled", "rendering") => "cancelled",
                    _ => return invalid("stale"),
                };
                link.updated = now;
                return ok(p.status.into());
            }
            if op == "decline" {
                let Some(p) = link.proposal.as_mut().filter(|p| p.id == input) else {
                    return invalid("stale");
                };
                if !matches!(p.status, "review" | "requested") {
                    return invalid("stale");
                }
                p.status = "declined";
                return ok("declined".into());
            }
            if op == "garment_hide" && link.live {
                link.mockup = None;
                return ok("hidden".into());
            }
            if op == "image" || (link.live && op == "garment_image") {
                let Some(current) = &link.snapshot else {
                    return error(403);
                };
                let Some((version, png)) = input.split_once('\n') else {
                    return error(422);
                };
                if current.revision != revision
                    || !matches!(current.render, 1 | 2)
                    || current.save == 2
                    || parse(version).as_ref() != Some(current)
                {
                    return invalid("stale");
                }
                if !bounded_png(png) {
                    return error(422);
                }
                if op == "garment_image" {
                    link.mockup = Some((now, png.into()))
                } else {
                    link.preview = Some((now, png.into()))
                }
                return ok("shared".into());
            }
            if op == "hide" {
                link.preview = None;
                return ok("hidden".into());
            }
            let data = match op {
                "grant" if link.snapshot.is_none() => {
                    let Some((code, data)) = input.split_once(' ') else {
                        return error(422);
                    };
                    if code != link.code {
                        return error(403);
                    }
                    data
                }
                "sync" if link.snapshot.is_some() => input,
                _ => return error(403),
            };
            let Some(snapshot) = parse(data) else {
                return error(422);
            };
            if !link.live && (snapshot.studio.is_some() || snapshot.garment.is_some()) {
                return error(422);
            }
            if snapshot.revision != revision {
                return invalid("conflict");
            }
            if let Some(old) = &link.snapshot {
                if snapshot.seq < old.seq
                    || (snapshot.seq == old.seq
                        && (snapshot.settings != old.settings
                            || snapshot.studio != old.studio
                            || snapshot.garment != old.garment))
                {
                    return invalid("stale");
                }
            } else {
                link.expires = now + SESSION;
            }
            if link.snapshot.as_ref() != Some(&snapshot) {
                link.preview = None;
                link.mockup = None;
            }
            let base = format!("{} {} {}", link.id, snapshot.seq, snapshot.revision);
            link.snapshot = Some(snapshot);
            link.updated = now;
            if let Some(p) = &mut link.proposal {
                if matches!(p.status, "review" | "requested") {
                    if p.base != base || !p.fresh(now) {
                        p.status = "expired"
                    } else {
                        return ok(p.message());
                    }
                }
            }
            return ok("active".into());
        }
        if op == "connect" && input.is_empty() && link.snapshot.is_none() {
            if !link.key.is_empty() && link.key != key {
                return invalid("in_use");
            }
            link.key = key.to_owned();
            return ok(format!(
                r#"{{"compare":"{}","status":"approve_in_editor"}}"#,
                link.code
            ));
        }
        if link.key != key {
            return error(403);
        }
        let Some(snapshot) = &link.snapshot else {
            return invalid("approval_required");
        };
        if link.live && op == "connect" {
            return ok(r#"{"status":"live"}"#.into());
        }
        if op == "status" {
            let Some(p) = link.proposal.as_mut().filter(|p| p.id == input) else {
                return invalid("stale");
            };
            if matches!(p.status, "review" | "requested" | "rendering")
                && (!p.fresh(now) || snapshot.revision != revision)
            {
                p.status = "expired"
            }
            return ok(p.receipt());
        }
        if snapshot.revision != revision {
            return invalid("conflict");
        }
        let current = format!("{} {} {}", link.id, snapshot.seq, snapshot.revision);
        let (target, extra) = input.split_once('\n').unwrap_or((input, ""));
        if op != "state" && target != current {
            return invalid("stale");
        }
        if op == "apply" {
            let Some(p) = link.proposal.as_mut().filter(|p| {
                p.id == extra && p.action == "edit" && p.base == current && p.fresh(now)
            }) else {
                return invalid("stale");
            };
            if p.status == "review" {
                p.status = "requested"
            }
            return ok(p.receipt());
        }
        let garment_op = op.starts_with("garment_");
        if garment_op && (!link.live || snapshot.garment.is_none()) {
            return invalid("live_required");
        }
        if op == "garment_preview" {
            return match &link.mockup {
                Some((time, png)) if now.duration_since(*time) < Duration::from_secs(60) => {
                    ok(png.clone())
                }
                _ => invalid("share_preview_in_editor"),
            };
        }
        if garment_op && !garment_live::valid(op, extra) {
            return invalid("invalid_patch");
        }
        if op == "edit" && !link.live {
            return invalid("live_required");
        }
        if garment_op || matches!(op, "propose" | "edit" | "undo" | "redo" | "export") {
            if matches!(op, "export" | "garment_export")
                && snapshot.export_plan(op, extra).is_none()
            {
                return invalid("check_export_in_editor");
            }
            let action = if op == "propose" { "edit" } else { op };
            if !garment_op && action != "edit" && !extra.is_empty() {
                return error(422);
            }
            if (op == "undo" && snapshot.cursor == 0)
                || (op == "redo" && snapshot.cursor + 1 == snapshot.count)
            {
                return invalid("history_unavailable");
            }
            if snapshot.save == 2 || snapshot.render == 0 {
                return invalid("draft_pending");
            }
            if let Some(p) = &link.proposal {
                if p.base == current
                    && matches!(op, "export" | "garment_export")
                    && p.action == op
                    && p.fields == extra
                    && p.status == "generated"
                {
                    return ok(p.receipt());
                }
                if p.base == current
                    && p.fresh(now)
                    && matches!(p.status, "review" | "requested" | "rendering")
                {
                    return if p.fields == extra
                        && p.action == action
                        && !(op == "edit" && p.status == "review")
                    {
                        ok(p.receipt())
                    } else {
                        invalid("review_pending")
                    };
                }
            }
            if (op == "edit"
                && patch_with_studio(snapshot.settings, extra, snapshot.studio.as_ref()).is_none())
                || (op == "propose" && patch(snapshot.settings, extra).is_none())
            {
                return invalid("invalid_patch");
            }
            let Ok(id) = random(16) else {
                return error(503);
            };
            let p = Proposal {
                id,
                base: current,
                action: action.into(),
                fields: extra.into(),
                status: if op == "propose" {
                    "review"
                } else {
                    "requested"
                },
                created: now,
            };
            let reply = ok(p.receipt());
            link.proposal = Some(p);
            return reply;
        }
        if op == "preview" {
            if link.live {
                return match &link.preview {
                    Some((time, png)) if now.duration_since(*time) < Duration::from_secs(60) => {
                        ok(png.clone())
                    }
                    _ => invalid("share_preview_in_editor"),
                };
            }
            return match link.preview.take() {
                Some((time, png)) if now.duration_since(time) < Duration::from_secs(60) => ok(png),
                _ => invalid("share_preview_in_editor"),
            };
        }
        if !matches!(op, "state" | "measure" | "preflight") {
            return error(404);
        }
        let mut response =
            snapshot.json(&link.id, now.duration_since(link.updated).as_millis(), op);
        if op == "state" {
            response.pop();
            if link.live {
                if let Some(g) = &snapshot.garment {
                    response.push_str(r#","garment":"#);
                    response.push_str(&g.json);
                }
                if let Some(studio) = &snapshot.studio {
                    response.push_str(r#","studio":"#);
                    response.push_str(&studio.json());
                }
            }
            response.push_str(&format!(
                r#","live":{},"canUndo":{},"canRedo":{}}}"#,
                link.live,
                snapshot.cursor > 0,
                snapshot.cursor + 1 < snapshot.count
            ));
        }
        ok(response)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SNAP: &str =
        "1 42 1 0 0 1 0 0 1 254000 127000 300 35 22 8 18 123456 35 0 35 35 100 220 0 250 0 3000 1";
    fn setup() -> (Bridge, Instant, String, String, String) {
        let mut b = Bridge::default();
        let now = Instant::now();
        let a = "a".repeat(64);
        let c = "c".repeat(64);
        let call = |b: &mut Bridge, e: bool, k: &str, o: &str, d: &str| {
            b.handle(e, k, o, d.as_bytes(), 42, now)
        };
        assert_eq!(call(&mut b, false, &c, "connect", "").0, 409);
        assert_eq!(call(&mut b, true, &a, "open", "").0, 200);
        assert_eq!(call(&mut b, false, &c, "connect", "").0, 200);
        assert_eq!(call(&mut b, false, &c, "state", "").0, 409);
        assert_eq!(call(&mut b, true, &"f".repeat(64), "poll", "").0, 403);
        let code = String::from_utf8(call(&mut b, true, &a, "poll", "").2).unwrap();
        assert_eq!(
            call(&mut b, true, &a, "grant", &format!("{code} {SNAP}")).0,
            200
        );
        let id = b.0.as_ref().unwrap().id.clone();
        (b, now, a, c, format!("{id} 1 42"))
    }
    #[test]
    fn live_is_scoped_to_the_credential_tab_and_revision() {
        let (mut bridge, now, owner, client, base) = setup();
        let other = "e".repeat(64);
        let live = super::super::live::Live {
            key: client.clone(),
            directory: Default::default(),
        };
        let edit = "280000 - - - - - - - - - - - - - - - - - - - - - - - -";
        assert_eq!(
            bridge
                .handle(
                    false,
                    &client,
                    "edit",
                    format!("{base}\n{edit}").as_bytes(),
                    42,
                    now
                )
                .2,
            b"live_required"
        );
        assert_eq!(bridge.handle(true, &owner, "stop", b"", 42, now).0, 200);
        assert_eq!(
            bridge.attach(&live, &owner, SNAP.as_bytes(), 43, now).0,
            409
        );
        assert_eq!(
            bridge.attach(&live, &owner, SNAP.as_bytes(), 42, now).0,
            200
        );
        let id = bridge.0.as_ref().unwrap().id.clone();
        assert_eq!(
            bridge.attach(&live, &other, SNAP.as_bytes(), 42, now).2,
            b"in_use"
        );
        assert_eq!(bridge.handle(false, &other, "connect", b"", 42, now).0, 403);
        assert_eq!(bridge.handle(false, &other, "state", b"", 42, now).0, 403);
        assert_eq!(bridge.handle(true, &other, "stop", b"", 42, now).0, 403);
        let body = format!("{id} 1 42\n{edit}");
        let requested = bridge.handle(false, &client, "edit", body.as_bytes(), 42, now);
        assert_eq!(requested.0, 200);
        assert_eq!(
            bridge.handle(false, &client, "edit", body.as_bytes(), 42, now),
            requested
        );
        let msg = bridge.attach(&live, &owner, SNAP.as_bytes(), 42, now);
        assert!(String::from_utf8(msg.2)
            .unwrap()
            .ends_with(&format!(" edit requested {edit}")));
        let updated = SNAP.replacen("1 42", "2 43", 1);
        assert_eq!(
            bridge
                .handle(true, &owner, "sync", updated.as_bytes(), 43, now)
                .2,
            b"active"
        );
        assert_eq!(
            bridge
                .handle(false, &client, "edit", body.as_bytes(), 43, now)
                .2,
            b"stale"
        );
        assert_eq!(
            bridge
                .handle(false, &client, "state", b"", 43, now + LEASE)
                .2,
            b"not_shared"
        );
        assert_eq!(
            bridge
                .attach(&live, &owner, updated.as_bytes(), 43, now + LEASE)
                .0,
            200
        );
        assert_ne!(bridge.0.unwrap().id, id);
    }

    #[test]
    fn read_scope_and_expiry() {
        let (mut b, now, a, c, base) = setup();
        let result =
            String::from_utf8(b.handle(false, &c, "measure", base.as_bytes(), 42, now).2).unwrap();
        assert!(result.contains("\"widthPx\":3000,\"heightPx\":1500"));
        assert!(!result.contains("effectiveSourcePpi") && !result.contains(&a));
        assert_eq!(b.handle(false, &a, "state", b"", 42, now).0, 403);
        assert_eq!(b.handle(false, &c, "state", b"", 43, now).0, 409);
        assert_eq!(b.handle(false, &c, "measure", b"old", 42, now).0, 409);
        assert_eq!(
            b.handle(
                true,
                &a,
                "sync",
                SNAP.replace("254000", "123000").as_bytes(),
                42,
                now
            )
            .0,
            409
        );
        assert_eq!(b.handle(false, &c, "state", b"", 42, now + LEASE).0, 409);
    }
    #[test]
    fn proposals_are_isolated() {
        let (mut b, now, a, c, base) = setup();
        let body = format!("{base}\n280000 - - - - - - - - - - - - - - - - - - - - - - - -");
        let p = b.handle(false, &c, "propose", body.as_bytes(), 42, now);
        assert_eq!(p.0, 200);
        assert_eq!(
            b.handle(false, &c, "propose", body.as_bytes(), 42, now).2,
            p.2
        );
        let review = b.handle(true, &a, "sync", SNAP.as_bytes(), 42, now);
        assert!(String::from_utf8(review.2)
            .unwrap()
            .contains("edit review 280000"));
        let link = b.0.as_ref().unwrap();
        assert_eq!(link.snapshot.as_ref().unwrap().settings[0], 254000);
        let id = link.proposal.as_ref().unwrap().id.clone();
        assert_eq!(b.handle(true, &a, "decline", id.as_bytes(), 42, now).0, 200);
        assert_eq!(
            b.handle(true, &a, "sync", SNAP.as_bytes(), 42, now).2,
            b"active"
        );
    }
    #[test]
    fn one_shot_preview() {
        let (mut b, now, a, c, base) = setup();
        let image=format!("{SNAP}\niVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg==");
        assert_eq!(
            b.handle(false, &c, "preview", base.as_bytes(), 42, now).0,
            409
        );
        assert_eq!(
            b.handle(false, &c, "image", image.as_bytes(), 42, now).0,
            409
        );
        assert_eq!(
            b.handle(true, &a, "image", image.as_bytes(), 42, now).0,
            200
        );
        assert_eq!(
            b.handle(false, &c, "preview", base.as_bytes(), 42, now).0,
            200
        );
        assert_eq!(
            b.handle(false, &c, "preview", base.as_bytes(), 42, now).0,
            409
        );
        assert_eq!(
            b.handle(true, &a, "image", image.as_bytes(), 42, now).0,
            200
        );
        assert_eq!(
            b.handle(
                true,
                &a,
                "sync",
                SNAP.replacen("1 42", "2 42", 1).as_bytes(),
                42,
                now
            )
            .0,
            200
        );
        assert!(b.0.unwrap().preview.is_none());
        assert!(!bounded_png(&"a".repeat(48)));
    }
    #[test]
    fn editor_commit_requires_exact_request_and_is_once_only() {
        let (mut b, now, a, c, base) = setup();
        let dir = std::env::temp_dir().join(random(16).unwrap());
        std::fs::create_dir(&dir).unwrap();
        let req = format!("{base}\n280000 - - - - - - - - - - - - - - - - - - - - - - - -");
        assert_eq!(b.handle(false, &c, "undo", base.as_bytes(), 42, now).0, 409);
        assert_eq!(
            b.handle(false, &c, "propose", req.as_bytes(), 42, now).0,
            200
        );
        let id = b.0.as_ref().unwrap().proposal.as_ref().unwrap().id.clone();
        let mut data = id.as_bytes().to_vec();
        data.extend_from_slice(b"MDTF1\n\0\0\0\x02{}art");
        data.extend_from_slice(&[0; 32]);
        let mut rev = 42;
        assert_eq!(b.commit(&a, &data, &mut rev, &dir, now).0, 409);
        let apply = format!("{base}\n{id}");
        assert_eq!(
            b.handle(false, &c, "apply", apply.as_bytes(), 42, now).0,
            200
        );
        assert_eq!(b.commit(&c, &data, &mut rev, &dir, now).0, 403);
        assert_eq!(b.commit(&a, &data, &mut 43, &dir, now).0, 409);
        assert_eq!(b.commit(&a, &data, &mut rev, &dir, now + LEASE).0, 403);
        assert_eq!(b.commit(&a, &data, &mut rev, &dir, now).0, 200);
        assert_eq!(b.commit(&a, &data, &mut rev, &dir, now).0, 200);
        assert_eq!(rev, 43);
        assert_eq!(crate::catalog::current(&dir).unwrap(), &data[32..]);
        assert!(
            String::from_utf8(b.handle(false, &c, "status", id.as_bytes(), 43, now).2)
                .unwrap()
                .contains("applied")
        );
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn export_approval_guards_output_and_retries() {
        let (mut b, now, a, c, base) = setup();
        for warning in [1, 32, 512] {
            b.0.as_mut().unwrap().snapshot.as_mut().unwrap().warnings = warning;
            assert_eq!(
                b.handle(false, &c, "export", base.as_bytes(), 42, now).0,
                409
            );
        }
        b.0.as_mut().unwrap().snapshot.as_mut().unwrap().warnings = 0;
        assert_eq!(
            b.handle(false, &c, "export", base.as_bytes(), 42, now).0,
            200
        );
        let id = b.0.as_ref().unwrap().proposal.as_ref().unwrap().id.clone();
        let call = |b: &mut Bridge, e: bool, op: &str, r| {
            b.handle(e, if e { &a } else { &c }, op, id.as_bytes(), r, now)
                .0
        };
        assert_ne!(call(&mut b, false, "export_begin", 42), 200);
        assert_eq!(call(&mut b, true, "export_generated", 42), 409);
        assert_eq!(call(&mut b, true, "export_begin", 42), 200);
        assert_eq!(call(&mut b, true, "export_tick", 42), 200);
        assert_eq!(call(&mut b, true, "export_generated", 43), 409);
        assert_eq!(call(&mut b, true, "export_generated", 42), 200);
        assert_eq!(call(&mut b, true, "export_begin", 42), 409);
        let retry = b.handle(false, &c, "export", base.as_bytes(), 42, now);
        assert!(String::from_utf8(retry.2).unwrap().contains("generated"));
    }
    #[test]
    fn later_settings_are_reported_and_bounded() {
        let (mut b, now, a, c, _) = setup();
        // Stochastic dots on a low resolution, where the LPI has no effect, and a clean edge.
        let next = "2 42 1 0 0 1 0 0 1 254000 127000 72 35 22 136 18 123456 35 7 60 5 80 330 12 300 45 3500 9";
        let mut call = |e: bool, op: &str, d: &str| {
            let r = b.handle(e, if e { &a } else { &c }, op, d.as_bytes(), 42, now);
            (r.0, String::from_utf8(r.2).unwrap())
        };
        assert_eq!(call(true, "sync", next).0, 200);
        let (_, state) = call(false, "state", "");
        assert!(state.contains(r#""shape":"stochastic""#));
        assert!(state.contains(r#""clean":true,"shadows":60,"highlights":5,"detail":80,"detailWidth":0.33,"edge":12,"dot":0.3,"wear":45,"wearSize":3.5,"seed":9}"#));
        let id = &state[15..47];
        let (_, size) = call(false, "measure", &format!("{id} 2 42"));
        assert!(size.contains(r#""widthPx":720"#));
        // 0.3 mm takes a whole pixel of 72 ppi.
        assert!(size.contains(r#""dotPx":1,"dotMm":0.3528,"#), "{size}");
        assert!(!size.contains("lpi"));
        // The same sequence cannot change them, and every limit is enforced.
        assert_eq!(call(true, "sync", &next.replace(" 45 ", " 46 ")).0, 409);
        for (at, bad) in [
            (14, 256),
            (18, 9),
            (19, 101),
            (22, 49),
            (24, 2001),
            (25, 101),
            (26, 199),
            (27, 10_000),
        ] {
            let mut words: Vec<String> = next.split(' ').map(Into::into).collect();
            words[0] = "3".into();
            words[at] = bad.to_string();
            assert_eq!(call(true, "sync", &words.join(" ")).0, 422, "word {at}");
        }
    }
    #[test]
    fn update_and_revoke() {
        let (mut b, now, a, c, base) = setup();
        let next = SNAP.replacen("1 42 1 0", "2 43 0 2000", 1);
        assert_eq!(b.handle(true, &a, "sync", next.as_bytes(), 43, now).0, 200);
        assert_eq!(
            b.handle(false, &c, "measure", base.as_bytes(), 43, now).0,
            409
        );
        assert_eq!(b.handle(true, &a, "stop", b"", 43, now).0, 200);
        assert_eq!(b.handle(false, &c, "state", b"", 43, now).0, 409);
    }
}

// A commit is only accepted from the editor, inside the same lock as /api/current.
// The editor validates the full v1 round trip. Check the framing and immutable source here.
pub(super) fn artwork(bytes: &[u8]) -> Option<&[u8]> {
    project_parts(bytes).map(|(_, source, _)| source)
}

// The high bit signals a garment attachment section after the original.
// Its final big-endian word gives the original length. Store the section
// alongside the checksum so the immutable source and SQLite key stay stable.
pub(super) fn project_parts(bytes: &[u8]) -> Option<(&[u8], &[u8], &[u8])> {
    if !bytes.starts_with(b"MDTF1\n") || bytes.len() > super::MAX_PROJECT {
        return None;
    }
    let word = u32::from_be_bytes(bytes.get(6..10)?.try_into().ok()?);
    let n = (word & 0x7fff_ffff) as usize;
    if !(2..=1024 * 1024).contains(&n) || bytes.len() <= 10 + n + 32 {
        return None;
    }
    let json = std::str::from_utf8(&bytes[10..10 + n]).ok()?;
    if !json.starts_with('{') || !json.ends_with('}') {
        return None;
    }
    let end = bytes.len() - 32;
    let split = if word >> 31 == 0 {
        end
    } else {
        let size = u32::from_be_bytes(bytes[end - 4..end].try_into().ok()?) as usize;
        if size == 0 || size >= end.checked_sub(14 + n)? {
            return None;
        }
        10 + n + size
    };
    Some((&bytes[..10 + n], &bytes[10 + n..split], &bytes[split..]))
}
impl Bridge {
    pub fn commit(
        &mut self,
        key: &str,
        data: &[u8],
        revision: &mut u64,
        dir: &std::path::Path,
        now: Instant,
    ) -> Reply {
        let Some(link) = self
            .0
            .as_mut()
            .filter(|l| l.owner == key && now < l.expires && now.duration_since(l.updated) < LEASE)
        else {
            return error(403);
        };
        let Some((id, body)) = data.split_at_checked(32) else {
            return error(422);
        };
        let Some(p) = link.proposal.as_mut().filter(|p| {
            p.id.as_bytes() == id
                && matches!(
                    p.action.as_str(),
                    "edit"
                        | "undo"
                        | "redo"
                        | "garment_configure"
                        | "garment_add_placement"
                        | "garment_update_placement"
                        | "garment_remove_placement"
                )
        }) else {
            return invalid("stale");
        };
        if p.status == "applied" {
            return if super::catalog::current(dir).is_ok_and(|stored| stored == body) {
                (
                    200,
                    "application/octet-stream",
                    revision.to_le_bytes().to_vec(),
                )
            } else {
                invalid("conflict")
            };
        }
        let Some(s) = &link.snapshot else {
            return error(403);
        };
        if p.status != "requested"
            || !p.fresh(now)
            || s.save == 2
            || s.revision != *revision
            || p.base != format!("{} {} {}", link.id, s.seq, revision)
        {
            return invalid("stale");
        }
        let Some(source) = artwork(body) else {
            return error(422);
        };
        match super::catalog::current(dir) {
            Ok(previous) if artwork(&previous) == Some(source) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound && s.sample && s.save == 0 => (),
            _ => return invalid("conflict"),
        }
        let result = super::write_project(dir, revision, body);
        if result.0 == 200 {
            p.status = "applied";
            link.preview = None;
            link.mockup = None;
        }
        result
    }
}
