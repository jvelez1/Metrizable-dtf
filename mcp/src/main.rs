//! Synthetic probe, scoped editor or offline batch. Only rmcp handles protocol messages and framing.
mod batch;
mod garment;
mod live;
mod project;
use rmcp::{
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
        ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
        ToolAnnotations,
    },
    service::{QuitReason, RequestContext},
    transport::{async_rw::AsyncRwTransport, stdio_pipes},
    ErrorData, RoleServer, ServerHandler, ServiceExt,
};
use serde_json::{json, Map};

const TOOL: &str = "romy_dtf_sample";
const MAX_LINE_BYTES: usize = 64 * 1024;

struct Probe;

fn sample_tool() -> Tool {
    let schema = Map::from_iter([
        ("type".to_owned(), json!("object")),
        ("properties".to_owned(), json!({})),
        ("additionalProperties".to_owned(), json!(false)),
    ]);
    Tool::new(
        TOOL,
        "Measure a fixed synthetic RomyDTF sample. No files or editor connection.",
        schema,
    )
    .with_annotations(
        ToolAnnotations::new()
            .read_only(true)
            .destructive(false)
            .open_world(false),
    )
}

impl ServerHandler for Probe {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build()).with_server_info(
            Implementation::new("romy-dtf-probe", env!("CARGO_PKG_VERSION")),
        )
    }

    fn get_tool(&self, name: &str) -> Option<Tool> {
        (name == TOOL).then(sample_tool)
    }

    async fn list_tools(
        &self,
        request: Option<PaginatedRequestParams>,
        _: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        if request.is_some_and(|p| p.cursor.is_some()) {
            return Err(ErrorData::invalid_params("No further pages", None));
        }
        Ok(ListToolsResult::with_all_items(vec![sample_tool()]))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        _: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        if request.name.as_ref() != TOOL {
            return Err(ErrorData::invalid_params("Unknown tool", None));
        }
        if request
            .arguments
            .as_ref()
            .is_some_and(|args| !args.is_empty())
        {
            return Err(ErrorData::invalid_params(
                "The sample takes no arguments",
                None,
            ));
        }
        let (width, height, ppi) = (254, 127, 300);
        let plan = romy_dtf::plan(width * 1000, height * 1000, ppi, 35, false)
            .map_err(|_| ErrorData::internal_error("Cannot measure sample", None))?;
        let mut result = CallToolResult::success(vec![ContentBlock::text(format!(
            "RomyDTF synthetic sample only. No editor connection. {width} x {height} mm at {ppi} ppi = {} x {} px.",
            plan.width, plan.height
        ))]);
        result.structured_content = Some(json!({
            "synthetic": true,
            "editorConnected": false,
            "widthMm": width,
            "heightMm": height,
            "ppi": ppi,
            "widthPx": plan.width,
            "heightPx": plan.height,
        }));
        Ok(result.into())
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let (read, write) = stdio_pipes();
    let transport = AsyncRwTransport::new_server(read, write).with_max_line_length(MAX_LINE_BYTES);
    let mode = std::env::args().nth(1);
    if matches!(mode.as_deref(), Some("editor" | "live" | "batch" | "project")) {
        let adapter = if mode.as_deref() == Some("project") {
            live::Live::Project(Default::default())
        } else if mode.as_deref() == Some("batch") {
            live::Live::Batch(Default::default())
        } else if mode.as_deref() == Some("live") {
            let key = std::fs::read_to_string("/run/secrets/romy-live")?;
            let key = key.trim();
            if key.len() != 64 || !key.bytes().all(|c| c.is_ascii_hexdigit()) {
                return Err(std::io::Error::other("Invalid Live secret").into());
            }
            live::Live::Trusted(key.to_owned())
        } else {
            use std::io::Read;
            let mut bytes = [0u8; 32];
            std::fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
            let key = bytes.iter().map(|b| format!("{b:02x}")).collect();
            live::Live::Editor(key)
        };
        let server = adapter
            .serve(transport)
            .await
            .map_err(|_| std::io::Error::other("MCP initialization failed"))?;
        if let QuitReason::JoinError(error) = server.waiting().await? {
            return Err(error.into());
        }
        return Ok(());
    }
    let server = Probe
        .serve(transport)
        .await
        .map_err(|_| std::io::Error::other("MCP initialization failed"))?;
    if let QuitReason::JoinError(error) = server.waiting().await? {
        return Err(error.into());
    }
    Ok(())
}
