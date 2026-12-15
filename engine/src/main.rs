//! Small, fixed-route local endpoint. No user-controlled filesystem paths.
//! The launch secret never travels in a URL query or a log from the application.
use romy_dtf::{execute, MAX_BYTES};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const MAX_PROJECT: usize = 36 * 1024 * 1024;
type Reply = (u16, &'static str, Vec<u8>);
fn error(status: u16) -> Reply {
    (status, "text/plain", status.to_string().into_bytes())
}

struct State {
    token: String,
    directory: String,
    revision: Mutex<u64>,
}
fn fetch(state: &State, method: &str, url: &str, body: Vec<u8>) -> Reply {
    let dir = Path::new(&state.directory);
    let project = dir.join("current.mdtf");
    let mime = "application/octet-stream";
    match (method, url) {
        ("POST", "/api/render") => {
            let mut command = body;
            match execute(&mut command) {
                Ok(_) => (200, mime, command),
                Err(_) => error(422),
            }
        }
        ("GET", "/api/current") => {
            let revision = state.revision.lock().unwrap();
            let mut bytes = revision.to_le_bytes().to_vec();
            match fs::read(project) {
                Ok(p) => bytes.extend(p),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                _ => return error(500),
            }
            (200, mime, bytes)
        }
        ("POST", path) if path.starts_with("/api/current/") => {
            let mut revision = state.revision.lock().unwrap();
            if path[13..].parse().ok() != Some(*revision) {
                return error(409);
            }
            if body.len() < 20 || !body.starts_with(b"MDTF1\n") {
                return error(422);
            }
            let tmp = dir.join("saving.tmp");
            let saved = (|| -> std::io::Result<()> {
                let mut file = fs::File::create(&tmp)?;
                file.write_all(&body)?;
                file.sync_all()?;
                fs::rename(&tmp, project)?;
                fs::File::open(dir)?.sync_all()
            })();
            if saved.is_err() {
                return error(500);
            }
            *revision += 1;
            (200, mime, revision.to_le_bytes().to_vec())
        }
        _ => error(404),
    }
}

fn route<T: Read>(input: T, state: &State) -> Reply {
    let mut reader = BufReader::new(input);
    let mut total = 0;
    let mut line = String::new();
    let mut method = String::new();
    let mut path = String::new();
    let (mut host, mut origin, mut auth, mut len) = (None, None, None, None);
    loop {
        line.clear();
        let Ok(n) = reader.by_ref().take(4096).read_line(&mut line) else {
            return error(400);
        };
        if n == 0 || !line.ends_with("\r\n") || total + n > 8192 {
            return error(400);
        }
        if total == 0 {
            let parts: Vec<_> = line.split_ascii_whitespace().collect();
            if parts.len() != 3 || parts[2] != "HTTP/1.1" {
                return error(400);
            }
            method = parts[0].to_owned();
            path = parts[1].to_owned();
        } else if line == "\r\n" {
            break;
        } else {
            let Some((name, value)) = line.split_once(':') else {
                return error(400);
            };
            let value = value.trim().to_owned();
            match name.to_ascii_lowercase().as_str() {
                "host" if host.is_none() => host = Some(value),
                "origin" if origin.is_none() => origin = Some(value),
                "authorization" if auth.is_none() => auth = Some(value),
                "content-length" if len.is_none() => {
                    let Ok(l) = value.parse::<usize>() else {
                        return error(400);
                    };
                    len = Some(l)
                }
                "host" | "origin" | "authorization" | "content-length" | "transfer-encoding" => {
                    return error(400)
                }
                _ => (),
            }
        }
        total += n;
    }
    let h = host.unwrap_or_default();
    if h != "127.0.0.1:3847" && h != "localhost:3847" && h != "127.0.0.1:8080" {
        return error(403);
    }
    if origin.is_some_and(|o| o != format!("http://{h}")) {
        return error(403);
    }
    if method == "GET" {
        if path == "/health" {
            return (200, "text/plain", b"OK".to_vec());
        }
        if path == "/" || path == "/index.html" {
            return match fs::read("dist/index.html") {
                Ok(html) => (200, "text/html; charset=utf-8", html),
                Err(_) => error(503),
            };
        }
    }
    if auth != Some(format!("Bearer {}", state.token)) {
        return error(401);
    }
    let n = len.unwrap_or(0);
    let limit = if path == "/api/render" {
        MAX_BYTES
    } else {
        MAX_PROJECT
    };
    if n > limit {
        return error(413);
    }
    let mut data = vec![0; n];
    if reader.read_exact(&mut data).is_err() {
        return error(400);
    }
    fetch(state, &method, &path, data)
}

fn respond(mut stream: TcpStream, reply: Reply) {
    let (code, mime, data) = reply;
    let _=write!(stream,"HTTP/1.1 {code} Response\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\nConnection: close\r\n\r\n",data.len());
    let _ = stream.write_all(&data);
}

fn main() -> std::io::Result<()> {
    if std::env::args().nth(1).as_deref() == Some("health") {
        let mut s = TcpStream::connect("127.0.0.1:8080")?;
        s.write_all(b"GET /health HTTP/1.1\r\nHost: 127.0.0.1:8080\r\n\r\n")?;
        let mut b = [0; 12];
        s.read_exact(&mut b)?;
        return if &b == b"HTTP/1.1 200" {
            Ok(())
        } else {
            Err(std::io::Error::other("health"))
        };
    }
    let token = fs::read_to_string("/run/secrets/romy-dtf")?.trim().to_owned();
    if token.len() != 64 || !token.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(std::io::Error::other("Missing launch secret"));
    }
    let mut seed = [0; 8];
    fs::File::open("/dev/urandom")?.read_exact(&mut seed)?;
    let state = Arc::new(State {
        token,
        directory: "/data".to_string(),
        revision: Mutex::new(u64::from_le_bytes(seed) >> 1),
    });
    let count = Arc::new(AtomicUsize::new(0));
    let listener = TcpListener::bind("0.0.0.0:8080")?;
    for socket in listener.incoming().flatten() {
        let _ = socket.set_read_timeout(Some(Duration::from_secs(30)));
        let _ = socket.set_write_timeout(Some(Duration::from_secs(60)));
        if count.load(Ordering::Acquire) >= 4 {
            respond(socket, error(503));
            continue;
        }
        count.fetch_add(1, Ordering::AcqRel);
        let count = count.clone();
        let state = state.clone();
        std::thread::spawn(move || {
            let reply = route(&socket, &state);
            respond(socket, reply);
            count.fetch_sub(1, Ordering::AcqRel);
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_render_over_http() {
        let state = State {
            directory: String::new(),
            token: "check".into(),
            revision: Mutex::new(0),
        };
        let request = |host: &str, extra: &str, len: usize| {
            format!("POST /api/render HTTP/1.1\r\nHost: {host}\r\nOrigin: http://{host}\r\nAuthorization: Bearer check\r\nContent-Length: {len}\r\n{extra}\r\n")
        };
        let host = "127.0.0.1:3847";
        assert_eq!(route(request("bad.test", "", 0).as_bytes(), &state).0, 403);
        assert_eq!(
            route(request(host, "Content-Length: 1\r\n", 0).as_bytes(), &state).0,
            400
        );
        assert_eq!(
            route(
                request(host, "Transfer-Encoding: chunked\r\n", 0).as_bytes(),
                &state
            )
            .0,
            400
        );
        assert_eq!(
            route(request(host, "", MAX_BYTES + 1).as_bytes(), &state).0,
            413
        );
        let mut bytes = request(host, "", 88).into_bytes();
        for field in [
            1u32, 169, 85, 300, 35, 22, 1, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0,
        ] {
            bytes.extend_from_slice(&field.to_le_bytes());
        }
        bytes.extend_from_slice(&[0, 0, 0, 255, 255, 170, 0, 160]);
        let (code, _, reply) = route(&bytes[..], &state);
        assert_eq!(code, 200);
        assert_eq!(&reply[80..], &[0, 0, 0, 0, 255, 170, 0, 160]);
    }

    #[test]
    fn persistence_conflict_and_scope() {
        let dir = std::env::temp_dir().join(format!("romy-dtf-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let state = State {
            directory: dir.to_string_lossy().to_string(),
            token: "test".into(),
            revision: Mutex::new(10),
        };
        let bytes = b"MDTF1\n123456789012345".to_vec();
        let request = |extra: &str| {
            format!("GET /api/current HTTP/1.1\r\nHost: 127.0.0.1:3847\r\n{extra}\r\n")
        };
        assert_eq!(route(request("").as_bytes(), &state).0, 401);
        assert_eq!(
            route(
                request("Origin: https://example.org\r\nAuthorization: Bearer test\r\n").as_bytes(),
                &state
            )
            .0,
            403
        );
        assert_eq!(
            fetch(&state, "POST", "/api/current/10", bytes.clone()).0,
            200
        );
        assert_eq!(
            fetch(&state, "POST", "/api/current/10", bytes.clone()).0,
            409
        );
        let res = route(request("Authorization: Bearer test\r\n").as_bytes(), &state);
        assert_eq!(&res.2[8..], &bytes);
        fs::remove_file(dir.join("current.mdtf")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
