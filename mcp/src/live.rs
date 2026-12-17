//! No editor bearer. Review sessions use a random key and Live has a dedicated Podman secret.
use rmcp::{
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
        ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
        ToolAnnotations,
    },
    service::RequestContext,
    ErrorData, RoleServer, ServerHandler,
};
use serde_json::{json, Map, Value};
use romy_dtf::live_effects as fx;
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

pub enum Live {
    Project(std::sync::Arc<std::sync::Mutex<()>>),
    Editor(String),
    Trusted(String),
    Batch(std::sync::Mutex<crate::batch::Job>),
}
pub(crate) type Catalog = &'static [(&'static str, &'static str, &'static str)];
const BATCH: Catalog = &[
    ("batch_inspect","inspect","Check the isolated batch session. The operator supplies a fixed manifest and files. No editor access."),
    ("batch_run","run","Run the single operator-authorized manifest. Repeating returns the existing status. No paths or settings accepted."),
    ("batch_status","progress","Get aggregate progress. Zero total means validation has not completed."),
    ("batch_cancel","cancel","Request cancellation at the next item or render boundary. Completed outputs remain on disk."),
];
impl Live {
    fn catalog(&self) -> Catalog {
        match self {
            Self::Project(_) => crate::project::TOOLS,
            Self::Editor(_) => TOOLS,
            Self::Trusted(_) => LIVE,
            Self::Batch(_) => BATCH,
        }
    }
}
type Args = Map<String, Value>;
const TOOLS: Catalog = &[
    ("session_pair","connect","After the operator opens MCP in RomyDTF, show them the comparison code. They must approve this tab in the editor."),
    ("document_state","state","Read current shared settings, save and render status. Never infer artwork or production readiness."),
    ("geometry_measure","measure","Measure the shared canvas including transparent margins. Use the identifiers returned by document_state."),
    ("preview_render","preview","Consume one PNG thumbnail of this revision, at most 1024 px per side. The operator must first share it in the editor."),
    ("commands_apply","apply","Request approval of a proposal in the editor. The operator must click Apply. Query request_status to confirm."),
    ("request_status","status","Look up the last request by proposalId. Only applied means the edit was saved."),
    ("history_undo","undo","Ask the operator to undo one history step. Requires approval in the editor."),
    ("history_redo","redo","Ask the operator to redo one history step. Requires approval in the editor."),
    ("commands_propose","propose","Propose a single reversible set of edits for operator review. Only specify requested fields. Width is in mm. Never confirms or saves."),
    ("export_create","export","Request a transparent PNG in the editor. Requires separate operator approval. Poll request_status. Generated does not confirm download or production readiness. No file is sent to the client."),
    ("preflight_run","preflight","Inspect DTF reference warnings, including whether exact pixel checks are pending. The supplier is unverified."),
];

// Keep proposals explicit. Only the trusted connector exposes automatic editing.
const LIVE: Catalog = &[
    ("garment_configure","garment_configure","Create a garment starting on front or change model, size, fabric color or flat measurements in mm. Read document_state.garment. Poll request_status after edits."),
    ("garment_add_placement","garment_add_placement","Add a new area to the current garment, reusing the editor artwork or fromZone. One undo step. Use Project for other saved designs."),
    ("garment_update_placement","garment_update_placement","Select an included area or update width and positioning in mm. Switch artwork with fromZone. Poll request_status."),
    ("garment_remove_placement","garment_remove_placement","Remove one print from the garment, reversibly. Removing the last detaches the garment. Never deletes artwork."),
    ("garment_preview","garment_preview","Read the combined mockup for the current side after the user enables garment sharing. Never treat as a production file."),
    ("garment_export","garment_export","Export one zone as a transparent production PNG without fabric to the approved folder. Poll request_status until generated. Supply changes.zone."),
    ("session_pair", "connect", "Check automatic connection. No code in Live mode. Start with document_state."),
    ("document_state", "state", "Read the Live tab and studio layers. SVG objects use one-based editor indices. No object names or source pixels. Refresh after edits and wait for save and render to settle."),
    ("geometry_measure", "measure", "Measure the current document including transparent margins."),
    ("preview_render", "preview", "Read a processed thumbnail when enabled for this design. Source files stay local."),
    ("commands_apply", "apply", "Request a pending proposal in Live mode. Poll request_status until applied."),
    ("request_status", "status", "Check the last request. Only applied confirms an edit. Generated confirms the PNG was saved as RomyDTF-<proposalId>.png."),
    ("history_undo", "undo", "Undo one step automatically. Poll request_status until applied."),
    ("history_redo", "redo", "Redo one step automatically. Poll request_status until applied."),
    ("commands_propose", "propose", "For explicit review only. Use commands_edit for immediate changes."),
    ("export_create", "export", "Write a new transparent PNG in the approved local folder. Poll request_status until generated. No path arguments or overwrite."),
    ("preflight_run", "preflight", "Check reference warnings and pending pixel checks for the current design."),
    ("commands_edit", "edit", "One automatic undo step. Specify print settings and/or one finish, or effects for multiple layers. New finishes cover all artwork by default. Existing layers retain their mask. Use effectMix for multiple finishes on the same selection. Use selectionObjects only with known SVG indices, never guess. Poll request_status until applied and refresh document_state."),
];
const FIELDS: [&str; 25] = [
    "width",
    "ppi",
    "lpi",
    "angle",
    "reduction",
    "tolerance",
    "color",
    "shape",
    "black",
    "white",
    "custom",
    "screen",
    "fine",
    "glow",
    "smooth",
    "clean",
    "shadows",
    "highlights",
    "detail",
    "detailWidth",
    "edge",
    "dot",
    "wear",
    "wearSize",
    "seed",
];
// The custom shape needs an image, so it is not offered.
const SHAPES: [&str; 8] = [
    "circle",
    "square",
    "diamond",
    "rhombus",
    "ellipse",
    "lines",
    "crosshatch",
    "stochastic",
];
// Limits in mm. Sent in micrometres, like the width.
fn millimetres(field: &str) -> Option<std::ops::RangeInclusive<f64>> {
    Some(match field {
        "width" => 1.0..=2000.0,
        "detailWidth" | "dot" => 0.05..=2.0,
        "wearSize" => 0.2..=20.0,
        _ => return None,
    })
}
fn changes_schema() -> Value {
    let mut fields = json!({
        "width":{"type":"number","minimum":1,"maximum":2000,"description":"Print width in mm. Keep aspect ratio."},
        "ppi":{"type":"integer","minimum":72,"maximum":1200},
        "lpi":{"type":"integer","minimum":1,"maximum":200},
        "angle":{"type":"integer","minimum":0,"maximum":180},
        "reduction":{"type":"integer","minimum":0,"maximum":100,"description":"Coverage reduction in %. Midtones when the tones are separate."},
        "tolerance":{"type":"integer","minimum":0,"maximum":100},
        "color":{"type":"string","pattern":"^#[0-9a-fA-F]{6}$"},
        "shape":{"type":"string","enum":SHAPES,"description":"Stochastic ignores lpi and angle and uses dot."},
        "shadows":{"type":"integer","minimum":0,"maximum":100,"description":"Reduction in % of dark colors. Set shadows and highlights equal to reduction to use one value again."},
        "highlights":{"type":"integer","minimum":0,"maximum":100,"description":"Reduction in % of light colors."},
        "detail":{"type":"integer","minimum":0,"maximum":100,"description":"Strength in % of the fine-detail protection. Needs fine."},
        "detailWidth":{"type":"number","minimum":0.05,"maximum":2,"description":"Widest protected stroke in mm."},
        "edge":{"type":"integer","minimum":0,"maximum":100,"description":"Remove pixels below this opacity in %."},
        "dot":{"type":"number","minimum":0.05,"maximum":2,"description":"Stochastic dot in mm."},
        "wear":{"type":"integer","minimum":0,"maximum":100,"description":"Distressed look in %. Needs screen."},
        "wearSize":{"type":"number","minimum":0.2,"maximum":20,"description":"Size of the worn patches in mm."},
        "seed":{"type":"integer","minimum":0,"maximum":9999,"description":"Variation of the wear."}
    });
    for name in &FIELDS[8..16] {
        fields[*name] = json!({"type":"boolean"})
    }
    json!({"type":"object","properties":fields,"additionalProperties":false,"minProperties":1})
}
pub(crate) fn rgb(value: &Value) -> Option<u64> {
    let s = value.as_str()?.strip_prefix('#')?;
    if s.len() != 6 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    u64::from_str_radix(s, 16).ok()
}
fn changes(v: &Value) -> Option<String> {
    let obj = v.as_object()?;
    if obj.is_empty() || obj.keys().any(|k| !FIELDS.contains(&k.as_str())) {
        return None;
    }
    let mut out = Vec::new();
    for field in FIELDS {
        let Some(value) = obj.get(field) else {
            out.push("-".to_owned());
            continue;
        };
        if let Some(range) = millimetres(field) {
            let mm = value.as_f64().filter(|mm| range.contains(mm))?;
            out.push(((mm * 1000.).round() as u64).to_string());
            continue;
        }
        let num = match field {
            "color" => rgb(value)?,
            "shape" => {
                let s = value.as_str()?;
                SHAPES.iter().position(|k| *k == s)? as u64
            }
            "black" | "white" | "custom" | "screen" | "fine" | "glow" | "smooth" | "clean" => {
                value.as_bool()? as u64
            }
            _ => value.as_u64()?,
        };
        out.push(num.to_string());
    }
    Some(out.join(" "))
}

pub(crate) fn add_effects(schema: &mut Value, grouped: bool) {
    let mut props = json!({});
    props["selectAll"] = json!({"type":"boolean","enum":[true],"description":"Replace the target layer mask with all visible pixels."});
    props["effectLayer"] = json!({"type":"integer","minimum":1,"maximum":4,"description":"Layer number, bottom first. Defaults to the top. Use count + 1 to add a layer."});
    props["selectionColor"] = json!({"type":"string","pattern":"^#[0-9a-fA-F]{6}$","description":"Replace the mask with all matches of this RGB color. Clears inversion unless explicitly set."});
    props["selectionTolerance"] = json!({"type":"integer","minimum":0,"maximum":100,"description":"Only with selectionColor. Defaults to 10 percent."});
    props["finish"] = json!({"type":"string","enum":fx::FINISHES,"description":"Simulated color finish, opacity removal or protection. None keeps the mask."});
    props["effectMode"] = json!({"type":"string","enum":["classic","studio"],"description":"New finishes default to studio. Same finish preserves its mode. Studio exposes light and texture controls."});
    props["lightAngle"] = json!({"type":"integer","minimum":0,"maximum":359,"description":"Studio light direction clockwise from right, except vintage, wear and cracked."});
    props["effectDepth"] = json!({"type":"integer","minimum":0,"maximum":100,"description":"Studio relief percent, except vintage, wear and cracked."});
    props["effectRoughness"] = json!({"type":"integer","minimum":0,"maximum":100,"description":"Studio surface roughness percent."});
    props["goldStyle"] =
        json!({"type":"string","enum":fx::GOLD_STYLES,"description":"Studio gold only."});
    props["effectScale"] = json!({"type":"integer","minimum":25,"maximum":200,"description":"Scale percent for all studio finishes. Also available in classic for liquid, holographic, glitter, puff, neon, cracked and embroidery. Default 100."});
    props["effectTint"] = json!({"type":"string","pattern":"^(default|#[0-9a-fA-F]{6})$","description":"Optional RGB tint for glitter, puff, neon or embroidery. Use default to reset."});
    props["effectStrength"] = json!({"type":"integer","minimum":0,"maximum":100});
    props["invertSelection"] = json!({"type":"boolean"});
    props["effectMix"] = json!({"type":"array","maxItems":fx::MIX_SLOTS,
        "description":"Replace the ordered extra finishes on this same Studio layer. Distinct from the base and each other. Omit to keep, [] to clear. Strength and scale in percent. Gold style only for gold.",
        "items":{"type":"object","required":["finish","strength"],"additionalProperties":false,
          "properties":{"finish":{"type":"string","enum":fx::MATERIALS},"strength":{"type":"integer","minimum":0,"maximum":100},
          "scale":{"type":"integer","minimum":25,"maximum":200,"default":100},"goldStyle":{"type":"string","enum":fx::GOLD_STYLES}}}});
    props["selectionObjects"] = json!({"type":"array","minItems":1,"maxItems":8,"uniqueItems":true,
        "items":{"type":"integer","minimum":1,"maximum":12000},
        "description":"SVG only. One-based indices from the editor, up to svgObjectCount. Replaces the mask. Choose just one of selectionObjects, selectAll and selectionColor."});
    if grouped {
        schema["properties"]["effects"] = json!({"type":"array","minItems":1,"maxItems":4,
            "description":"One transaction. Use distinct layer numbers, appending in order. Do not mix with single-layer fields.",
            "items":{"type":"object","properties":props,"required":["effectLayer"],"minProperties":2,"additionalProperties":false}});
    }
    schema["properties"]
        .as_object_mut()
        .unwrap()
        .extend(props.as_object().unwrap().clone());
}

fn effect_row(layer: &Args, grouped: bool, mixed: bool) -> Option<String> {
    if layer
        .keys()
        .any(|k| k != "selectionObjects" && k != "effectMix" && !fx::FIELDS.contains(&k.as_str()))
        || !layer.keys().any(|k| k != "effectLayer")
        || (grouped && !layer.contains_key("effectLayer"))
    {
        return None;
    }
    let mut row = vec!["-".to_owned(); fx::ROW];
    for (i, field) in fx::FIELDS.iter().enumerate() {
        let Some(value) = layer.get(*field) else {
            continue;
        };
        let n = match *field {
            "finish" => fx::FINISHES
                .iter()
                .position(|&id| Some(id) == value.as_str())? as u64,
            "goldStyle" => fx::GOLD_STYLES
                .iter()
                .position(|&id| Some(id) == value.as_str())? as u64,
            "effectMode" => match value.as_str()? {
                "studio" => 1,
                "classic" => 0,
                _ => return None,
            },
            "effectTint" if value.as_str() == Some("default") => 0x1000000,
            "effectTint" | "selectionColor" => rgb(value)?,
            "selectAll" | "invertSelection" => value.as_bool()? as u64,
            _ => value.as_u64()?,
        };
        row[i] = n.to_string();
    }
    if let Some(value) = layer.get("selectionObjects") {
        let ids = value.as_array()?;
        if !(1..=8).contains(&ids.len()) {
            return None;
        }
        for (i, id) in ids.iter().enumerate() {
            row[fx::FIELDS.len() + i] = id.as_u64()?.to_string();
        }
    }
    if mixed {
        row.resize(fx::MIX_ROW, "-".to_owned());
        if let Some(value) = layer.get("effectMix") {
            let parts = value.as_array()?;
            if parts.len() > fx::MIX_SLOTS {
                return None;
            }
            row[fx::ROW] = parts.len().to_string();
            for (i, part) in parts.iter().enumerate() {
                let obj = part.as_object()?;
                if obj
                    .keys()
                    .any(|k| !matches!(k.as_str(), "finish" | "strength" | "scale" | "goldStyle"))
                {
                    return None;
                }
                let finish = obj.get("finish")?.as_str()?;
                if !fx::MATERIALS.contains(&finish) {
                    return None;
                }
                let id = fx::FINISHES.iter().position(|&s| s == finish)?;
                let strength = obj.get("strength")?.as_u64()?;
                let scale = match obj.get("scale") {
                    None => 100,
                    Some(v) => v.as_u64()?,
                };
                let alloy = match obj.get("goldStyle") {
                    None => 0,
                    Some(v) if id == 1 => fx::GOLD_STYLES
                        .iter()
                        .position(|&s| Some(s) == v.as_str())?,
                    _ => return None,
                };
                let k = fx::ROW + 1 + i * 4;
                row[k..k + 4].clone_from_slice(&[
                    id.to_string(),
                    strength.to_string(),
                    scale.to_string(),
                    alloy.to_string(),
                ]);
            }
        }
    }
    Some(row.join(" "))
}

fn live_changes(v: &Value) -> Option<String> {
    let mut print = v.as_object()?.clone();
    let mut single = Args::new();
    for field in fx::FIELDS
        .into_iter()
        .chain(["selectionObjects", "effectMix"])
    {
        if let Some(value) = print.remove(field) {
            single.insert(field.into(), value);
        }
    }
    let mut rows = Vec::new();
    if let Some(effects) = print.remove("effects") {
        let layers = effects.as_array()?;
        if !single.is_empty() || !(1..=4).contains(&layers.len()) {
            return None;
        }
        let mixed = layers.iter().any(|layer| layer.get("effectMix").is_some());
        for layer in layers {
            rows.push(effect_row(layer.as_object()?, true, mixed)?);
        }
    } else if !single.is_empty() {
        rows.push(effect_row(
            &single,
            false,
            single.contains_key("effectMix"),
        )?);
    } else {
        return changes(v);
    }
    // The host checks ranges, object indices and layer order against the current snapshot.
    let prefix = if print.is_empty() {
        ["-"; FIELDS.len()].join(" ")
    } else {
        changes(&Value::Object(print))?
    };
    Some(format!("{prefix} {}", rows.join(" ")))
}

fn schema(op: &str) -> Value {
    if let Some(action) = op.strip_prefix("project_") {
        return crate::project::schema(action, changes_schema());
    }
    let mut fields = json!({});
    if !matches!(
        op,
        "connect" | "state" | "status" | "inspect" | "run" | "progress" | "cancel"
    ) {
        fields = json!({"documentId":{"type":"string","pattern":"^[a-f0-9]{32}$"},"sequence":{"type":"string","pattern":"^[0-9]{1,20}$"},"revision":{"type":"string","pattern":"^[0-9]{1,20}$"}});
    }
    if op.starts_with("garment_") && op!="garment_preview" {
        fields["changes"]=crate::garment::changes(op,false);
    }
    if matches!(op, "propose" | "edit") {
        fields["changes"] = changes_schema();
        if op == "edit" {
            add_effects(&mut fields["changes"], true);
        }
    }
    if matches!(op, "apply" | "status") {
        fields["proposalId"] = json!({"type":"string","pattern":"^[a-f0-9]{32}$"})
    }
    let required: Vec<_> = fields.as_object().unwrap().keys().cloned().collect();
    json!({"type":"object","properties":fields,"required":required,"additionalProperties":false})
}
fn tool((name, op, desc): &(&'static str, &'static str, &'static str)) -> Tool {
    Tool::new(*name, *desc, schema(op).as_object().unwrap().clone()).with_annotations(
        ToolAnnotations::new()
            .read_only(matches!(
                *op,
                "state" | "measure" | "preflight" | "status" | "inspect" | "progress" | "project_search" | "project_inspect" | "garment_preview"
            ))
            .destructive(false)
            .open_world(false),
    )
}

fn payload(op: &str, args: &Args) -> Option<String> {
    let spec = schema(op);
    let allowed = spec["properties"].as_object()?;
    if args.len() != allowed.len() || args.keys().any(|k| !allowed.contains_key(k)) {
        return None;
    }
    if args.is_empty() {
        return Some(String::new());
    }
    let proposal = || {
        let v = args.get("proposalId")?.as_str()?;
        (v.len() == 32 && v.bytes().all(|c| c.is_ascii_hexdigit())).then_some(v)
    };
    if op == "status" {
        return Some(proposal()?.to_owned());
    }
    let id = args.get("documentId")?.as_str()?;
    if id.len() != 32 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let number = |k: &str| {
        let v = args.get(k)?.as_str()?;
        if v.is_empty() || v.len() > 20 || !v.bytes().all(|c| c.is_ascii_digit()) {
            return None;
        }
        v.parse::<u64>().ok()
    };
    let base = format!("{id} {} {}", number("sequence")?, number("revision")?);
    if op.starts_with("garment_") && op!="garment_preview" {
        let row=crate::garment::encode(op,args.get("changes")?)?;
        return Some(format!("{base}\n{row}"));
    }
    if matches!(op, "propose" | "edit") {
        let edits = args.get("changes")?;
        let encoded = if op == "edit" { live_changes(edits)? } else { changes(edits)? };
        return Some(format!("{base}\n{encoded}"));
    }
    if op == "apply" {
        return Some(format!("{base}\n{}", proposal()?));
    }
    Some(base)
}

// Fixed loopback endpoint. No redirects, configurable URLs, filesystem arguments or cookies.
fn exchange(key: &str, op: &str, body: &str) -> std::io::Result<(u16, Vec<u8>)> {
    let timeout = Duration::from_secs(3);
    let mut io = TcpStream::connect_timeout(&([127, 0, 0, 1], 8080).into(), timeout)?;
    io.set_read_timeout(Some(timeout))?;
    io.set_write_timeout(Some(timeout))?;
    write!(io,"POST /api/share/{op} HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nAuthorization: MCP {key}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",body.len())?;
    let mut response = Vec::new();
    io.take(1_402_001).read_to_end(&mut response)?;
    let bad = || std::io::Error::other("Invalid local reply");
    if response.len() > 1_402_000 {
        return Err(bad());
    }
    let at = response
        .windows(4)
        .position(|v| v == b"\r\n\r\n")
        .ok_or_else(bad)?;
    let headers = std::str::from_utf8(&response[..at]).map_err(|_| bad())?;
    let code = headers
        .split_ascii_whitespace()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .ok_or_else(bad)?;
    let length = headers
        .lines()
        .find_map(|s| s.strip_prefix("Content-Length: "))
        .and_then(|n| n.parse::<usize>().ok());
    if length != Some(response.len() - at - 4) {
        return Err(bad());
    }
    Ok((code, response.split_off(at + 4)))
}

fn failure(code: &str) -> CallToolResponse {
    CallToolResult::error(vec![ContentBlock::text(code.to_owned())]).into()
}
fn success(value: Value) -> CallToolResponse {
    let mut r = CallToolResult::success(vec![ContentBlock::text(value.to_string())]);
    r.structured_content = Some(value);
    r.into()
}

impl ServerHandler for Live {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("romy-dtf", env!("CARGO_PKG_VERSION")))
    }
    fn get_tool(&self, name: &str) -> Option<Tool> {
        self.catalog().iter().find(|t| t.0 == name).map(tool)
    }
    async fn list_tools(
        &self,
        request: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        if request.is_some_and(|p| p.cursor.is_some()) {
            return Err(ErrorData::invalid_params("No further pages", None));
        }
        Ok(ListToolsResult::with_all_items(
            self.catalog().iter().map(tool).collect(),
        ))
    }
    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let op = self
            .catalog()
            .iter()
            .find(|t| t.0 == request.name.as_ref())
            .ok_or_else(|| ErrorData::invalid_params("Unknown tool", None))?
            .1;
        let args = request.arguments.unwrap_or_default();
        if let Self::Project(slot) = self {
            let slot = slot.clone();
            let action = op.strip_prefix("project_").unwrap();
            let result = tokio::task::spawn_blocking(move || {
                let _guard = slot.try_lock().map_err(|_| "busy")?;
                crate::project::run(action, Value::Object(args))
            }).await;
            return Ok(match result {
                Ok(Ok(reply)) => success(reply),
                Ok(Err(code)) => failure(code),
                Err(_) => failure("unavailable"),
            });
        }
        let body = payload(op, &args)
            .ok_or_else(|| ErrorData::invalid_params("Check arguments and document_state", None))?;
        let key = match self {
            Self::Project(_) => return Ok(failure("unavailable")),
            Self::Editor(key) | Self::Trusted(key) => key.clone(),
            Self::Batch(job) => {
                let Ok(mut job) = job.lock() else {
                    return Ok(failure("batch_unavailable"));
                };
                return Ok(match job.call(op) {
                    Ok(r) => success(
                        json!({"status":r.state,"total":r.total,"processed":r.processed,"failed":r.failed}),
                    ),
                    Err(_) => failure("batch_unavailable"),
                });
            }
        };
        let Ok(Ok((status, bytes))) =
            tokio::task::spawn_blocking(move || exchange(&key, op, &body)).await
        else {
            return Ok(failure("editor_unavailable"));
        };
        if status != 200 {
            let code = std::str::from_utf8(&bytes).unwrap_or("");
            return Ok(failure(match code {
                "check_export_in_editor"
                | "history_unavailable"
                | "draft_pending"
                | "review_pending"
                | "live_required"
                | "invalid_patch"
                | "share_preview_in_editor"
                | "not_shared"
                | "in_use"
                | "approval_required"
                | "stale"
                | "conflict" => code,
                "403" | "401" => "not_authorized",
                "503" => "busy",
                _ => "request_rejected",
            }));
        }
        if matches!(op,"preview"|"garment_preview") {
            let Ok(data) = String::from_utf8(bytes) else {
                return Ok(failure("invalid_reply"));
            };
            if !data.starts_with("iVBOR") || data.len() > 1_398_100 {
                return Ok(failure("invalid_reply"));
            }
            return Ok(
                CallToolResult::success(vec![ContentBlock::image(data, "image/png")]).into(),
            );
        }
        Ok(match serde_json::from_slice::<Value>(&bytes) {
            Ok(value) if value.is_object() => success(value),
            _ => failure("invalid_reply"),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn studio_edits_are_numeric_and_live_only() {
        let changes = json!({"width":25.4, "effects":[
            {"effectLayer":1,"selectionObjects":[2],"finish":"gold","goldStyle":"Rose gold"},
            {"effectLayer":2,"selectionObjects":[3],"finish":"liquid"},
            {"effectLayer":3,"selectionObjects":[1,4],"finish":"embroidery"}
        ]});
        let args =
            json!({"documentId":"a".repeat(32),"sequence":"1","revision":"2","changes":changes});
        assert!(payload("propose", args.as_object().unwrap()).is_none());
        assert!(schema("propose")["properties"]["changes"]["properties"]
            .get("finish")
            .is_none());
        assert!(schema("edit")["properties"]["changes"]["properties"]["effects"].is_object());
        let body = payload("edit", args.as_object().unwrap()).unwrap();
        let words: Vec<_> = body.split_once('\n').unwrap().1.split(' ').collect();
        assert_eq!(words[0], "25400");
        assert_eq!(words.len(), 25 + fx::ROW * 3);
        assert!(fx::Studio::parse(&[4], false)
            .unwrap()
            .validate(&words[25..])
            .is_some());
        assert_eq!(
            words[25..47].join(" "),
            "1 - - - 1 - - - - 2 - - - - 2 - - - - - - -"
        );
        let combined = live_changes(&json!({"effects":[
            {"effectLayer":1,"finish":"gold","effectMix":[{"finish":"glitter","strength":75}]},
            {"effectLayer":2,"finish":"chrome"}]}))
        .unwrap();
        let words: Vec<_> = combined.split(' ').collect();
        assert_eq!(words.len(), 25 + fx::MIX_ROW * 2);
        assert_eq!(&words[47..52], &["1", "9", "75", "100", "0"]);
        assert!(fx::Studio::parse(&[4], false)
            .unwrap()
            .validate(&words[25..])
            .is_some());
        let patch = live_changes(&json!({"finish":"neon","selectionColor":"#ff0022","selectionTolerance":5,
            "effectMode":"studio","effectScale":150,"effectTint":"default","invertSelection":false})).unwrap();
        assert!(patch.ends_with(" - - 16711714 5 11 1 - - - - - 150 16777216 0 - - - - - - - -"));
        for bad in [
            json!({"finish":"invalid"}),
            json!({"finish":"gold","effects":[]}),
            json!({"effects":[{"finish":"chrome"}]}),
            json!({"effects":[{"effectLayer":1,"width":50}]}),
            json!({"effectTint":"bad"}),
            json!({"selectionObjects":[]}),
            json!({"selectionObjects":[-1]}),
            json!({"finish":"neon","path":"x"}),
            json!({"selectionObjects":[1,2,3,4,5,6,7,8,9]}),
        ] {
            assert!(live_changes(&bad).is_none());
        }
    }

    #[test]
    fn separate_catalogs_and_closed_schemas() {
        let editor = Live::Editor("a".repeat(64));
        let batch = Live::Batch(Default::default());
        assert_eq!(editor.catalog().len(), 11);
        assert!(editor.get_tool("commands_edit").is_none());
        let live = Live::Trusted("c".repeat(64));
        assert!(live.get_tool("commands_edit").is_some());
        assert_eq!(live.catalog().len(), 18);
        assert_eq!(batch.catalog().len(), 4);
        for entry in batch.catalog() {
            assert!(editor.get_tool(entry.0).is_none());
            assert!(payload(entry.1, &Args::new()).is_some());
            assert!(payload(entry.1, json!({"path":"x"}).as_object().unwrap()).is_none());
        }
        let id = "b".repeat(32);
        let mut args = json!({"documentId":id,"sequence":"2","revision":"9007199254740993","changes":{"width":25.4,"black":true}});
        let encoded = payload("propose", args.as_object().unwrap()).unwrap();
        assert_eq!(payload("edit", args.as_object().unwrap()).unwrap(), encoded);
        assert_eq!(
            encoded,
            format!("{id} 2 9007199254740993\n25400 - - - - - - - 1 - - - - - - - - - - - - - - - -")
        );
        args["changes"] = json!({"shape":"stochastic","clean":true,"shadows":60,"dot":0.3,"seed":9});
        assert!(payload("propose", args.as_object().unwrap())
            .unwrap()
            .ends_with("\n- - - - - - - 7 - - - - - - - 1 60 - - - - 300 - - 9"));
        for bad in [json!({"shape":"custom"}), json!({"dot":3}), json!({"clean":1}), json!({"wear":-1})] {
            args["changes"] = bad;
            assert!(payload("propose", args.as_object().unwrap()).is_none());
        }
        let schema = changes_schema();
        assert!(FIELDS.iter().all(|f| schema["properties"][*f].is_object()));
        args["changes"]["script"] = json!("foo");
        assert!(payload("propose", args.as_object().unwrap()).is_none());
        assert!(batch.get_tool("document_state").is_none());
    }
}
