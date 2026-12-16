//! One operator-pinned manifest per disposable offline process. No arguments
//! received from the model are ever passed to the renderer or filesystem.
use std::fs;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Job {
    child: Option<(Child, Instant)>,
    finished: Option<&'static str>,
    cancelling: bool,
}
pub struct Report {
    pub state: &'static str,
    pub total: u32,
    pub processed: u32,
    pub failed: u32,
}
fn counts(data: &str) -> [u32; 3] {
    let values = data
        .split(' ')
        .map(str::parse::<u32>)
        .collect::<Result<Vec<_>, _>>();
    if let Ok(v) = values {
        if let [total, processed, failed] = v.as_slice() {
            if *total <= 20 && processed <= total && failed <= processed {
                return [*total, *processed, *failed];
            }
        }
    }
    [0; 3]
}
impl Job {
    pub fn call(&mut self, op: &str) -> std::io::Result<Report> {
        if let Some((child, started)) = &mut self.child {
            if let Some(status) = child.try_wait()? {
                self.finished = Some(match status.code() {
                    Some(0) => "completed",
                    Some(1) => "partial",
                    Some(2) => "cancelled",
                    _ => "failed",
                });
                self.child = None
            } else if started.elapsed() > Duration::from_secs(900) {
                child.kill()?;
                child.wait()?;
                self.child = None;
                self.finished = Some("timeout")
            }
        }
        if op == "run" && self.finished.is_none() && self.child.is_none() {
            let hash = std::env::var("ROMY_MANIFEST_SHA256")
                .map_err(|_| std::io::Error::other("manifest"))?;
            if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(std::io::Error::other("manifest"));
            }
            let child = Command::new("/usr/local/bin/node")
                .current_dir("/app")
                .args([
                    "--max-old-space-size=512",
                    "--import",
                    "tsx",
                    "mcp/batch/run.mjs",
                    "/input",
                    "/output",
                    "/app/romy-dtf",
                    "/tmp",
                    &hash,
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()?;
            self.child = Some((child, Instant::now()));
        }
        if op == "cancel" && self.child.is_some() {
            fs::write("/tmp/cancel", b"")?;
            self.cancelling = true;
        }
        let [total, processed, failed] =
            counts(&fs::read_to_string("/tmp/progress").unwrap_or_default());
        Ok(Report {
            state: self.finished.unwrap_or(if self.child.is_none() {
                "ready"
            } else if self.cancelling {
                "cancelling"
            } else {
                "running"
            }),
            total,
            processed,
            failed,
        })
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        if let Some((child, _)) = &mut self.child {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn bounded_progress() {
        assert_eq!(super::counts("12 5 1"), [12, 5, 1]);
        for invalid in ["21 4 1", "2 1 4", "1 2 0", "3 a 1", "1 1 0 0"] {
            assert_eq!(super::counts(invalid), [0; 3])
        }
    }
}
