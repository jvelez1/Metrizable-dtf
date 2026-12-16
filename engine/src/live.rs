//! Authority for the local Live launcher. Only the editor gets a directory.
//! The adapter receives the separate Podman secret, never the web launch key.
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

pub struct Live {
    pub key: String,
    pub directory: PathBuf,
}

impl Live {
    pub fn installed() -> io::Result<Option<Self>> {
        let path = Path::new("/run/secrets/romy-live");
        let key = match fs::read_to_string(path) {
            Ok(raw) => raw.trim().to_owned(),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        if !super::share::hex(&key, 64) {
            return Err(io::Error::other("Invalid Live secret"));
        }
        Ok(Some(Self {
            key,
            directory: "/exports".into(),
        }))
    }

    // Only the server-generated request ID enters the path. Publish complete
    // files without replacing another file, even across a concurrent write.
    pub fn publish(&self, id: &str, png: &[u8]) -> io::Result<()> {
        if !super::share::hex(id, 32) {
            return Err(io::Error::other("Invalid export ID"));
        }
        let tmp = self.directory.join(format!(".{id}.part"));
        let dest = self.directory.join(format!("RomyDTF-{id}.png"));
        let mut file = OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        let result = (|| {
            file.write_all(png)?;
            file.sync_all()?;
            drop(file);
            fs::hard_link(&tmp, dest)?;
            Ok(())
        })();
        let _ = fs::remove_file(tmp);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn never_replaces_output_or_accepts_a_path() {
        let directory = std::env::temp_dir().join(format!("romy-live-{}", std::process::id()));
        fs::create_dir(&directory).unwrap();
        let live = Live {
            key: "b".repeat(64),
            directory,
        };
        let id = "a".repeat(32);
        assert!(live.publish("../outside", b"rejected").is_err());
        live.publish(&id, b"first").unwrap();
        assert!(live.publish(&id, b"second").is_err());
        assert_eq!(
            fs::read(live.directory.join(format!("RomyDTF-{id}.png"))).unwrap(),
            b"first"
        );
        assert_eq!(fs::read_dir(&live.directory).unwrap().count(), 1);
        fs::remove_dir_all(live.directory).unwrap();
    }
}
