//! An operator grants one collection to a separate, local project connector.
//! Credentials identify the connector. They grant no access by themselves.
use super::*;
use crate::share::{hex, random};
use std::time::{Duration, Instant};

struct Grant {
    id: String,
    project: Vec<u8>,
    edit: bool,
    variants: bool,
    expires: Instant,
    pending: Option<Vec<u8>>,
}

#[derive(Default)]
pub(crate) struct Access {
    key: Option<String>,
    grant: Option<Grant>,
    // Only fast-forward a clean tab across consecutive project writes.
    span: Option<(u64, u64)>,
}

fn json(data: Vec<u8>) -> Reply {
    (200, "application/json", data)
}

impl Access {
    pub fn installed() -> Self {
        Self {
            key: fs::read_to_string("/run/secrets/romy-project")
                .ok()
                .filter(|s| hex(s, 64)),
            ..Self::default()
        }
    }
    #[cfg(test)]
    pub fn fixture() -> Self {
        Self {
            key: Some("c".repeat(64)),
            ..Self::default()
        }
    }
    pub fn accepts(&self, auth: Option<&str>) -> bool {
        self.key
            .as_ref()
            .is_some_and(|k| auth == Some(format!("Project {k}").as_str()))
    }
    pub fn route(
        &mut self,
        dir: &Path,
        revision: &mut u64,
        owner: bool,
        action: &str,
        data: &[u8],
    ) -> Reply {
        if self.key.is_none() {
            return error(403);
        }
        let now = Instant::now();
        if self.grant.as_ref().is_some_and(|g| g.expires <= now) {
            self.grant = None;
        }
        if owner {
            if action == "revoke" {
                self.grant = None;
            } else if action == "grant" {
                // A stale tab must never replace another operator's active grant.
                if self.grant.is_some() {
                    return error(409);
                }
                let mut fields = data.splitn(3, |b| *b == b'\n');
                let (Some(mode), Some(project), Some(doc)) =
                    (fields.next(), fields.next(), fields.next())
                else {
                    return error(422);
                };
                if !matches!(mode, b"edit" | b"read" | b"variants")
                    || text(project).is_err()
                    || (!doc.is_empty() && (mode == b"read" || artwork(doc).is_none()))
                {
                    return error(422);
                }
                let Ok(db) = connect(dir) else {
                    return error(500);
                };
                if scalar(
                    &db,
                    "SELECT name FROM projects WHERE name=CAST(? AS TEXT)",
                    &[project],
                )
                .is_err()
                {
                    return error(404);
                }
                let Ok(id) = random(16) else {
                    return error(500);
                };
                self.grant = Some(Grant {
                    id,
                    project: project.to_vec(),
                    edit: mode != b"read",
                    variants: mode == b"variants",
                    expires: now + Duration::from_secs(3600),
                    pending: (!doc.is_empty()).then(|| doc.to_vec()),
                });
            } else if action != "status" {
                return error(403);
            }
            let start = self
                .span
                .filter(|(_, end)| end == revision)
                .map_or(*revision, |(s, _)| s);
            let g = self.grant.as_ref();
            let project = g.map_or(&[][..], |v| v.project.as_slice());
            // The project name follows a single newline and cannot contain controls.
            let mut status = format!(
                "{start} {} {} {} {} {}\n",
                *revision,
                g.is_some_and(|v| v.edit),
                g.is_some_and(|v| v.pending.is_some()),
                g.map_or(0, |v| v.expires.duration_since(now).as_secs().max(1)),
                g.is_some_and(|v| v.variants)
            )
            .into_bytes();
            status.extend_from_slice(project);
            return (200, "text/plain", status);
        }
        let Some(g) = &mut self.grant else {
            return error(403);
        };
        let before = *revision;
        match g.request(dir, revision, action, data) {
            Ok(bytes) => {
                if *revision != before {
                    let start = self
                        .span
                        .filter(|(_, end)| *end == before)
                        .map_or(before, |(s, _)| s);
                    self.span = Some((start, *revision));
                }
                if action.starts_with("read/") {
                    (200, MIME, bytes)
                } else {
                    json(bytes)
                }
            }
            Err(e) if e.kind() == ErrorKind::PermissionDenied => error(403),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => error(409),
            Err(e) if e.kind() == ErrorKind::NotFound => error(404),
            Err(e) if e.kind() == ErrorKind::InvalidInput => error(422),
            Err(_) => error(500),
        }
    }
}

// Bounded, literal substring search. Never join other projects, trash or unused templates.
const SEARCH: &str = "SELECT json_group_array(json_object('designId',id,'label',title))
 FROM (SELECT id,substr(coalesce(nullif(label,''),CASE WHEN json_valid(CAST(substr(header,11) AS TEXT))
 THEN CAST(json_extract(CAST(substr(header,11) AS TEXT),'$.name') AS TEXT) END,'Artwork'),1,96) AS title
 FROM designs WHERE project=CAST(? AS TEXT) AND trash=0 AND asset IS NOT NULL
 AND instr(lower(title),lower(CAST(? AS TEXT)))>0 ORDER BY recent DESC,id DESC LIMIT 51)";

impl Grant {
    fn request(
        &mut self,
        dir: &Path,
        rev: &mut u64,
        action: &str,
        data: &[u8],
    ) -> io::Result<Vec<u8>> {
        let denied = || Error::from(ErrorKind::PermissionDenied);
        if action == "search" {
            std::str::from_utf8(data).map_err(|_| invalid())?;
            let items = scalar(&connect(dir)?, SEARCH, &[&self.project, data])?;
            let mut result = format!(
                r#"{{"grantId":"{}","revision":"{rev}","editable":{},"canCreateVariants":{},"importReady":{},"items":"#,
                self.id,
                self.edit,
                self.variants,
                self.pending.is_some()
            )
            .into_bytes();
            result.extend(items);
            result.push(b'}');
            return Ok(result);
        }
        let parts: Vec<_> = action.split('/').collect();
        let [op, grant, version, rest @ ..] = parts.as_slice() else {
            return Err(denied());
        };
        if *grant != self.id || (*op != "read" && !self.edit) {
            return Err(denied());
        }
        if *version != rev.to_string() {
            return Err(ErrorKind::AlreadyExists.into());
        }
        let db = connect(dir)?;
        db.exec("BEGIN IMMEDIATE;")?;
        let id = match (*op, rest) {
            ("import", []) => {
                let doc = self.pending.as_deref().ok_or_else(missing)?;
                let source = artwork(doc).ok_or_else(invalid)?;
                let mid = doc.len() - 32;
                db.query("INSERT INTO assets(source) VALUES(?)", &[source])?;
                scalar(&db,"INSERT INTO designs(id,project,asset,header,digest,recent)
                    SELECT max(0,max(id))+1,CAST(? AS TEXT),last_insert_rowid(),?,?,max(recent)+1 FROM designs RETURNING id",
                    &[&self.project,&doc[..mid-source.len()],&doc[mid..]])?
            }
            ("read" | "save" | "variant", [key]) => {
                if *op == "variant" && !self.variants {
                    return Err(denied());
                }
                check_id(key)?;
                let id = key.as_bytes();
                scalar(&db,"SELECT id FROM designs WHERE project=CAST(? AS TEXT) AND id=CAST(? AS INTEGER) AND trash=0 AND asset IS NOT NULL",&[&self.project,id])?;
                if *op == "read" {
                    return read(&db, id);
                }
                if *op == "variant" {
                    let label = std::str::from_utf8(data).map_err(|_| invalid())?.trim();
                    if label.encode_utf16().count() > 64 {
                        return Err(invalid());
                    }
                    let exists = scalar(
                        &db,
                        "SELECT EXISTS(SELECT 1 FROM designs WHERE
                        asset=(SELECT asset FROM designs WHERE id=CAST(? AS INTEGER)) AND trash=0
                        AND project=CAST(? AS TEXT) AND label=CAST(? AS TEXT) COLLATE NOCASE)",
                        &[id, &self.project, label.as_bytes()],
                    )?;
                    if exists == b"1" {
                        return Err(invalid());
                    }
                    duplicate(&db, id, label.as_bytes())?
                } else {
                    let source = artwork(data).ok_or_else(invalid)?;
                    let mid = data.len() - 32;
                    scalar(
                        &db,
                        "UPDATE designs SET header=?,digest=? WHERE id=CAST(? AS INTEGER)
                      AND (SELECT source FROM assets WHERE assets.id=designs.asset)=? RETURNING id",
                        &[&data[..mid - source.len()], &data[mid..], id, source],
                    )?
                }
            }
            _ => return Err(denied()),
        };
        let id = std::str::from_utf8(&id).map_err(|_| invalid())?;
        check_id(id)?;
        if Instant::now() >= self.expires {
            return Err(denied());
        }
        db.exec("COMMIT;")?;
        if *op == "import" {
            self.pending = None;
        }
        *rev += 1;
        Ok(format!(
            r#"{{"designId":{id},"revision":"{rev}","grantId":"{}"}}"#,
            self.id
        )
        .into_bytes())
    }
}

#[test]
fn expiration_discards_access_and_staged_bytes() {
    let mut access = Access::fixture();
    access.grant = Some(Grant {
        id: "0".repeat(32),
        project: b"Coast Club".to_vec(),
        edit: true,
        variants: false,
        expires: Instant::now(),
        pending: Some(vec![1]),
    });
    let mut rev = 55;
    assert_eq!(
        access
            .route(Path::new(""), &mut rev, false, "search", &[])
            .0,
        403
    );
    assert!(access.grant.is_none());
    assert_eq!(rev, 55);
}
