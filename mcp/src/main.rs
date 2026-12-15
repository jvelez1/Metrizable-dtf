//! MCP 01 only. A fixed synthetic case, with no editor credentials or file inputs.
use std::collections::HashMap;
use std::io::{self, BufRead, Read, Write};
use tinyjson::JsonValue as Value;

type Object = HashMap<String, Value>;
const MAX_LINE: u64 = 64 * 1024;
const TOOL: &str = "romy_dtf_sample";
const VERSION: &str = "2025-11-25";

#[derive(PartialEq, Eq)]
enum Phase {
    New,
    Starting,
    Ready,
}

fn error(id: &str, code: i32, message: &str) -> String {
    format!(r#"{{"jsonrpc":"2.0","id":{id},"error":{{"code":{code},"message":"{message}"}}}}"#)
}

fn string<'a>(obj: &'a Object, key: &str) -> Option<&'a str> {
    obj.get(key)?.get::<String>().map(String::as_str)
}

// Bound recursion before passing untrusted data to the recursive JSON parser.
fn parse(bytes: &[u8]) -> Option<Value> {
    let line = std::str::from_utf8(bytes).ok()?;
    let (mut depth, mut quoted, mut escaped) = (0usize, false, false);
    for c in line.bytes() {
        if escaped {
            escaped = false;
        } else if quoted && c == b'\\' {
            escaped = true;
        } else if c == b'"' {
            quoted = !quoted;
        } else if !quoted {
            match c {
                b'{' | b'[' if depth >= 32 => return None,
                b'{' | b'[' => depth += 1,
                b'}' | b']' => depth = depth.checked_sub(1)?,
                _ => (),
            }
        }
    }
    line.parse().ok()
}

fn sample() -> String {
    let (width, height, ppi) = (254, 127, 300);
    let plan = romy_dtf::plan(width * 1000, height * 1000, ppi, 35, false)
        .expect("fixed fixture fits engine limits");
    let (w, h) = (plan.width, plan.height);
    format!(
        r#"{{"content":[{{"type":"text","text":"RomyDTF synthetic sample only. No editor connection. {width} x {height} mm at {ppi} ppi yields {w} x {h} px."}}],"structuredContent":{{"synthetic":true,"editorConnected":false,"widthMm":{width},"heightMm":{height},"ppi":{ppi},"widthPx":{w},"heightPx":{h}}}}}"#
    )
}

fn respond(phase: &mut Phase, bytes: &[u8]) -> Option<String> {
    let invalid = || Some(error("null", -32600, "Invalid Request"));
    let Some(value) = parse(bytes) else {
        return Some(error("null", -32700, "Parse error"));
    };
    let Some(request) = value.get::<Object>() else {
        return invalid();
    };
    let Some(method) = string(request, "method") else {
        return invalid();
    };
    if string(request, "jsonrpc") != Some("2.0") {
        return invalid();
    }
    let empty = Object::new();
    let params = match request.get("params") {
        None => Some(&empty),
        Some(value) => value.get::<Object>(),
    };
    let id = match request.get("id") {
        None => {
            if method == "notifications/initialized"
                && *phase == Phase::Starting
                && params.is_some()
            {
                *phase = Phase::Ready;
            }
            return None;
        }
        Some(Value::String(s)) => Value::String(s.clone()).stringify().ok()?,
        Some(Value::Number(n)) if n.fract() == 0. && n.abs() <= 9_007_199_254_740_991. => {
            n.to_string()
        }
        _ => return invalid(),
    };
    let bad_params = || Some(error(&id, -32602, "Invalid params"));
    let Some(params) = params else {
        return bad_params();
    };
    let result = match method {
        "ping" => "{}".to_owned(),
        "initialize" if *phase == Phase::New => {
            let Some(requested) = string(params, "protocolVersion") else {
                return bad_params();
            };
            if !matches!(params.get("capabilities"), Some(Value::Object(_)))
                || !matches!(params.get("clientInfo"), Some(Value::Object(c)) if string(c,"name").is_some() && string(c,"version").is_some())
            {
                return bad_params();
            }
            let protocol = match requested {
                "2025-06-18" => "2025-06-18",
                _ => VERSION,
            };
            *phase = Phase::Starting;
            format!(
                r#"{{"protocolVersion":"{protocol}","capabilities":{{"tools":{{}}}},"serverInfo":{{"name":"romy-dtf-probe","version":"{}"}}}}"#,
                env!("CARGO_PKG_VERSION")
            )
        }
        "initialize" => return Some(error(&id, -32600, "Already initialized")),
        _ if *phase != Phase::Ready => return Some(error(&id, -32002, "Not initialized")),
        "tools/list" => {
            if params.contains_key("cursor") {
                return bad_params();
            }
            format!(
                r#"{{"tools":[{{"name":"{TOOL}","description":"Return the fixed RomyDTF synthetic sizing sample. Cannot access the editor or any files.","inputSchema":{{"type":"object","properties":{{}},"additionalProperties":false}},"annotations":{{"readOnlyHint":true,"destructiveHint":false,"openWorldHint":false}}}}]}}"#
            )
        }
        "tools/call" => {
            let empty_arguments = match params.get("arguments") {
                None => true,
                Some(Value::Object(args)) => args.is_empty(),
                _ => false,
            };
            if string(params, "name") != Some(TOOL) || !empty_arguments {
                return bad_params();
            }
            sample()
        }
        _ => return Some(error(&id, -32601, "Method not found")),
    };
    Some(format!(
        r#"{{"jsonrpc":"2.0","id":{id},"result":{result}}}"#
    ))
}

fn main() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut phase = Phase::New;
    let mut line = Vec::new();
    loop {
        line.clear();
        let size = input
            .by_ref()
            .take(MAX_LINE + 1)
            .read_until(b'\n', &mut line)?;
        if size == 0 {
            return Ok(());
        }
        // End the session rather than treating the tail of a long line as a new request.
        if size as u64 > MAX_LINE {
            writeln!(output, "{}", error("null", -32600, "Request too large"))?;
            return output.flush();
        }
        if let Some(reply) = respond(&mut phase, &line) {
            writeln!(output, "{reply}")?;
            output.flush()?;
        }
    }
}
