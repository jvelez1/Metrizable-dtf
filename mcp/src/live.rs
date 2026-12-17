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
    ("session_pair", "connect", "Check automatic connection. No code in Live mode. Start with document_state."),
    ("document_state", "state", "Read the current Live tab. Refresh identifiers after edits. Wait for save and render to settle."),
    ("geometry_measure", "measure", "Measure the current document including transparent margins."),
    ("preview_render", "preview", "Read a processed thumbnail when enabled for this design. Source files stay local."),
    ("commands_apply", "apply", "Request a pending proposal in Live mode. Poll request_status until applied."),
    ("request_status", "status", "Check the last request. Only applied confirms an edit. Generated confirms the PNG was saved as RomyDTF-<proposalId>.png."),
    ("history_undo", "undo", "Undo one step automatically. Poll request_status until applied."),
    ("history_redo", "redo", "Redo one step automatically. Poll request_status until applied."),
    ("commands_propose", "propose", "For explicit review only. Use commands_edit for immediate changes."),
    ("export_create", "export", "Write a new transparent PNG in the approved local folder. Poll request_status until generated. No path arguments or overwrite."),
    ("preflight_run", "preflight", "Check reference warnings and pending pixel checks for the current design."),
    ("commands_edit", "edit", "Apply one reversible set of changes to the current Live document without another click. Poll request_status until applied. Refresh document_state before the next operation."),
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
            "color" => {
                let s = value.as_str()?.strip_prefix('#')?;
                if s.len() != 6 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return None;
                }
                u64::from_str_radix(s, 16).ok()?
            }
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
    if matches!(op, "propose" | "edit") {
        fields["changes"] = changes_schema()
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
                "state" | "measure" | "preflight" | "status" | "inspect" | "progress" | "project_search" | "project_inspect"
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
    if matches!(op, "propose" | "edit") {
        return Some(format!("{base}\n{}", changes(args.get("changes")?)?));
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
        if op == "preview" {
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
    fn separate_catalogs_and_closed_schemas() {
        let editor = Live::Editor("a".repeat(64));
        let batch = Live::Batch(Default::default());
        assert_eq!(editor.catalog().len(), 11);
        assert!(editor.get_tool("commands_edit").is_none());
        let live = Live::Trusted("c".repeat(64));
        assert!(live.get_tool("commands_edit").is_some());
        assert_eq!(live.catalog().len(), 12);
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
