//! Small, fixed-route local endpoint. No user-controlled filesystem paths.
//! The launch secret never travels in a URL query or a log from the application.
mod catalog;
mod garment_live;
mod live;
mod proposal;
mod share;
mod sqlite;
use romy_dtf::{execute, MAX_BYTES};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const MAX_PROJECT: usize = 36 * 1024 * 1024;
// Bigger than a bounded draft (at most 1800 px a side, 12,960,256 bytes with the header), so only
// a near-full-size render claims a slot.
const HEAVY_BYTES: usize = 16_000_000;
// A single-user app: full-size renders run one at a time. Worst-case cleanup measured 525.7 MiB at
// 6400 x 6250, so two at once would not leave room in the container's 1 GiB.
const HEAVY_LIMIT: usize = 1;
type Reply = (u16, &'static str, Vec<u8>);
fn error(status: u16) -> Reply {
    (status, "text/plain", status.to_string().into_bytes())
}

struct State {
    token: String,
    live: Option<live::Live>,
    directory: String,
    revision: Mutex<u64>,
    bridge: Mutex<share::Bridge>,
    automation: Mutex<catalog::automation::Access>,
    heavy: AtomicUsize,
}
// Released when a request past draft size finishes, whichever way it returns.
struct HeavySlot<'a>(&'a AtomicUsize);
impl<'a> HeavySlot<'a> {
    fn reserve(counter: &'a AtomicUsize) -> Option<Self> {
        counter
            .fetch_update(Ordering::AcqRel, Ordering::Acquire, |c| {
                (c < HEAVY_LIMIT).then_some(c + 1)
            })
            .ok()
            .map(|_| HeavySlot(counter))
    }
}
impl Drop for HeavySlot<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::AcqRel);
    }
}
fn fetch(state: &State, method: &str, url: &str, body: Vec<u8>) -> Reply {
    let dir = Path::new(&state.directory);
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
            match catalog::current(dir) {
                Ok(p) => bytes.extend(p),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                _ => return error(500),
            }
            (200, mime, bytes)
        }
        (_, path) if path.starts_with("/api/library/") => catalog::route(
            dir,
            &mut state.revision.lock().unwrap(),
            method,
            &path[13..],
            &body,
        ),
        ("POST", path) if path.starts_with("/api/current/") => {
            let mut revision = state.revision.lock().unwrap();
            let parts: Vec<_> = path[13..].split('/').collect();
            if parts[0].parse().ok() != Some(*revision) {
                return error(409);
            }
            let (op, id, project, body) = match parts.as_slice() {
                [_] => ("legacy", "", &[][..], body.as_slice()),
                [_, op @ ("open" | "edit"), id] => (*op, *id, &[][..], body.as_slice()),
                [_, "new", id] => {
                    let Some(n) = body.get(..2) else {
                        return error(422);
                    };
                    let size = u16::from_be_bytes([n[0], n[1]]) as usize;
                    if size > 256 || body.len() < size + 2 {
                        return error(422);
                    }
                    ("new", *id, &body[2..size + 2], &body[2 + size..])
                }
                _ => return error(409),
            };
            if body.len() < 20 || body.len() > MAX_PROJECT || !body.starts_with(b"MDTF1\n") {
                return error(422);
            }
            catalog::reply(catalog::write(dir, op, id, project, body), &mut revision)
        }
        _ => error(404),
    }
}

// All writers serialize against the same revision, including older editor tabs.
fn write_project(dir: &Path, revision: &mut u64, body: &[u8]) -> Reply {
    catalog::reply(catalog::write(dir, "review", "", b"", body), revision)
}

// Sets unread to the body bytes a refused editor request still owes. Malformed and foreign
// requests leave it at zero, so another site cannot hold a slot with a large upload.
fn route<'s, T: Read>(
    input: T,
    state: &'s State,
    unread: &mut usize,
    slot: &mut Option<HeavySlot<'s>>,
) -> Reply {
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
            // Folded lines and "Content-Length : 1" would otherwise pass as unknown headers.
            if name.contains(|c: char| c.is_ascii_whitespace()) {
                return error(400);
            }
            let value = value.trim().to_owned();
            match name.to_ascii_lowercase().as_str() {
                "host" if host.is_none() => host = Some(value),
                "origin" if origin.is_none() => origin = Some(value),
                "authorization" if auth.is_none() => auth = Some(value),
                "content-length" if len.is_none() => {
                    let digits = value.bytes().all(|b| b.is_ascii_digit());
                    let Some(l) = value.parse().ok().filter(|_| digits) else {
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
    if origin.as_ref().is_some_and(|o| *o != format!("http://{h}")) {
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
    let n: usize = len.unwrap_or(0);
    *unread = n.saturating_sub(reader.buffer().len());
    // Only the adapter in the shared network namespace uses the internal Host.
    // The browser must use the editor bearer as well as a per-tab nonce.
    if method == "POST" && path.starts_with("/api/share/") {
        let adapter = h == "127.0.0.1:8080"
            && origin.is_none()
            && auth.as_deref().is_some_and(|v| v.starts_with("MCP "));
        let Some(key) = auth.as_deref().and_then(|v| {
            if adapter {
                v.strip_prefix("MCP ")
            } else {
                v.strip_prefix(&format!("Bearer {}.", state.token))
            }
        }) else {
            return error(401);
        };
        if !share::hex(key, 64) {
            return error(401);
        }
        let publish = !adapter && path == "/api/share/publish";
        let limit = if publish && state.live.is_some() {
            // RGBA + scanline filters, zlib blocks and PNG framing.
            MAX_BYTES + 1024 * 1024
        } else if !adapter && path == "/api/share/commit" {
            MAX_PROJECT + share::LIMIT
        } else if !adapter && matches!(path.as_str(), "/api/share/image" | "/api/share/garment_image") {
            share::PREVIEW + share::LIMIT
        } else {
            share::LIMIT
        };
        if n > limit {
            return error(413);
        }
        if publish {
            let Some(reserved) = HeavySlot::reserve(&state.heavy) else {
                return error(503);
            };
            *slot = Some(reserved);
        }
        let mut data = vec![0; n];
        if reader.read_exact(&mut data).is_err() {
            return error(400);
        }
        *unread = 0;
        let mut revision = state.revision.lock().unwrap();
        let mut bridge = state.bridge.lock().unwrap();
        if !adapter && (path == "/api/share/live" || publish) {
            let Some(live) = &state.live else {
                return error(403);
            };
            return if publish {
                bridge.publish(live, key, &data, *revision, Instant::now())
            } else {
                bridge.attach(live, key, &data, *revision, Instant::now())
            };
        }
        if path == "/api/share/commit" && !adapter {
            return bridge.commit(
                key,
                &data,
                &mut revision,
                Path::new(&state.directory),
                Instant::now(),
            );
        }
        return bridge.handle(!adapter, key, &path[11..], &data, *revision, Instant::now());
    }
    if let Some(action) = path.strip_prefix("/api/project/") {
        let owner = auth == Some(format!("Bearer {}", state.token));
        if !owner
            && (h != "127.0.0.1:8080"
                || origin.is_some()
                || !state.automation.lock().unwrap().accepts(auth.as_deref()))
        {
            return error(401);
        }
        let limit = match (owner, action) {
            (true, "grant") => MAX_PROJECT + 266,
            (false, path) if path.starts_with("variant/") => 256,
            (false, path) if path.starts_with("save/") => MAX_PROJECT,
            (false, "search") => 256,
            _ => 0,
        };
        if method != "POST" || n > limit {
            return error(400);
        }
        let mut data = vec![0; n];
        if reader.read_exact(&mut data).is_err() {
            return error(400);
        }
        *unread = 0;
        // Never hold the access lock while reading the request or waiting for the writer.
        let mut revision = state.revision.lock().unwrap();
        return state.automation.lock().unwrap().route(
            Path::new(&state.directory),
            &mut revision,
            owner,
            action,
            &data,
        );
    }
    if auth != Some(format!("Bearer {}", state.token)) {
        return error(401);
    }
    let limit = if path == "/api/render" {
        MAX_BYTES
    } else if path.starts_with("/api/library/") && path.ends_with("/example/0") {
        1024 * 1024
    } else if path.starts_with("/api/library/") {
        256
    } else if path.starts_with("/api/current/") && path.contains("/new/") {
        MAX_PROJECT + 258
    } else {
        MAX_PROJECT
    };
    if n > limit {
        return error(413);
    }
    // A render past draft size can carry knockout edge cleanup, whose cost rises with the image
    // regardless of this request's own flags; a second, smaller cap below the general connection
    // limit keeps four such renders at once from exceeding the container's memory limit the way
    // four draft-sized ones cannot. See docs/acceptance/r02-full-press.md.
    let heavy = path == "/api/render" && n > HEAVY_BYTES;
    if heavy {
        let Some(reserved) = HeavySlot::reserve(&state.heavy) else {
            return error(503);
        };
        *slot = Some(reserved);
    }
    let mut data = vec![0; n];
    if reader.read_exact(&mut data).is_err() {
        return error(400);
    }
    *unread = 0;
    fetch(state, &method, &path, data)
}

fn respond(mut stream: &TcpStream, reply: Reply) {
    let (code, mime, data) = reply;
    let _=write!(stream,"HTTP/1.1 {code} Response\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\nConnection: close\r\n\r\n",data.len());
    let _ = stream.write_all(&data);
}

// A request can be refused before its body is read. Closing with unread input resets the
// connection and can discard the reply, so the editor never learns that its key expired.
// Stops at the end of the body, so an answered client does not keep its slot.
fn discard(mut stream: &TcpStream, mut unread: usize) {
    if unread == 0 {
        return;
    }
    let _ = stream.shutdown(Shutdown::Write);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
    let end = Instant::now() + Duration::from_secs(10);
    let mut bytes = [0; 65536];
    while unread > 0 && Instant::now() < end {
        match stream.read(&mut bytes) {
            Ok(n) if n > 0 => unread = unread.saturating_sub(n),
            _ => break,
        }
    }
}

fn main() -> std::io::Result<()> {
    if std::env::args().nth(1).as_deref() == Some("batch-render") {
        let mut frame = Vec::new();
        std::io::stdin()
            .take(MAX_BYTES as u64 + 1)
            .read_to_end(&mut frame)?;
        if let Err(code) = execute(&mut frame) {
            std::process::exit(10 + code as i32);
        }
        return std::io::stdout().write_all(&frame);
    }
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
    let token = fs::read_to_string("/run/secrets/romy-dtf")?
        .trim()
        .to_owned();
    if token.len() != 64 || !token.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(std::io::Error::other("Missing launch secret"));
    }
    let mut seed = [0; 8];
    fs::File::open("/dev/urandom")?.read_exact(&mut seed)?;
    let state = Arc::new(State {
        token,
        live: live::Live::installed()?,
        directory: "/data".to_string(),
        bridge: Mutex::default(),
        automation: Mutex::new(catalog::automation::Access::installed()),
        revision: Mutex::new(u64::from_le_bytes(seed) >> 1),
        heavy: AtomicUsize::new(0),
    });
    serve(TcpListener::bind("0.0.0.0:8080")?, state);
    Ok(())
}

fn serve(listener: TcpListener, state: Arc<State>) {
    let count = Arc::new(AtomicUsize::new(0));
    for socket in listener.incoming().flatten() {
        let _ = socket.set_read_timeout(Some(Duration::from_secs(30)));
        let _ = socket.set_write_timeout(Some(Duration::from_secs(60)));
        if count.load(Ordering::Acquire) >= 4 {
            respond(&socket, error(503));
            continue;
        }
        count.fetch_add(1, Ordering::AcqRel);
        let count = count.clone();
        let state = state.clone();
        std::thread::spawn(move || {
            let mut unread = 0;
            let mut slot = None;
            let reply = route(&socket, &state, &mut unread, &mut slot);
            respond(&socket, reply);
            // Held until the response buffer is written or the write fails.
            drop(slot);
            discard(&socket, unread);
            count.fetch_sub(1, Ordering::AcqRel);
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use romy_dtf::HEADER;

    fn route<T: Read>(input: T, state: &State) -> Reply {
        super::route(input, state, &mut 0, &mut None)
    }

    #[test]
    fn heavy_slots_are_reserved_atomically() {
        let counter = AtomicUsize::new(0);
        let barrier = std::sync::Barrier::new(32);
        let granted = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for _ in 0..32 {
                scope.spawn(|| {
                    barrier.wait();
                    let slot = HeavySlot::reserve(&counter);
                    if slot.is_some() {
                        granted.fetch_add(1, Ordering::AcqRel);
                    }
                    barrier.wait();
                    assert!(counter.load(Ordering::Acquire) <= HEAVY_LIMIT);
                    barrier.wait();
                    drop(slot);
                });
            }
        });
        assert_eq!(granted.load(Ordering::Acquire), HEAVY_LIMIT);
        assert_eq!(counter.load(Ordering::Acquire), 0);
        let held = HeavySlot::reserve(&counter);
        assert!(held.is_some() && HeavySlot::reserve(&counter).is_none());
        drop(held);
        assert!(HeavySlot::reserve(&counter).is_some());
    }

    /// The same socket loop as the container, for tests/backend.ts. It needs no secret mount
    /// or fixed port, and the released binary gains no extra settings. Ends when stdin closes.
    #[test]
    #[ignore = "started by tests/backend.ts"]
    fn local_server() {
        let state = State {
            token: fs::read_to_string(std::env::var("ROMY_DTF_TEST_KEY").unwrap()).unwrap(),
            directory: std::env::var("ROMY_DTF_TEST_DATA").unwrap(),
            live: None,
            bridge: Mutex::default(),
            automation: Mutex::default(),
            revision: Mutex::new(1000),
            heavy: AtomicUsize::new(0),
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        println!("\nlistening {}", listener.local_addr().unwrap().port());
        std::thread::spawn(move || serve(listener, Arc::new(state)));
        std::io::copy(&mut std::io::stdin(), &mut std::io::sink()).unwrap();
    }

    // Exercise the HTTP parser and real persistence on hosts where opening a socket
    // is not available. Only compiled into the test executable.
    #[test]
    #[ignore = "started by tests/mcp-host.ts"]
    fn stdio_fixture() {
        let state = State {
            token: "fixture".into(),
            directory: std::env::var("ROMY_DTF_TEST_DATA").unwrap(),
            live: Some(live::Live {
                key: "a".repeat(64),
                directory: std::env::var("ROMY_DTF_TEST_DATA").unwrap().into(),
            }),
            bridge: Mutex::default(),
            automation: Mutex::new(catalog::automation::Access::fixture()),
            revision: Mutex::new(1000),
            heavy: AtomicUsize::new(0),
        };
        let mut input = std::io::stdin().lock();
        let mut output = std::io::stdout().lock();
        writeln!(output, "\nREADY").unwrap();
        output.flush().unwrap();
        let mut size = [0; 4];
        while input.read_exact(&mut size).is_ok() {
            let n = u32::from_le_bytes(size) as usize;
            assert!(n <= MAX_BYTES.max(MAX_PROJECT) + 16384);
            let mut request = vec![0; n];
            input.read_exact(&mut request).unwrap();
            let (code, _, data) = route(request.as_slice(), &state);
            output.write_all(&code.to_le_bytes()).unwrap();
            output
                .write_all(&(data.len() as u32).to_le_bytes())
                .unwrap();
            output.write_all(&data).unwrap();
            output.flush().unwrap();
        }
    }

    #[test]
    fn native_render_over_http() {
        let state = State {
            directory: String::new(),
            token: "check".into(),
            live: None,
            bridge: Mutex::default(),
            automation: Mutex::default(),
            revision: Mutex::new(0),
            heavy: AtomicUsize::new(0),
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
        let mut bytes = request(host, "", HEADER + 8).into_bytes();
        for field in [
            2u32, 169, 85, 300, 35, 22, 1, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 100, 220,
            0, 250, 0, 3000, 1, 0, 0, 0,
        ] {
            bytes.extend_from_slice(&field.to_le_bytes());
        }
        bytes.extend_from_slice(&[0, 0, 0, 255, 255, 170, 0, 160]);
        let (code, _, reply) = route(&bytes[..], &state);
        assert_eq!(code, 200);
        assert_eq!(&reply[HEADER..], &[0, 0, 0, 0, 255, 170, 0, 160]);
    }

    // Every refusal leaves the saved bytes, the revision and the directory as they were.
    #[test]
    fn refused_requests_preserve_the_project() {
        let dir = std::env::temp_dir().join(format!("romy-dtf-refused-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let saved = b"MDTF1\nsaved project bytes".to_vec();
        fs::write(dir.join("current.mdtf"), &saved).unwrap();
        let state = State {
            directory: dir.to_string_lossy().to_string(),
            token: "a1".repeat(32),
            live: None,
            bridge: Mutex::default(),
            automation: Mutex::default(),
            revision: Mutex::new(10),
            heavy: AtomicUsize::new(0),
        };
        let body = "MDTF1\nreplacement project";
        let host = "Host: 127.0.0.1:3847\r\n";
        let auth = format!("Authorization: Bearer {}\r\n", state.token);
        let size = format!("Content-Length: {}\r\n", body.len());
        let all = format!("{host}{auth}{size}");
        let path = "POST /api/current/10 HTTP/1.1";
        let key = &state.token;
        let cases = [
            // Credentials
            (401, path, format!("{host}{size}")),
            (401, path, format!("{host}{size}Authorization: Bearer \r\n")),
            (401, path, format!("{host}{size}Authorization: {key}\r\n")),
            (
                401,
                path,
                format!("{host}{size}Authorization: Basic {key}\r\n"),
            ),
            (
                401,
                path,
                format!("{host}{size}Authorization: Bearer {}\r\n", &key[1..]),
            ),
            (
                401,
                path,
                format!("{host}{size}Authorization: Bearer {key}0\r\n"),
            ),
            (401, path, format!("{host}{size}Cookie: key={key}\r\n")),
            (
                401,
                "POST /api/current/10?key=KEY HTTP/1.1",
                format!("{host}{size}"),
            ),
            (400, path, format!("{all}{auth}")),
            // Host and Origin
            (403, path, format!("{auth}{size}")),
            (403, path, format!("Host: example.org\r\n{auth}{size}")),
            (403, path, format!("Host: 127.0.0.1\r\n{auth}{size}")),
            (
                403,
                path,
                format!("Host: 127.0.0.1:3847.example.org\r\n{auth}{size}"),
            ),
            (400, path, format!("{all}{host}")),
            (403, path, format!("{all}Origin: null\r\n")),
            (403, path, format!("{all}Origin: http://example.org\r\n")),
            (
                403,
                path,
                format!("{all}Origin: https://127.0.0.1:3847\r\n"),
            ),
            (403, path, format!("{all}Origin: http://localhost:3847\r\n")),
            (
                403,
                path,
                format!("{all}Origin: http://127.0.0.1:3847.example.org\r\n"),
            ),
            // Size and framing
            (
                413,
                path,
                format!("{host}{auth}Content-Length: {}\r\n", MAX_PROJECT + 1),
            ),
            (
                400,
                path,
                format!("{host}{auth}Content-Length: {}\r\n", body.len() + 1),
            ),
            (400, path, format!("{host}{auth}Content-Length: -1\r\n")),
            (400, path, format!("{host}{auth}Content-Length: +26\r\n")),
            (400, path, format!("{host}{auth}Content-Length: 1e1\r\n")),
            (400, path, format!("{host}{auth}Content-Length:\r\n")),
            (
                400,
                path,
                format!("{host}{auth}Content-Length: 99999999999999999999\r\n"),
            ),
            (400, path, format!("{host}{auth}Content-Length : 26\r\n")),
            (400, path, format!("{all}{size}")),
            (400, path, format!("{all}Transfer-Encoding: chunked\r\n")),
            (400, path, format!("{all}Transfer-Encoding : chunked\r\n")),
            (400, path, format!("{all} folded: value\r\n")),
            (400, path, format!("{all}no separator\r\n")),
            (400, path, format!("{all}X: {}\r\n", "a".repeat(5000))),
            (400, path, format!("{all}{}", "X: a\r\n".repeat(2000))),
            (400, "POST /api/current/10 HTTP/1.0", all.clone()),
            (400, "POST /api/current/10", all.clone()),
            (400, "", all.clone()),
            // Project validation, revision and routes
            (422, path, format!("{host}{auth}")),
            (422, path, format!("{host}{auth}Content-Length: 19\r\n")),
            (409, "POST /api/current/9 HTTP/1.1", all.clone()),
            (409, "POST /api/current/11 HTTP/1.1", all.clone()),
            (409, "POST /api/current/ HTTP/1.1", all.clone()),
            (
                409,
                "POST /api/current/../current.mdtf HTTP/1.1",
                all.clone(),
            ),
            (404, "POST /api/current HTTP/1.1", all.clone()),
            (404, "PUT /api/current/10 HTTP/1.1", all.clone()),
            (404, "DELETE /api/current HTTP/1.1", all.clone()),
            (
                404,
                "GET /api/../../run/secrets/romy-dtf HTTP/1.1",
                all.clone(),
            ),
        ];
        for (status, line, headers) in cases {
            let reply = route(format!("{line}\r\n{headers}\r\n{body}").as_bytes(), &state);
            let label = format!("{line} {headers:.200}");
            // A refusal carries nothing but its status, so it cannot echo a key or a path.
            assert_eq!(
                (reply.0, reply.2),
                (status, status.to_string().into_bytes()),
                "{label}"
            );
            assert_eq!(
                fs::read(dir.join("current.mdtf")).unwrap(),
                saved,
                "{label}"
            );
            assert_eq!(*state.revision.lock().unwrap(), 10, "{label}");
            assert_eq!(fs::read_dir(&dir).unwrap().count(), 1, "{label}");
        }
        let foreign = body.replace("MDTF1", "MDTF2");
        let reply = route(format!("{path}\r\n{all}\r\n{foreign}").as_bytes(), &state);
        assert_eq!(reply.0, 422);
        assert_eq!(fs::read(dir.join("current.mdtf")).unwrap(), saved);

        // A write that fails keeps the project and its revision, and works once it can proceed.
        fs::create_dir(dir.join("workspace.sqlite3")).unwrap();
        let valid = format!("{path}\r\n{all}\r\n{body}");
        assert_eq!(route(valid.as_bytes(), &state).0, 500);
        assert_eq!(fs::read(dir.join("current.mdtf")).unwrap(), saved);
        assert_eq!(*state.revision.lock().unwrap(), 10);
        fs::remove_dir(dir.join("workspace.sqlite3")).unwrap();
        assert_eq!(route(valid.as_bytes(), &state).0, 200);
        assert_eq!(catalog::current(&dir).unwrap(), body.as_bytes());
        assert_eq!(fs::read(dir.join("current.mdtf")).unwrap(), saved);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn persistence_conflict_and_scope() {
        let dir = std::env::temp_dir().join(format!("romy-dtf-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let state = State {
            directory: dir.to_string_lossy().to_string(),
            token: "test".into(),
            live: None,
            bridge: Mutex::default(),
            automation: Mutex::default(),
            revision: Mutex::new(10),
            heavy: AtomicUsize::new(0),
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
        fs::remove_dir_all(dir).unwrap();
    }
}
