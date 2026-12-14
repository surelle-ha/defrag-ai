use rmcp::{
    model::{CallToolRequestParams, Tool},
    service::RunningService,
    transport::{
        streamable_http_client::StreamableHttpClientTransportConfig, StreamableHttpClientTransport,
        TokioChildProcess,
    },
    RoleClient, ServiceExt,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, State};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerConfig {
    pub id: String,
    pub name: String,
    pub transport: String,
    #[serde(default)]
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub url: String,
}
struct Connection {
    service: Arc<RunningService<RoleClient, ()>>,
    tools: Vec<Tool>,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    id: String,
    server_id: String,
    server_name: String,
    name: String,
    arguments: Value,
    #[serde(skip)]
    created: Option<Instant>,
    approved: bool,
}
pub struct Mcp {
    path: PathBuf,
    configs: Mutex<Vec<ServerConfig>>,
    connections: Mutex<HashMap<String, Connection>>,
    reviews: Mutex<HashMap<String, Review>>,
    grants: Mutex<Vec<String>>,
    active: Mutex<HashMap<String, tokio_util::sync::CancellationToken>>,
    gate: tokio::sync::Mutex<()>,
}
fn validate(config: &ServerConfig) -> Result<(), String> {
    uuid::Uuid::parse_str(&config.id).map_err(|_| "Invalid server ID.")?;
    if config.name.trim().is_empty()
        || config.name.len() > 80
        || config.args.len() > 64
        || config.args.iter().any(|s| s.len() > 4096)
    {
        return Err("Use a server name and bounded command arguments.".into());
    }
    match config.transport.as_str() {
        "stdio" if !config.command.trim().is_empty() && config.command.len() < 4096 => Ok(()),
        "http" => {
            let url = reqwest::Url::parse(&config.url).map_err(|_| "Invalid MCP endpoint.")?;
            if !url.username().is_empty() || url.password().is_some() || url.fragment().is_some() {
                return Err("Put credentials in the session token field, not the URL.".into());
            }
            if url.scheme() != "https"
                && !(url.scheme() == "http"
                    && matches!(
                        url.host_str(),
                        Some("localhost" | "127.0.0.1" | "[::1]" | "::1")
                    ))
            {
                return Err("Use HTTPS, or HTTP on localhost.".into());
            }
            Ok(())
        }
        _ => Err("Choose stdio or Streamable HTTP.".into()),
    }
}
impl Mcp {
    pub fn new(app: &tauri::AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let path = app.path().app_local_data_dir()?.join("mcp.json");
        let configs: Vec<ServerConfig> = std::fs::read(&path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        Ok(Self {
            path,
            configs: Mutex::new(configs),
            connections: Mutex::new(HashMap::new()),
            reviews: Mutex::new(HashMap::new()),
            grants: Mutex::new(vec![]),
            active: Mutex::new(HashMap::new()),
            gate: tokio::sync::Mutex::new(()),
        })
    }
    pub fn shutdown(&self) {
        for (_, token) in self.active.lock().unwrap().drain() {
            token.cancel();
        }
        for (_, connection) in self.connections.lock().unwrap().drain() {
            connection.service.cancellation_token().cancel();
        }
        self.grants.lock().unwrap().clear();
        self.reviews.lock().unwrap().clear();
    }
}
#[tauri::command]
pub fn mcp_status(state: State<Mcp>) -> Value {
    let connected = state.connections.lock().unwrap();
    let tools:Vec<Value>=connected.iter().flat_map(|(id,c)|c.tools.iter().map(move|tool|json!({"serverId":id,"name":tool.name,"description":tool.description,"inputSchema":tool.input_schema}))).collect();
    json!({"servers":state.configs.lock().unwrap().clone(),"connected":connected.keys().collect::<Vec<_>>(),"tools":tools,"allowed":state.grants.lock().unwrap().clone()})
}
#[tauri::command]
pub async fn mcp_save(state: State<'_, Mcp>, config: ServerConfig) -> Result<(), String> {
    validate(&config)?;
    state
        .reviews
        .lock()
        .unwrap()
        .retain(|_, r| r.server_id != config.id);
    let _guard = state.gate.lock().await;
    if let Some(c) = state.connections.lock().unwrap().remove(&config.id) {
        c.service.cancellation_token().cancel();
    }
    state.grants.lock().unwrap().retain(|id| id != &config.id);
    let mut next = state.configs.lock().unwrap().clone();
    next.retain(|c| c.id != config.id);
    if next.len() >= 16 {
        return Err("Up to 16 MCP servers are supported.".into());
    }
    next.push(config);
    let bytes = serde_json::to_vec_pretty(&next).map_err(|e| e.to_string())?;
    tokio::fs::write(&state.path, bytes)
        .await
        .map_err(|e| e.to_string())?;
    *state.configs.lock().unwrap() = next;
    Ok(())
}
#[tauri::command]
pub async fn mcp_remove(state: State<'_, Mcp>, id: String) -> Result<(), String> {
    state
        .reviews
        .lock()
        .unwrap()
        .retain(|_, r| r.server_id != id);
    let _guard = state.gate.lock().await;
    if let Some(c) = state.connections.lock().unwrap().remove(&id) {
        c.service.cancellation_token().cancel();
    }
    state.grants.lock().unwrap().retain(|v| v != &id);
    let mut next = state.configs.lock().unwrap().clone();
    next.retain(|c| c.id != id);
    tokio::fs::write(
        &state.path,
        serde_json::to_vec_pretty(&next).map_err(|e| e.to_string())?,
    )
    .await
    .map_err(|e| e.to_string())?;
    *state.configs.lock().unwrap() = next;
    Ok(())
}
#[tauri::command]
pub fn mcp_disconnect(state: State<Mcp>, id: String) {
    if let Some(c) = state.connections.lock().unwrap().remove(&id) {
        c.service.cancellation_token().cancel();
    }
    state.grants.lock().unwrap().retain(|v| v != &id);
    state
        .reviews
        .lock()
        .unwrap()
        .retain(|_, r| r.server_id != id);
}
#[tauri::command]
pub fn mcp_revoke(state: State<Mcp>, id: String) {
    state.grants.lock().unwrap().retain(|v| v != &id);
}
#[tauri::command]
pub async fn mcp_connect(
    state: State<'_, Mcp>,
    id: String,
    token: Option<String>,
    env: Option<HashMap<String, String>>,
) -> Result<(), String> {
    let _guard = state.gate.lock().await;
    let config = state
        .configs
        .lock()
        .unwrap()
        .iter()
        .find(|c| c.id == id)
        .cloned()
        .ok_or("Server not found.")?;
    validate(&config)?;
    state
        .reviews
        .lock()
        .unwrap()
        .retain(|_, r| r.server_id != config.id);
    if let Some(c) = state.connections.lock().unwrap().remove(&id) {
        c.service.cancellation_token().cancel();
    }
    state.grants.lock().unwrap().retain(|v| v != &id);
    let service = tokio::time::timeout(Duration::from_secs(30), async {
        if config.transport == "stdio" {
            let mut cmd = rmcp::transport::which_command(&config.command)
                .map_err(|e| format!("Server program not found: {e}"))?;
            cmd.args(&config.args).env_clear();
            for key in [
                "PATH",
                "SystemRoot",
                "USERPROFILE",
                "APPDATA",
                "LOCALAPPDATA",
                "TEMP",
                "TMP",
                "HOME",
                "ComSpec",
                "PATHEXT",
                "ProgramFiles",
                "ProgramFiles(x86)",
            ] {
                if let Some(value) = std::env::var_os(key) {
                    cmd.env(key, value);
                }
            }
            let env = env.unwrap_or_default();
            if env.len() > 64
                || env.iter().any(|(k, v)| {
                    k.is_empty()
                        || k.len() > 128
                        || v.len() > 8192
                        || k.contains(['=', '\0'])
                        || v.contains('\0')
                })
            {
                return Err("Invalid session environment.".into());
            }
            cmd.envs(env);
            cmd.kill_on_drop(true);
            let mut command = process_wrap::tokio::CommandWrap::from(cmd);
            command.wrap(process_wrap::tokio::KillOnDrop);
            #[cfg(windows)]
            {
                command.wrap(process_wrap::tokio::CreationFlags(0x08000000));
                command.wrap(process_wrap::tokio::JobObject);
            }
            let transport = TokioChildProcess::builder(command)
                .max_line_length(2 * 1024 * 1024)
                .spawn()
                .map(|v| v.0)
                .map_err(|e| format!("Could not launch server: {e}"))?;
            ().serve(transport)
                .await
                .map_err(|e| format!("MCP connection failed: {e}"))
        } else {
            let mut config = StreamableHttpClientTransportConfig::with_uri(config.url);
            config.auth_header = token.filter(|t| !t.trim().is_empty());
            config.max_json_response_size = 2 * 1024 * 1024;
            config.max_sse_event_size = 2 * 1024 * 1024;
            ().serve(StreamableHttpClientTransport::from_config(config))
                .await
                .map_err(|e| format!("MCP connection failed: {e}"))
        }
    })
    .await
    .map_err(|_| "MCP connection timed out.")??;
    let service = Arc::new(service);
    let tools = tokio::time::timeout(
        Duration::from_secs(20),
        service.list_all_tools_with_max_pages(8),
    )
    .await
    .map_err(|_| "Tool discovery timed out.")?
    .map_err(|e| e.to_string())?
    .items;
    if tools.len() > 128 || serde_json::to_vec(&tools).map_err(|e| e.to_string())?.len() > 512_000 {
        service.cancellation_token().cancel();
        return Err("Server tool catalog is too large (128 tools / 512 KB).".into());
    }
    state
        .connections
        .lock()
        .unwrap()
        .insert(id, Connection { service, tools });
    Ok(())
}
#[tauri::command]
pub fn mcp_prepare(
    state: State<Mcp>,
    server_id: String,
    name: String,
    arguments: Value,
) -> Result<Review, String> {
    if !arguments.is_object()
        || serde_json::to_vec(&arguments)
            .map_err(|e| e.to_string())?
            .len()
            > 16000
    {
        return Err("MCP arguments must be an object up to 16 KB.".into());
    }
    if !state
        .connections
        .lock()
        .unwrap()
        .get(&server_id)
        .is_some_and(|c| c.tools.iter().any(|t| t.name == name))
    {
        return Err("This MCP tool is not connected. Refresh the connection.".into());
    }
    let server_name = state
        .configs
        .lock()
        .unwrap()
        .iter()
        .find(|c| c.id == server_id)
        .map(|c| c.name.clone())
        .ok_or("Server removed.")?;
    let approved = state.grants.lock().unwrap().contains(&server_id);
    let review = Review {
        id: uuid::Uuid::new_v4().to_string(),
        server_id,
        server_name,
        name,
        arguments,
        created: Some(Instant::now()),
        approved,
    };
    let mut reviews = state.reviews.lock().unwrap();
    reviews.retain(|_, r| r.created.unwrap().elapsed() < Duration::from_secs(300));
    if reviews.len() >= 16 {
        return Err("Too many pending MCP reviews.".into());
    }
    reviews.insert(review.id.clone(), review.clone());
    Ok(review)
}
#[tauri::command]
pub fn mcp_cancel(state: State<Mcp>, id: String) {
    state.reviews.lock().unwrap().remove(&id);
    if let Some(token) = state.active.lock().unwrap().remove(&id) {
        token.cancel();
    }
}
#[tauri::command]
pub async fn mcp_call(state: State<'_, Mcp>, id: String, scope: String) -> Result<Value, String> {
    let review = state
        .reviews
        .lock()
        .unwrap()
        .remove(&id)
        .ok_or("MCP review expired or consumed.")?;
    if review.created.unwrap().elapsed() > Duration::from_secs(300)
        || !matches!(scope.as_str(), "once" | "session")
    {
        return Err("Review expired or approval scope is invalid.".into());
    }
    let client = state
        .connections
        .lock()
        .unwrap()
        .get(&review.server_id)
        .map(|c| c.service.clone())
        .ok_or("Server disconnected.")?;
    if review.approved && !state.grants.lock().unwrap().contains(&review.server_id) {
        return Err("Session approval was revoked. Review this call again.".into());
    }
    if scope == "session" {
        let mut grants = state.grants.lock().unwrap();
        if !grants.contains(&review.server_id) {
            grants.push(review.server_id.clone());
        }
    }
    let params = CallToolRequestParams::new(review.name)
        .with_arguments(review.arguments.as_object().unwrap().clone());
    let cancel = tokio_util::sync::CancellationToken::new();
    state
        .active
        .lock()
        .unwrap()
        .insert(id.clone(), cancel.clone());
    let outcome = tokio::select! { _=cancel.cancelled()=>Err("MCP call cancelled; remote work may have continued. Inspect state before retrying.".into()),
    result=tokio::time::timeout(Duration::from_secs(60), client.call_tool(params))=>result
      .map_err(|_| {
          "MCP call timed out; remote work may have continued. Inspect state before retrying.".to_string()
      }).and_then(|v|v.map_err(|e| e.to_string())) };
    state.active.lock().unwrap().remove(&id);
    let result = outcome?;
    let data = serde_json::to_value(result).map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec(&data).map_err(|e| e.to_string())?;
    if bytes.len() > 256_000 {
        return Err("MCP output exceeded 256 KB. Request a smaller result.".into());
    }
    Ok(data)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn endpoints_and_command_bounds() {
        let mut c = ServerConfig {
            id: uuid::Uuid::new_v4().to_string(),
            name: "Fixture".into(),
            transport: "http".into(),
            command: String::new(),
            args: vec![],
            url: "http://127.0.0.1:9876/mcp".into(),
        };
        assert!(validate(&c).is_ok());
        for url in [
            "http://example.com/mcp",
            "file:///C:/secret",
            "https://user:password@example.com/mcp",
        ] {
            c.url = url.into();
            assert!(validate(&c).is_err());
        }
    }
}
