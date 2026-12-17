//! The native catalog is the only writer. Original artwork is immutable. A design
//! stores just its MDTF header, history and checksum alongside a shared asset ID.
#[path = "automation.rs"]
pub(crate) mod automation;
use super::{error, share::{artwork, project_parts}, sqlite::Db, Reply, MAX_PROJECT};
use std::fs;
use std::io::{self, Error, ErrorKind};
use std::path::Path;

const MIME: &str = "application/octet-stream";
fn missing() -> Error {
    Error::from(ErrorKind::NotFound)
}
fn invalid() -> Error {
    Error::from(ErrorKind::InvalidInput)
}
fn scalar(db: &Db, sql: &'static str, p: &[&[u8]]) -> io::Result<Vec<u8>> {
    db.query(sql, p)?.ok_or_else(missing)
}
fn connect(dir: &Path) -> io::Result<Db> {
    let db = Db::open(&dir.join("workspace.sqlite3"))?;
    db.exec("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;")?;
    match scalar(&db, "PRAGMA user_version", &[])?.as_slice() {
        b"1" => return Ok(db),
        b"0" => (),
        _ => return Err(Error::other("Unknown catalog version")),
    }
    // Preserve current.mdtf byte-for-byte as the pre-upgrade backup. A failed
    // transaction never exposes an empty library over an existing document.
    db.exec("BEGIN IMMEDIATE;
      CREATE TABLE projects(name TEXT PRIMARY KEY NOT NULL);
      INSERT INTO projects VALUES('Coast Club'),('Race Day');
      CREATE TABLE assets(id INTEGER PRIMARY KEY, source BLOB NOT NULL);
      CREATE TABLE designs(id INTEGER PRIMARY KEY, label TEXT NOT NULL DEFAULT '',
        project TEXT REFERENCES projects(name) ON UPDATE CASCADE, favorite INTEGER NOT NULL DEFAULT 0,
        trash INTEGER NOT NULL DEFAULT 0, recent INTEGER NOT NULL DEFAULT 0,
        asset INTEGER REFERENCES assets(id), header BLOB, digest BLOB);
      INSERT INTO designs(id,project,recent) VALUES(-4,'Coast Club',4),(-1,'Coast Club',3),(-2,NULL,2),(-3,'Race Day',1);
      CREATE TABLE workspace(current INTEGER NOT NULL REFERENCES designs(id));
      INSERT INTO workspace VALUES(-4);")?;
    let old = dir.join("current.mdtf");
    match fs::metadata(&old) {
        Ok(info) if info.len() <= MAX_PROJECT as u64 => {
            let legacy = fs::read(old)?;
            db.exec("INSERT INTO designs(id,recent) VALUES(1,5); UPDATE workspace SET current=1;")?;
            store(&db, &legacy, false)?;
            if read(&db, b"1")? != legacy {
                return Err(Error::other("Migration mismatch"));
            }
        }
        Ok(_) => return Err(Error::other("Oversized legacy project")),
        Err(e) if e.kind() == ErrorKind::NotFound => (),
        Err(e) => return Err(e),
    }
    db.exec("PRAGMA user_version=1; COMMIT;")?;
    Ok(db)
}

fn read(db: &Db, id: &[u8]) -> io::Result<Vec<u8>> {
    scalar(
        db,
        "SELECT CAST(header || coalesce(source,x'') || coalesce(digest,x'') AS BLOB)
        FROM designs LEFT JOIN assets ON assets.id=designs.asset
        WHERE designs.id=CAST(? AS INTEGER)",
        &[id],
    )
}
fn active(db: &Db) -> io::Result<Vec<u8>> {
    scalar(db, "SELECT current FROM workspace", &[])
}
pub fn current(dir: &Path) -> io::Result<Vec<u8>> {
    let db = connect(dir)?;
    let id = active(&db).map_err(|_| Error::other("Missing active row"))?;
    let bytes = read(&db, &id).map_err(|_| Error::other("Missing design"))?;
    if bytes.is_empty() {
        if id == b"-4"
            && scalar(&db, "SELECT header IS NULL FROM designs WHERE id=-4", &[])? == b"1"
        {
            return Err(missing());
        }
        Err(Error::other("Empty stored design"))
    } else {
        Ok(bytes)
    }
}
fn store(db: &Db, body: &[u8], guard: bool) -> io::Result<()> {
    let parts = project_parts(body);
    if guard && parts.is_none() {
        return Err(invalid());
    }
    if let Some((header, source, tail)) = parts {
        let old = db.query(
            "SELECT source=? FROM assets JOIN designs ON designs.asset=assets.id
            WHERE designs.id=(SELECT current FROM workspace)",
            &[source],
        )?;
        if old.as_deref() == Some(b"0") && guard {
            return Err(invalid());
        }
        if old.as_deref() != Some(b"1") {
            db.query("INSERT INTO assets(source) VALUES(?)", &[source])?;
            db.exec("UPDATE designs SET asset=last_insert_rowid() WHERE id=(SELECT current FROM workspace);")?;
        }
        db.query(
            "UPDATE designs SET header=?,digest=? WHERE id=(SELECT current FROM workspace)",
            &[header, tail],
        )?;
    } else {
        // An old or damaged file must remain downloadable by the recovery UI.
        db.query("UPDATE designs SET header=?,asset=NULL,digest=NULL WHERE id=(SELECT current FROM workspace)",&[body])?;
    }
    Ok(())
}
fn check_id(s: &str) -> io::Result<()> {
    match s.parse::<i64>() {
        Ok(n) if n != 0 && (-4..=9007199254740991).contains(&n) && s == n.to_string() => Ok(()),
        _ => Err(invalid()),
    }
}
fn select(db: &Db, id: &[u8]) -> io::Result<()> {
    scalar(db,"UPDATE workspace SET current=(SELECT id FROM designs WHERE id=CAST(? AS INTEGER) AND trash=0) RETURNING current",&[id])?;
    db.exec("UPDATE designs SET recent=(SELECT max(recent)+1 FROM designs) WHERE id=(SELECT current FROM workspace);")
}

// Legacy callers and reviewed edits use the same transaction as the editor.
pub fn write(dir: &Path, op: &str, id: &str, project: &[u8], body: &[u8]) -> io::Result<()> {
    let db = connect(dir)?;
    db.exec("BEGIN IMMEDIATE;")?;
    if !matches!(op, "legacy" | "review") {
        check_id(id)?
    }
    let id = id.as_bytes();
    match op {
        "new" => {
            if id.starts_with(b"-") {
                return Err(invalid());
            }
            db.query("INSERT INTO designs(id,project) VALUES(CAST(? AS INTEGER),nullif(CAST(? AS TEXT),''))",&[id,project])?;
            select(&db, id)?;
        }
        "open" => {
            select(&db, id)?;
            let previous = read(&db, id)?;
            if !previous.is_empty() {
                // The editor validated and repacked a possibly older v1 file.
                if artwork(&previous).is_none() || artwork(&previous) != artwork(body) {
                    return Err(invalid());
                }
            }
        }
        "edit" if active(&db)? != id => return Err(invalid()),
        "legacy" => {
            // Older clients have no design IDs. A replacement must never destroy
            // the prior artwork or silently modify a built-in sample.
            let previous = read(&db, &active(&db)?)?;
            if previous.is_empty() || artwork(body).is_none() || artwork(&previous) != artwork(body)
            {
                let key = scalar(
                    &db,
                    "INSERT INTO designs(id) SELECT max(0,max(id))+1 FROM designs RETURNING id",
                    &[],
                )?;
                select(&db, &key)?;
            }
        }
        "edit" | "review" => (),
        _ => return Err(invalid()),
    }
    store(&db, body, op != "legacy")?;
    db.exec("COMMIT;")
}

const LIST: &str = "SELECT json_object('current',current,
    'projects',(SELECT json_group_array(name) FROM projects),
    'items',(SELECT json_group_array(json_object(
       'id',id,'label',label,'project',coalesce(project,''),'favorite',favorite,'trash',trash,
       'asset',asset,'stored',header IS NOT NULL,
       'name',CASE WHEN json_valid(CAST(substr(header,11) AS TEXT))
                   THEN CAST(json_extract(CAST(substr(header,11) AS TEXT),'$.name') AS TEXT) END))
       FROM (SELECT * FROM designs ORDER BY recent DESC,id DESC))) FROM workspace";
fn text(body: &[u8]) -> io::Result<&[u8]> {
    let label = std::str::from_utf8(body).map_err(|_| invalid())?;
    if label.trim().is_empty() || label.chars().any(char::is_control) || label.len() > 256 {
        return Err(invalid());
    }
    Ok(body)
}
// Caller holds the transaction and has checked the caller's project scope.
// The new design shares the immutable artwork, never the editable row.
fn duplicate(db: &Db, id: &[u8], label: &[u8]) -> io::Result<Vec<u8>> {
    scalar(
        db,
        "INSERT INTO designs(id,label,project,asset,header,digest,recent)
         SELECT (SELECT max(0,max(id))+1 FROM designs),CAST(? AS TEXT),project,asset,header,digest,(SELECT max(recent)+1 FROM designs)
         FROM designs WHERE id=CAST(? AS INTEGER) AND header IS NOT NULL AND trash=0 RETURNING id",
        &[text(label)?, id],
    )
}
fn change(db: &Db, op: &str, key: &str, body: &[u8]) -> io::Result<()> {
    if op == "example" && key == "0" {
        let [n, p, rest @ ..] = body else {
            return Err(invalid());
        };
        let (name, rest) = rest.split_at_checked(*n as usize).ok_or_else(invalid)?;
        let (project, doc) = rest.split_at_checked(*p as usize).ok_or_else(invalid)?;
        let (header, source, tail) = project_parts(doc).ok_or_else(invalid)?;
        db.query("INSERT INTO assets(source) VALUES(?)", &[source])?;
        db.query("INSERT INTO designs(id,label,project,asset,header,digest,recent)
          SELECT max(0,max(id))+1,CAST(? AS TEXT),nullif(CAST(? AS TEXT),''),last_insert_rowid(),?,?,max(recent)+1 FROM designs",
          &[text(name)?,project,header,tail])?;
        return Ok(());
    }
    if op == "project" && key == "0" {
        db.query(
            "INSERT INTO projects VALUES(CAST(? AS TEXT))",
            &[text(body)?],
        )?;
        return Ok(());
    }
    check_id(key)?;
    let id = key.as_bytes();
    match op {
        "rename" => {
            scalar(db,"UPDATE designs SET label=CAST(? AS TEXT) WHERE id=CAST(? AS INTEGER) AND trash=0 RETURNING id",&[text(body)?,id])?;
        }
        "move" => {
            scalar(db,"UPDATE designs SET project=nullif(CAST(? AS TEXT),'') WHERE id=CAST(? AS INTEGER) AND trash=0 RETURNING id",&[body,id])?;
        }
        "favorite" => {
            scalar(db,"UPDATE designs SET favorite=1-favorite WHERE id=CAST(? AS INTEGER) AND trash=0 RETURNING id",&[id])?;
        }
        "trash" => {
            if active(db)? == id {
                return Err(invalid());
            }
            scalar(
                db,
                "UPDATE designs SET trash=1 WHERE id=CAST(? AS INTEGER) AND trash=0 RETURNING id",
                &[id],
            )?;
        }
        "restore" => {
            scalar(
                db,
                "UPDATE designs SET trash=0 WHERE id=CAST(? AS INTEGER) AND trash=1 RETURNING id",
                &[id],
            )?;
        }
        "duplicate" => {
            duplicate(db, id, body)?;
        }
        _ => return Err(invalid()),
    }
    Ok(())
}

pub fn reply(result: io::Result<()>, revision: &mut u64) -> Reply {
    match result {
        Ok(()) => {
            *revision += 1;
            (200, MIME, revision.to_le_bytes().to_vec())
        }
        Err(e) if e.kind() == ErrorKind::InvalidInput => error(422),
        Err(e) if e.kind() == ErrorKind::NotFound => error(404),
        Err(_) => error(500),
    }
}
pub fn route(dir: &Path, revision: &mut u64, method: &str, path: &str, body: &[u8]) -> Reply {
    let parts: Vec<_> = path.split('/').collect();
    if parts.first().and_then(|v| v.parse().ok()) != Some(*revision) {
        return error(409);
    }
    let Ok(db) = connect(dir) else {
        return error(500);
    };
    match (method, parts.as_slice()) {
        ("GET", [_]) => match scalar(&db, LIST, &[]) {
            Ok(data) => (200, "application/json", data),
            Err(_) => error(500),
        },
        ("GET", [_, id]) if check_id(id).is_ok() => match read(&db, id.as_bytes()) {
            Ok(data) => (200, MIME, data),
            Err(e) if e.kind() == ErrorKind::NotFound => error(404),
            Err(_) => error(500),
        },
        ("POST", [_, op, id]) if body.len() <= 256 || *op == "example" => {
            let run = || {
                db.exec("BEGIN IMMEDIATE;")?;
                change(&db, op, id, body)?;
                db.exec("COMMIT;")
            };
            reply(run(), revision)
        }
        _ => error(404),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Temp(std::path::PathBuf);
    impl Temp {
        fn new(name: &str) -> Self {
            let path =
                std::env::temp_dir().join(format!("romy-catalog-{name}-{}", std::process::id()));
            fs::create_dir(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    // The editor integration test also loads a real checksummed v1 file.
    fn file(source: &[u8]) -> Vec<u8> {
        let meta = br#"{"name":"sol.png"}"#;
        [
            b"MDTF1\n".as_slice(),
            &(meta.len() as u32).to_be_bytes(),
            meta,
            source,
            &[0; 32],
        ]
        .concat()
    }
    #[test]
    fn garment_attachments_are_design_local_and_keep_the_primary_asset() {
        let folder = Temp::new("garment");
        let dir = &folder.0;
        let original = file(b"logo");
        write(dir, "new", "9", b"", &original).unwrap();
        let mut placed = original.clone();
        let pos = placed.len() - 32;
        placed[6] |= 128;
        placed.splice(pos..pos, *b"second print\0\0\0\x04");
        assert_eq!(artwork(&placed), Some(b"logo".as_slice()));
        write(dir, "edit", "9", b"", &placed).unwrap();
        assert_eq!(current(dir).unwrap(), placed);
        assert_eq!(scalar(&connect(dir).unwrap(), "SELECT count(*) FROM assets", &[]).unwrap(), b"1");
        placed[pos + 15] = 100;
        assert!(artwork(&placed).is_none());
        write(dir, "edit", "9", b"", &original).unwrap();
        assert_eq!(current(dir).unwrap(), original);
    }
    #[test]
    fn migration_round_trip_and_rollback() {
        let folder = Temp::new("migration");
        let dir = &folder.0;
        let old = dir.join("current.mdtf");
        let a = file(&[0, 255, 1, 0, 180, 254]);
        let b = file(b"other");
        fs::write(&old, &a).unwrap();
        assert_eq!(current(dir).unwrap(), a);
        write(dir, "new", "9", b"", &b).unwrap();
        assert_eq!(current(dir).unwrap(), b);
        assert_eq!(fs::read(&old).unwrap(), a);
        let db = connect(dir).unwrap();
        assert_eq!(read(&db, b"1").unwrap(), a);
        assert_eq!(scalar(&db, "PRAGMA integrity_check", &[]).unwrap(), b"ok");
        drop(db);
        // Rollback using a separate restore directory, never delete the live DB.
        let rollback = Temp::new("rollback");
        fs::copy(old, rollback.0.join("current.mdtf")).unwrap();
        assert_eq!(current(&rollback.0).unwrap(), a);
        assert_eq!(current(dir).unwrap(), b);
    }
    #[test]
    fn revision_trash_and_immutable_assets() {
        let folder = Temp::new("scope");
        let dir = &folder.0;
        let a = file(&[12, 0, 185, 255]);
        let b = file(b"unrelated artwork");
        let mut rev = 9;
        write(dir, "new", "21", b"", &a).unwrap();
        assert_eq!(route(dir, &mut rev, "POST", "8/trash/21", b"").0, 409);
        assert_eq!(route(dir, &mut rev, "POST", "9/trash/21", b"").0, 422);
        assert_eq!(route(dir, &mut rev, "POST", "9/rename/21", b"a\0b").0, 422);
        assert_eq!(
            route(dir, &mut rev, "POST", "9/duplicate/21", b"Copy").0,
            200
        );
        assert_eq!(
            route(dir, &mut rev, "POST", "9/duplicate/21", b"Copy").0,
            409
        );
        assert_eq!(route(dir, &mut rev, "GET", "10/22", b"").2, a);
        let db = connect(dir).unwrap();
        assert_eq!(
            scalar(&db, "SELECT count(*) FROM assets", &[]).unwrap(),
            b"1"
        );
        drop(db);
        assert!(write(dir, "open", "22", b"", &b).is_err());
        assert!(write(dir, "edit", "22", b"", &a).is_err());
        assert!(write(dir, "edit", "21", b"", &b).is_err());
        assert!(write(dir, "new", "23", b"missing project", &b).is_err());
        assert_eq!(route(dir, &mut rev, "GET", "10/23", b"").0, 404);
        assert_eq!(route(dir, &mut rev, "POST", "10/trash/22", b"").0, 200);
        assert!(write(dir, "open", "22", b"", &a).is_err());
        assert_eq!(active(&connect(dir).unwrap()).unwrap(), b"21");
        assert_eq!(route(dir, &mut rev, "POST", "11/restore/22", b"").0, 200);
        assert_eq!(route(dir, &mut rev, "GET", "12/22", b"").2, a);
        assert_eq!(current(dir).unwrap(), a);
    }
    #[test]
    fn unknown_version_and_partial_migration_never_replace_original() {
        let folder = Temp::new("invalid");
        let dir = &folder.0;
        let old = dir.join("current.mdtf");
        fs::create_dir(&old).unwrap();
        assert!(connect(dir).is_err());
        fs::remove_dir(&old).unwrap();
        let data = file(b"art");
        fs::write(&old, &data).unwrap();
        assert_eq!(current(dir).unwrap(), data);
        connect(dir)
            .unwrap()
            .exec("PRAGMA user_version=9;")
            .unwrap();
        assert!(current(dir).is_err());
        assert!(write(dir, "new", "7", b"", &data).is_err());
        assert_eq!(fs::read(old).unwrap(), data);
    }
}
