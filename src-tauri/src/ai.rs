use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::Read,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::Duration,
};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Model {
    id: String,
    label: String,
    repo: String,
    revision: String,
    file: String,
    size: u64,
    sha256: String,
    min_ram_gb: f64,
    load_ram_gb: f64,
    context_size: usize,
    documents: bool,
    images: bool,
    projection: Option<Projection>,
}
#[derive(Clone, Deserialize, Serialize)]
struct Projection {
    file: String,
    size: u64,
    sha256: String,
}
impl Model {
    fn assets(&self) -> Vec<Model> {
        let mut base = self.clone();
        base.projection = None;
        let mut assets = vec![base.clone()];
        if let Some(projection) = &self.projection {
            base.file = projection.file.clone();
            base.size = projection.size;
            base.sha256 = projection.sha256.clone();
            assets.push(base);
        }
        assets
    }
}
fn catalog() -> Vec<Model> {
    serde_json::from_str(include_str!("../../models.json")).expect("Valid bundled catalog")
}
fn model_entry(id: &str) -> Result<Model, String> {
    catalog()
        .into_iter()
        .find(|m| m.id == id)
        .ok_or_else(|| "Choose a model from the library.".into())
}
struct Engine {
    configuration: String,
    child: Child,
    url: String,
    key: String,
    model: String,
}
pub fn runtime_path(app: &AppHandle, gpu: bool) -> Result<PathBuf, Box<dyn std::error::Error>> {
    let directory = if gpu { "runtime-vulkan" } else { "runtime" };
    #[cfg(debug_assertions)]
    let root = {
        let _ = app;
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
    };
    #[cfg(not(debug_assertions))]
    let root = app.path().resource_dir()?;
    Ok(root.join(directory).join("llama-server.exe"))
}
pub struct Inference {
    acceleration: Mutex<crate::acceleration::Acceleration>,
    client: reqwest::Client,
    downloads: reqwest::Client,
    tasks: Mutex<HashMap<String, CancellationToken>>,
    engine: Mutex<Option<Engine>>,
    models_dir: PathBuf,
    runtime: PathBuf,
    chat_gate: tokio::sync::Mutex<()>,
    download_gate: tokio::sync::Mutex<()>,
}
impl Inference {
    pub fn new(app: &AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let models_dir = app.path().app_local_data_dir()?.join("models");
        std::fs::create_dir_all(&models_dir)?;
        let runtime = runtime_path(app, false)?;
        Ok(Self {
            acceleration: Mutex::new(crate::acceleration::Acceleration::new(app)?),
            client: reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(3))
                .no_proxy()
                .build()?,
            downloads: reqwest::Client::builder()
                .user_agent("DefragAI/0.1")
                .connect_timeout(Duration::from_secs(20))
                .build()?,
            tasks: Mutex::new(HashMap::new()),
            engine: Mutex::new(None),
            models_dir,
            runtime,
            chat_gate: tokio::sync::Mutex::new(()),
            download_gate: tokio::sync::Mutex::new(()),
        })
    }
    pub fn shutdown(&self) {
        for token in self.tasks.lock().unwrap().values() {
            token.cancel();
        }
        if let Some(mut engine) = self.engine.lock().unwrap().take() {
            let _ = engine.child.kill();
            let _ = engine.child.wait();
        }
    }
    fn installed(&self, m: &Model) -> bool {
        m.assets().iter().all(|asset| self.asset_installed(asset))
    }
    fn asset_installed(&self, m: &Model) -> bool {
        let path = self.models_dir.join(&m.file);
        std::fs::metadata(&path)
            .map(|v| v.len() == m.size)
            .unwrap_or(false)
            && std::fs::read_to_string(path.with_extension("gguf.verified"))
                .map(|s| s.trim() == m.sha256)
                .unwrap_or(false)
    }
    fn compatible(&self, model: &Model, device: &crate::device::Device) -> bool {
        device.supported
            && crate::device::fits_memory(device.total_ram, model.min_ram_gb)
            && (self.installed(model)
                || device.free_disk >= self.missing_bytes(model) + 128 * 1024 * 1024)
    }
    fn missing_bytes(&self, model: &Model) -> u64 {
        model
            .assets()
            .iter()
            .filter(|asset| !self.asset_installed(asset))
            .map(|asset| {
                let partial = self
                    .models_dir
                    .join(&asset.file)
                    .with_extension("gguf.part");
                asset.size.saturating_sub(
                    std::fs::metadata(partial)
                        .map(|m| m.len().min(asset.size))
                        .unwrap_or(0),
                )
            })
            .sum()
    }
    fn register(&self, id: &str) -> Result<CancellationToken, String> {
        let mut tasks = self.tasks.lock().unwrap();
        if id.is_empty() || id.len() > 128 || tasks.contains_key(id) || tasks.len() >= 2 {
            return Err("Another request is already running.".into());
        }
        let token = CancellationToken::new();
        tasks.insert(id.into(), token.clone());
        Ok(token)
    }
    async fn ensure_engine(
        &self,
        model: &Model,
        token: &CancellationToken,
    ) -> Result<(String, String), String> {
        let (settings, available) = {
            let a = self.acceleration.lock().unwrap();
            (
                a.settings.clone(),
                !a.devices.is_empty() && !(a.settings.mode == "auto" && a.auto_failed),
            )
        };
        let gpu = settings.mode != "cpu" && available;
        if settings.mode == "vulkan" && !available {
            return Err("No Vulkan GPU was detected. Update your GPU driver or choose CPU.".into());
        }
        let result = self.ensure_engine_once(model, token, gpu, &settings).await;
        if result.is_err() && gpu && settings.mode == "auto" && !token.is_cancelled() {
            if let Some(mut engine) = self.engine.lock().unwrap().take() {
                let _ = engine.child.kill();
                let _ = engine.child.wait();
            }
            self.acceleration.lock().unwrap().auto_failed = true;
            self.acceleration.lock().unwrap().note =
                "GPU startup failed; using CPU. Try fewer GPU layers in Settings → Performance."
                    .into();
            self.ensure_engine_once(model, token, false, &settings)
                .await
        } else {
            result
        }
    }
    async fn ensure_engine_once(
        &self,
        model: &Model,
        token: &CancellationToken,
        gpu: bool,
        settings: &crate::acceleration::Settings,
    ) -> Result<(String, String), String> {
        if !self.installed(model) {
            return Err("Download a model in Settings first.".into());
        }
        let host = crate::device::detect(&self.models_dir);
        if !self.compatible(model, &host) {
            return Err(
                "This model does not fit this device. Choose a compatible model in Settings."
                    .into(),
            );
        }
        if !self.runtime.exists() {
            return Err(
                "llama.cpp runtime is missing. Run pnpm ai:runtime, then restart the app.".into(),
            );
        }
        let configuration = format!("{gpu}:{}:{}", settings.threads, settings.gpu_layers);
        let runtime = if gpu {
            self.acceleration.lock().unwrap().runtime.clone()
        } else {
            self.runtime.clone()
        };
        let threads = if settings.threads == 0 {
            (host.cores / 2).clamp(1, 8)
        } else {
            settings.threads
        };
        let (url, key) = {
            let mut slot = self.engine.lock().unwrap();
            let reuse = slot
                .as_mut()
                .map(|e| {
                    e.model == model.id
                        && e.configuration == configuration
                        && e.child.try_wait().ok().flatten().is_none()
                })
                .unwrap_or(false);
            if !reuse {
                if let Some(mut old) = slot.take() {
                    let _ = old.child.kill();
                    let _ = old.child.wait();
                }
                let host = crate::device::detect(&self.models_dir);
                if (host.available_ram as f64) < model.load_ram_gb * 1_000_000_000.0 {
                    return Err("Not enough free memory to load this model. Close other apps or choose a smaller model.".into());
                }
                let listener =
                    std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
                let port = listener.local_addr().map_err(|e| e.to_string())?.port();
                drop(listener);
                let key = uuid::Uuid::new_v4().to_string();
                let log = std::fs::File::create(
                    self.models_dir.parent().unwrap().join("llama-server.log"),
                )
                .map_err(|e| e.to_string())?;
                let mut command = Command::new(&runtime);
                command
                    .current_dir(runtime.parent().unwrap())
                    .args(["--model"])
                    .arg(self.models_dir.join(&model.file))
                    .args([
                        "--host",
                        "127.0.0.1",
                        "--port",
                        &port.to_string(),
                        "--api-key",
                        &key,
                        "--ctx-size",
                        &model.context_size.to_string(),
                        "--parallel",
                        "1",
                        "--n-gpu-layers",
                        &if gpu {
                            settings.gpu_layers.to_string()
                        } else {
                            "0".into()
                        },
                        "--threads",
                        &threads.to_string(),
                        "--jinja",
                        "--no-webui",
                        "--offline",
                        "--reasoning",
                        "off",
                    ])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::from(log));
                if let Some(projection) = &model.projection {
                    command
                        .arg("--mmproj")
                        .arg(self.models_dir.join(&projection.file));
                    command.args(["--no-mmproj-offload"]);
                }
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    command.creation_flags(0x08000000);
                }
                let child = command
                    .spawn()
                    .map_err(|e| format!("Could not start llama.cpp: {e}. Run pnpm ai:runtime."))?;
                self.acceleration.lock().unwrap().effective = if gpu {
                    format!(
                        "Vulkan · {} GPU layers · {threads} CPU threads",
                        settings.gpu_layers
                    )
                } else {
                    format!("CPU · {threads} threads")
                };
                *slot = Some(Engine {
                    configuration,
                    child,
                    url: format!("http://127.0.0.1:{port}"),
                    key,
                    model: model.id.clone(),
                });
            }
            let engine = slot.as_ref().unwrap();
            (engine.url.clone(), engine.key.clone())
        };
        for _ in 0..120 {
            if token.is_cancelled() {
                return Err("Response stopped.".into());
            }
            if self
                .client
                .get(format!("{url}/health"))
                .bearer_auth(&key)
                .timeout(Duration::from_secs(2))
                .send()
                .await
                .map(|r| r.status().is_success())
                .unwrap_or(false)
            {
                return Ok((url, key));
            }
            {
                let mut slot = self.engine.lock().unwrap();
                if let Some(engine) = slot.as_mut() {
                    if let Some(status) = engine.child.try_wait().map_err(|e| e.to_string())? {
                        return Err(format!("llama.cpp exited ({status}). Check llama-server.log in the app data folder."));
                    }
                }
            }
            tokio::select! { _ = token.cancelled() => return Err("Response stopped.".into()), _ = tokio::time::sleep(Duration::from_secs(1)) => {} }
        }
        Err("Model loading timed out. Try the smaller 0.6B model.".into())
    }
}

#[tauri::command]
pub fn engine_status(state: State<Inference>) -> Value {
    let device = crate::device::detect(&state.models_dir);
    let compatible: Vec<_> = catalog()
        .into_iter()
        .filter(|m| state.compatible(m, &device))
        .collect();
    let acceleration = state.acceleration.lock().unwrap();
    json!({ "acceleration": {"settings":acceleration.settings,"devices":acceleration.devices,"effective":acceleration.effective,"note":acceleration.note,"vulkanAvailable":acceleration.runtime.exists()}, "ready": state.runtime.exists(), "device": device, "compatible": compatible.iter().map(|m| &m.id).collect::<Vec<_>>(), "models": compatible.iter().filter(|m| state.installed(m)).map(|m| json!({"name":m.id,"size":m.size})).collect::<Vec<_>>(), "modelDir": state.models_dir })
}
#[tauri::command]
pub fn set_acceleration(
    state: State<Inference>,
    settings: crate::acceleration::Settings,
) -> Result<(), String> {
    if !["auto", "cpu", "vulkan"].contains(&settings.mode.as_str())
        || settings.threads
            > std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(1)
        || settings.gpu_layers > 128
        || settings.gpu_layers == 0
    {
        return Err("Invalid acceleration settings.".into());
    }
    let _gate = state
        .chat_gate
        .try_lock()
        .map_err(|_| "Stop the current response before changing performance settings.")?;
    let mut a = state.acceleration.lock().unwrap();
    if settings.mode == "vulkan" && a.devices.is_empty() {
        return Err("No Vulkan GPU detected. Install a compatible GPU driver first.".into());
    }
    std::fs::write(
        &a.path,
        serde_json::to_vec(&settings).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    a.settings = settings;
    a.note.clear();
    a.auto_failed = false;
    a.effective = "Applies on next response".into();
    drop(a);
    if let Some(mut engine) = state.engine.lock().unwrap().take() {
        let _ = engine.child.kill();
        let _ = engine.child.wait();
    }
    Ok(())
}
#[tauri::command]
pub fn start_engine(state: State<Inference>) -> Result<(), String> {
    if state.runtime.exists() {
        Ok(())
    } else {
        Err(
            "Run pnpm ai:runtime from the project folder to install llama.cpp, then restart."
                .into(),
        )
    }
}
#[tauri::command]
pub fn cancel_request(state: State<Inference>, request_id: String) {
    if let Some(token) = state.tasks.lock().unwrap().get(&request_id) {
        token.cancel();
    }
}

// SSE events may be split at any byte, including inside UTF-8 characters.
#[derive(Default)]
struct SseLines {
    buffer: Vec<u8>,
}
impl SseLines {
    fn push(&mut self, bytes: &[u8]) -> Result<Vec<String>, String> {
        self.buffer.extend_from_slice(bytes);
        if self.buffer.len() > 4 * 1024 * 1024 {
            return Err("Oversized inference frame.".into());
        }
        let mut lines = vec![];
        while let Some(end) = self.buffer.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = self.buffer.drain(..=end).collect();
            let line = std::str::from_utf8(&line)
                .map_err(|e| e.to_string())?
                .trim();
            if let Some(data) = line.strip_prefix("data:") {
                lines.push(data.trim().into());
            }
        }
        Ok(lines)
    }
}
#[derive(Deserialize, Serialize)]
pub struct Message {
    role: String,
    content: Value,
}

fn validate_messages(messages: &[Message], model: &Model) -> Result<(), String> {
    let mut estimate = 0;
    let mut images = 0;
    for message in messages {
        estimate += 8;
        if let Some(text) = message.content.as_str() {
            estimate += text.len().div_ceil(3);
        } else if let Some(parts) = message.content.as_array() {
            for part in parts {
                match part["type"].as_str() {
                    Some("text") => {
                        let text = part["text"].as_str().ok_or("Invalid attachment text.")?;
                        estimate += text.len().div_ceil(3);
                    }
                    Some("image_url")
                        if model.images && model.projection.is_some() && message.role == "user" =>
                    {
                        let url = part["image_url"]["url"].as_str().ok_or("Invalid image.")?;
                        if !url.starts_with("data:image/jpeg;base64,") || url.len() > 2_000_000 {
                            return Err(
                                "Use a local JPEG image within the attachment size limit.".into()
                            );
                        }
                        images += 1;
                        estimate += 1024;
                    }
                    _ => return Err("This model does not support the supplied attachment.".into()),
                }
            }
        } else {
            return Err("Invalid message content.".into());
        }
    }
    if images > 3 || estimate + 1024 > model.context_size {
        return Err("This conversation exceeds the model's context budget. Use a shorter document or start a new chat.".into());
    }
    if model.images && images == 0 {
        return Err("Attach an image to use this vision model, or choose a text model.".into());
    }
    Ok(())
}

#[derive(Serialize)]
pub struct ChatResult {
    tokens_per_second: Option<f64>,
    content: String,
    stopped: bool,
    truncated: bool,
}

#[tauri::command]
pub async fn chat(
    state: State<'_, Inference>,
    usage: State<'_, crate::usage::Usage>,
    request_id: String,
    model: String,
    mut messages: Vec<Message>,
    on_event: Channel<Value>,
    mode: Option<String>,
    response_schema: Option<Value>,
    conversation_id: Option<String>,
    user_message_id: Option<String>,
    assistant_message_id: Option<String>,
) -> Result<ChatResult, String> {
    let memory = mode.as_deref() == Some("memory");
    let title = mode.as_deref() == Some("title");
    let agent = mode.as_deref() == Some("agent");
    let execution_summary = mode.as_deref() == Some("execution_summary");
    if response_schema.as_ref().is_some_and(|schema| {
        (!agent && !execution_summary) || !schema.is_object() || schema.to_string().len() > 20000
    }) {
        return Err("Invalid tool response schema.".into());
    }
    let compact = match mode.as_deref() {
        None | Some("reply") | Some("execution_summary") => false,
        Some("compact") | Some("memory") | Some("title") | Some("agent") => true,
        _ => return Err("Unknown conversation mode.".into()),
    };
    let _guard = state
        .chat_gate
        .try_lock()
        .map_err(|_| "A response is already running.".to_string())?;
    if messages.is_empty()
        || messages.len() > 400
        || messages
            .iter()
            .map(|m| m.content.to_string().len())
            .sum::<usize>()
            > 5_000_000
        || messages
            .iter()
            .any(|m| !["system", "user", "assistant"].contains(&m.role.as_str()))
    {
        return Err("Conversation is too large. Start a new chat.".into());
    }
    let clock = crate::agent::clock_prompt();
    if let Some(system) = messages
        .first_mut()
        .filter(|m| m.role == "system" && m.content.is_string())
    {
        system.content = json!(format!(
            "{}{}",
            system.content.as_str().unwrap_or_default(),
            clock
        ));
    } else {
        messages.insert(
            0,
            Message {
                role: "system".into(),
                content: json!(clock),
            },
        );
    }
    let model = model_entry(&model)?;
    validate_messages(&messages, &model)?;
    let cancel = state.register(&request_id)?;
    let started = std::time::Instant::now();
    if !compact {
        if let Some(chat) = &conversation_id {
            let _ = usage.track(chat, user_message_id.as_deref(), None);
        }
    }
    let mut answer = String::new();
    let mut tokens_per_second = None;
    let mut prompt_tokens = None;
    let mut generated_tokens = None;
    let mut truncated = false;
    let estimated_input: usize = messages
        .iter()
        .map(|m| {
            if let Some(text) = m.content.as_str() {
                text.len().div_ceil(3) + 8
            } else {
                m.content
                    .as_array()
                    .map(|parts| {
                        parts
                            .iter()
                            .map(|p| {
                                if p["type"] == "image_url" {
                                    1024
                                } else {
                                    p["text"].as_str().unwrap_or_default().len().div_ceil(3)
                                }
                            })
                            .sum::<usize>()
                            + 8
                    })
                    .unwrap_or(8)
            }
        })
        .sum();
    let output_tokens = if title {
        80
    } else if agent || execution_summary {
        1536
    } else if compact {
        256
    } else {
        model
            .context_size
            .saturating_sub(estimated_input + 128)
            .clamp(256, 8192)
    };
    let result: Result<(), String> = async {
        on_event.send(json!({"status":"Loading local model…"})).map_err(|e| e.to_string())?;
        let (url, key) = state.ensure_engine(&model, &cancel).await?;
        on_event.send(json!({"status":"Thinking locally…"})).map_err(|e| e.to_string())?;
        let response = tokio::select! {
            _ = cancel.cancelled() => return Ok(()),
            r = state.client.post(format!("{url}/v1/chat/completions")).bearer_auth(key).json(&{
                let mut payload = json!({
                "model": model.id, "messages": messages, "stream": true, "max_tokens": output_tokens,
                "temperature": if agent {0.0} else if compact || execution_summary { 0.2 } else { 0.7 }, "chat_template_kwargs": { "enable_thinking": false },
                "stream_options": {"include_usage": true}
                });
                if memory || title || agent || execution_summary {
                    payload["response_format"] = json!({"type":"json_object"});
                    if let Some(schema) = &response_schema {
                        payload["response_format"]["schema"] = schema.clone();
                    }
                }
                payload
            }).send() => r.map_err(|e| e.to_string())?,
        };
        if !response.status().is_success() { return Err(format!("Inference error: {}", response.text().await.unwrap_or_default())); }
        let mut stream = response.bytes_stream();
        let mut parser = SseLines::default();
        let mut done = false;
        loop {
            let chunk = tokio::select! {
                _ = cancel.cancelled() => return Ok(()),
                r = tokio::time::timeout(Duration::from_secs(180), stream.next()) => r.map_err(|_| "Inference timed out. Try a smaller model.".to_string())?,
            };
            let Some(chunk) = chunk else { break };
            for line in parser.push(&chunk.map_err(|e| e.to_string())?)? {
                if line == "[DONE]" { done = true; break; }
                let value: Value = serde_json::from_str(&line).map_err(|e| e.to_string())?;
                if let Some(count)=value["usage"]["completion_tokens"].as_u64().or_else(||value["timings"]["predicted_n"].as_u64()){generated_tokens=Some(count);}
                if let Some(count)=value["usage"]["prompt_tokens"].as_u64().or_else(||value["timings"]["prompt_n"].as_u64()){prompt_tokens=Some(count);}
                if let Some(rate) = value["timings"]["predicted_per_second"].as_f64() { tokens_per_second = Some(rate); }
                if let Some(error) = value.get("error") { return Err(error.to_string()); }
                let content = value["choices"][0]["delta"]["content"].as_str().unwrap_or_default();
                if !content.is_empty() {
                    answer.push_str(content);
                    on_event.send(json!({"message":{"content":content}})).map_err(|e| e.to_string())?;
                }
                if value["choices"][0]["finish_reason"].as_str() == Some("length") {
                    truncated = true;
                }
            }
            if done { break; }
        }
        if !done { return Err("The inference engine disconnected before finishing.".into()); }
        on_event.send(json!({"done":true})).map_err(|e| e.to_string())?;
        Ok(())
    }.await;
    state.tasks.lock().unwrap().remove(&request_id);
    let stopped = cancel.is_cancelled();
    let _ = usage.record(crate::usage::Record {
        id: &request_id,
        kind: if title {
            "title"
        } else if agent {
            "agent"
        } else if memory {
            "memory"
        } else if compact {
            "compact"
        } else {
            "reply"
        },
        prompt: prompt_tokens,
        generated: generated_tokens,
        seconds: started.elapsed().as_secs_f64(),
        completed: result.is_ok() && !stopped,
    });
    if !compact && !answer.is_empty() {
        if let Some(chat) = &conversation_id {
            let _ = usage.track(chat, None, assistant_message_id.as_deref());
        }
    }
    if !stopped {
        result?;
    }
    Ok(ChatResult {
        tokens_per_second,
        content: answer,
        stopped,
        truncated,
    })
}

fn verify_file(path: &std::path::Path, expected: &str) -> Result<(), String> {
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 1024 * 1024];
    loop {
        let n = file.read(&mut buffer).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hash.update(&buffer[..n]);
    }
    if format!("{:x}", hash.finalize()) != expected {
        return Err("Model checksum mismatch. Download it again.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_model(state: State<'_, Inference>, model: String) -> Result<(), String> {
    let _chat = state
        .chat_gate
        .try_lock()
        .map_err(|_| "Stop the current reply before deleting a model.")?;
    let _download = state
        .download_gate
        .try_lock()
        .map_err(|_| "Wait for the model download to finish.")?;
    let model = model_entry(&model)?;
    {
        let mut slot = state.engine.lock().unwrap();
        if slot.as_ref().is_some_and(|e| e.model == model.id) {
            if let Some(mut engine) = slot.take() {
                let _ = engine.child.kill();
                let _ = engine.child.wait();
            }
        }
    }
    let other_models: Vec<_> = catalog()
        .into_iter()
        .filter(|m| m.id != model.id && state.installed(m))
        .collect();
    remove_model_files(&state.models_dir, &model, &other_models)
}
fn remove_model_files(
    root: &std::path::Path,
    model: &Model,
    other_models: &[Model],
) -> Result<(), String> {
    for asset in model.assets() {
        if other_models
            .iter()
            .any(|m| m.assets().iter().any(|a| a.file == asset.file))
        {
            continue;
        }
        let target = root.join(&asset.file);
        for file in [
            target.clone(),
            target.with_extension("gguf.verified"),
            target.with_extension("gguf.part"),
        ] {
            if file.exists() {
                std::fs::remove_file(file)
                    .map_err(|e| format!("Could not remove model file: {e}"))?;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn pull_model(
    state: State<'_, Inference>,
    request_id: String,
    model: String,
    on_event: Channel<Value>,
) -> Result<(), String> {
    let _guard = state
        .download_gate
        .try_lock()
        .map_err(|_| "A model download is already running.".to_string())?;
    let model = model_entry(&model)?;
    let cancel = state.register(&request_id)?;
    let host = crate::device::detect(&state.models_dir);
    if !state.compatible(&model, &host) {
        state.tasks.lock().unwrap().remove(&request_id);
        return Err("This model does not fit the device's memory or free storage.".into());
    }
    let result = async {
        for model in model.assets() {
        if cancel.is_cancelled() { return Ok(()); }
        let target = state.models_dir.join(&model.file);
        if state.asset_installed(&model) { continue; }
        let partial = target.with_extension("gguf.part");
        let mut offset = tokio::fs::metadata(&partial).await.map(|m| m.len()).unwrap_or(0);
        if offset > model.size { tokio::fs::remove_file(&partial).await.map_err(|e| e.to_string())?; offset = 0; }
        if offset < model.size {
            let url = format!("https://huggingface.co/{}/resolve/{}/{}", model.repo, model.revision, model.file);
            let mut request = state.downloads.get(url);
            if offset > 0 { request = request.header(reqwest::header::RANGE, format!("bytes={offset}-")); }
            let response = tokio::select! { _ = cancel.cancelled() => return Ok(()), r = request.send() => r.map_err(|e| e.to_string())? };
            if !response.status().is_success() { return Err(format!("Model download failed: {}", response.status())); }
            if offset > 0 && response.status() != reqwest::StatusCode::PARTIAL_CONTENT { offset = 0; }
            if offset > 0 {
                let expected = format!("bytes {offset}-");
                if !response.headers().get(reqwest::header::CONTENT_RANGE).and_then(|v| v.to_str().ok()).unwrap_or_default().starts_with(&expected) {
                    return Err("Invalid resume response from model host. Retry the download.".into());
                }
            }
            let mut file = tokio::fs::OpenOptions::new().create(true).write(true).append(offset > 0).truncate(offset == 0).open(&partial).await.map_err(|e| e.to_string())?;
            let mut stream = response.bytes_stream();
            let mut last = std::time::Instant::now();
            loop {
                let chunk = tokio::select! { _ = cancel.cancelled() => return Ok(()), r = tokio::time::timeout(Duration::from_secs(90), stream.next()) => r.map_err(|_| "Model download timed out. Retry to resume.".to_string())? };
                let Some(chunk) = chunk else { break };
                let chunk = chunk.map_err(|e| e.to_string())?;
                offset += chunk.len() as u64;
                if offset > model.size { return Err("Model download exceeded expected size.".into()); }
                file.write_all(&chunk).await.map_err(|e| e.to_string())?;
                if last.elapsed() > Duration::from_millis(100) {
                    on_event.send(json!({"status":"Downloading model files", "total":model.size,"completed":offset})).map_err(|e| e.to_string())?;
                    last = std::time::Instant::now();
                }
            }
            file.flush().await.map_err(|e| e.to_string())?;
        }
        if offset != model.size { return Err("Download incomplete. Retry to resume.".into()); }
        on_event.send(json!({"status":"Verifying SHA-256…","total":model.size,"completed":model.size})).map_err(|e| e.to_string())?;
        let check_path = partial.clone(); let expected = model.sha256.clone();
        if let Err(error) = tauri::async_runtime::spawn_blocking(move || verify_file(&check_path, &expected)).await.map_err(|e| e.to_string())? {
            let _ = tokio::fs::remove_file(&partial).await; return Err(error);
        }
        if cancel.is_cancelled() { return Ok(()); }
        // A previously corrupt final file is replaced only after verification.
        if target.exists() { tokio::fs::remove_file(&target).await.map_err(|e| e.to_string())?; }
        tokio::fs::rename(&partial, &target).await.map_err(|e| e.to_string())?;
        tokio::fs::write(target.with_extension("gguf.verified"), &model.sha256).await.map_err(|e| e.to_string())?;
        }
        on_event.send(json!({"status":"success"})).map_err(|e| e.to_string())?;
        Ok(())
    }.await;
    state.tasks.lock().unwrap().remove(&request_id);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tool_schema_keeps_discriminator_before_arguments_through_ipc_and_payload() {
        // llama.cpp's grammar follows property order. Sorting code before tool
        // prevents a model starting with tool from selecting a code action.
        let received: Value = serde_json::from_str(
            r#"{"type":"object","properties":{"tool":{"const":"python"},"code":{"type":"string"}},"required":["tool","code"]}"#,
        )
        .unwrap();
        let payload = json!({"response_format":{"type":"json_object","schema":received}});
        let transmitted: Value = serde_json::from_str(&payload.to_string()).unwrap();
        let properties = transmitted["response_format"]["schema"]["properties"]
            .as_object()
            .unwrap();
        assert_eq!(
            properties.keys().map(String::as_str).collect::<Vec<_>>(),
            vec!["tool", "code"]
        );
    }
    #[test]
    fn deleting_model_removes_only_its_assets_and_keeps_shared_files() {
        let root =
            std::env::temp_dir().join(format!("defrag-model-delete-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let model = model_entry("qwen3:0.6b").unwrap();
        let target = root.join(&model.file);
        let files = [
            target.clone(),
            target.with_extension("gguf.verified"),
            target.with_extension("gguf.part"),
        ];
        for file in &files {
            std::fs::write(file, b"owned fixture").unwrap();
        }
        std::fs::write(root.join("keep.txt"), b"unrelated").unwrap();
        remove_model_files(&root, &model, &[model.clone()]).unwrap();
        assert!(target.exists());
        remove_model_files(&root, &model, &[]).unwrap();
        assert!(files.iter().all(|p| !p.exists()));
        assert!(root.join("keep.txt").exists());
        std::fs::remove_file(root.join("keep.txt")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
    #[test]
    fn fragmented_unicode_sse() {
        let mut parser = SseLines::default();
        let mut output = vec![];
        let input = "data: {\"content\":\"世界 🌿\"}\r\n\r\ndata: [DONE]\n\n";
        for byte in input.as_bytes() {
            output.extend(parser.push(&[*byte]).unwrap());
        }
        assert_eq!(
            serde_json::from_str::<Value>(&output[0]).unwrap()["content"],
            "世界 🌿"
        );
        assert_eq!(output[1], "[DONE]");
    }
    #[test]
    fn catalog_is_pinned_and_paths_are_local() {
        for model in catalog() {
            assert_eq!(model.sha256.len(), 64);
            assert_eq!(model.revision.len(), 40);
            assert!(!model.file.contains('/') && !model.file.contains('\\'));
            assert!(model.size > 100_000_000);
            assert_eq!(model.images, model.projection.is_some());
            assert!(model.context_size >= 2048);
            for asset in model.assets() {
                assert_eq!(asset.sha256.len(), 64);
                assert!(!asset.file.contains('/') && !asset.file.contains('\\'));
            }
        }
        assert!(model_entry("../../secret").is_err());
    }
    #[test]
    fn attachment_capability_and_url_validation() {
        let text = model_entry("qwen3:0.6b").unwrap();
        let vision = model_entry("smolvlm:256m").unwrap();
        let image = |url: &str| {
            vec![Message {
                role: "user".into(),
                content: json!([{"type":"image_url","image_url":{"url":url}}]),
            }]
        };
        assert!(validate_messages(&image("data:image/jpeg;base64,YQ=="), &text).is_err());
        assert!(validate_messages(&image("https://example.com/private.jpg"), &vision).is_err());
        assert!(validate_messages(&image("data:image/jpeg;base64,YQ=="), &vision).is_ok());
        assert_eq!(vision.assets().len(), 2);
    }
    #[test]
    fn checksum_verification() {
        let path = std::env::temp_dir().join(format!("defrag-test-{}", uuid::Uuid::new_v4()));
        std::fs::write(&path, b"abc").unwrap();
        assert!(verify_file(
            &path,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        )
        .is_ok());
        assert!(verify_file(&path, "wrong").is_err());
        std::fs::remove_file(path).unwrap();
    }
}
