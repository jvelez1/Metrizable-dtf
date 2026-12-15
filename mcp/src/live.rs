//! This process has no editor bearer. The browser confirms a separate random capability.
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
use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

pub struct Live(pub String);
type Args = Map<String, Value>;
const TOOLS:&[(&str,&str,&str)]=&[
    ("session_pair","connect","After the operator opens MCP in RomyDTF, show them the comparison code. They must approve this tab in the editor."),
    ("document_state","state","Read current shared settings, save and render status. Never infer artwork or production readiness."),
    ("geometry_measure","measure","Measure the shared canvas including transparent margins. Use the identifiers returned by document_state."),
    ("preview_render","preview","Consume one PNG thumbnail of this revision, at most 1024 px per side. The operator must first share it in the editor."),
    ("preflight_run","preflight","Inspect DTF reference warnings, including whether exact pixel checks are pending. The supplier is unverified."),
];

fn schema(op: &str) -> Value {
    let mut fields = json!({});
    if !matches!(op, "connect" | "state") {
        fields = json!({"documentId":{"type":"string","pattern":"^[a-f0-9]{32}$"},"sequence":{"type":"string","pattern":"^[0-9]{1,20}$"},"revision":{"type":"string","pattern":"^[0-9]{1,20}$"}});
    }
    let required: Vec<_> = fields.as_object().unwrap().keys().cloned().collect();
    json!({"type":"object","properties":fields,"required":required,"additionalProperties":false})
}
fn tool((name, op, desc): &(&'static str, &'static str, &'static str)) -> Tool {
    Tool::new(*name, *desc, schema(op).as_object().unwrap().clone()).with_annotations(
        ToolAnnotations::new()
            .read_only(*op != "connect")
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
    let id = args.get("documentId")?.as_str()?;
    if id.len() != 32 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let number = |k: &str| {
        let v = args.get(k)?.as_str()?;
        if v.len() > 20 || !v.bytes().all(|c| c.is_ascii_digit()) {
            return None;
        }
        v.parse::<u64>().ok()
    };
    Some(format!(
        "{id} {} {}",
        number("sequence")?,
        number("revision")?
    ))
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
        TOOLS.iter().find(|t| t.0 == name).map(tool)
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
            TOOLS.iter().map(tool).collect(),
        ))
    }
    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let op = TOOLS
            .iter()
            .find(|t| t.0 == request.name.as_ref())
            .ok_or_else(|| ErrorData::invalid_params("Unknown tool", None))?
            .1;
        let body = payload(op, &request.arguments.unwrap_or_default())
            .ok_or_else(|| ErrorData::invalid_params("Check arguments and document_state", None))?;
        let key = self.0.clone();
        let Ok(Ok((status, bytes))) =
            tokio::task::spawn_blocking(move || exchange(&key, op, &body)).await
        else {
            return Ok(failure("editor_unavailable"));
        };
        if status != 200 {
            let code = std::str::from_utf8(&bytes).unwrap_or("");
            return Ok(failure(match code {
                "share_preview_in_editor"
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
        if op == "preview" {
            let Ok(data) = String::from_utf8(bytes) else {
                return Ok(failure("invalid_reply"));
            };
            if !data.starts_with("iVBOR") || data.len() > 1_398_100 {
                return Ok(failure("invalid_reply"));
            }
            return Ok(CallToolResult::success(vec![ContentBlock::image(data, "image/png")]).into());
        }
        Ok(match serde_json::from_slice::<Value>(&bytes) {
            Ok(value) if value.is_object() => success(value),
            _ => failure("invalid_reply"),
        })
    }
}
