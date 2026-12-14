use base64::Engine as _;
use futures_util::StreamExt;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};

const REPO: &str = "ggml-org/bge-small-en-v1.5-Q8_0-GGUF";
const REVISION: &str = "f2068edd9b54f2a369549ccc71f70ed273a2a801";
const FILE: &str = "bge-small-en-v1.5-q8_0.gguf";
const SIZE: u64 = 36685152;
const HASH: &str = "f046db1dc724cf4f6f0a0c5917e922823b73eb1d27b8f9a9c2797f7866974804";
const MAX_SOURCE: usize = 20 * 1024 * 1024;
struct EmbeddingServer {
    child: Child,
    url: String,
    key: String,
}
pub struct Rag {
    root: PathBuf,
    runtime: PathBuf,
    client: reqwest::Client,
    server: Mutex<Option<EmbeddingServer>>,
    gate: tokio::sync::Mutex<()>,
    activity: Mutex<String>,
}
#[derive(Clone, Deserialize, Serialize)]
pub struct Page {
    pub page: usize,
    pub text: String,
}
impl Rag {
    pub fn new(app: &AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let root = app.path().app_local_data_dir()?.join("library");
        std::fs::create_dir_all(root.join("originals"))?;
        let runtime = crate::ai::runtime_path(app, false)?;
        let state = Self {
            root,
            runtime,
            client: reqwest::Client::builder()
                .no_proxy()
                .connect_timeout(Duration::from_secs(20))
                .build()?,
            server: Mutex::new(None),
            gate: tokio::sync::Mutex::new(()),
            activity: Mutex::new(String::new()),
        };
        let db = state.db()?;
        db.execute_batch("CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,name TEXT NOT NULL,size INTEGER NOT NULL,added INTEGER NOT NULL,pages TEXT NOT NULL,status TEXT NOT NULL,error TEXT NOT NULL DEFAULT ''); CREATE TABLE IF NOT EXISTS chunks(id INTEGER PRIMARY KEY,document_id TEXT NOT NULL,page INTEGER NOT NULL,text TEXT NOT NULL,vector BLOB NOT NULL,FOREIGN KEY(document_id) REFERENCES documents(id) ON DELETE CASCADE); CREATE INDEX IF NOT EXISTS chunks_document ON chunks(document_id);")?;
        db.execute("UPDATE documents SET status='pending', error='Indexing was interrupted. Rebuild this document.' WHERE status='indexing'", [])?;
        crate::keyword_search::initialize(&db)?;
        Ok(state)
    }
    fn db(&self) -> Result<Connection, String> {
        let db = Connection::open(self.root.join("library.sqlite")).map_err(|e| e.to_string())?;
        db.busy_timeout(Duration::from_secs(3))
            .map_err(|e| e.to_string())?;
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")
            .map_err(|e| e.to_string())?;
        Ok(db)
    }
    pub fn shutdown(&self) {
        if let Some(mut server) = self.server.lock().unwrap().take() {
            let _ = server.child.kill();
            let _ = server.child.wait();
        }
    }
    fn ready(&self) -> bool {
        std::fs::metadata(self.root.join(FILE))
            .map(|m| m.len() == SIZE)
            .unwrap_or(false)
            && std::fs::read_to_string(self.root.join("embedding.verified"))
                .map(|s| s == HASH)
                .unwrap_or(false)
    }
    fn progress(&self, app: &AppHandle, status: &str, completed: usize, total: usize) {
        *self.activity.lock().unwrap() = status.into();
        let _ = app.emit(
            "rag-progress",
            json!({"status":status,"completed":completed,"total":total}),
        );
    }
    async fn setup(&self, app: &AppHandle) -> Result<(), String> {
        if self.ready() {
            return Ok(());
        }
        self.progress(
            app,
            "Downloading local embedding model (37 MB)…",
            0,
            SIZE as usize,
        );
        let url = format!("https://huggingface.co/{REPO}/resolve/{REVISION}/{FILE}");
        let response = reqwest::Client::builder()
            .timeout(Duration::from_secs(300))
            .build()
            .map_err(|e| e.to_string())?
            .get(url)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        let path = self.root.join("embedding.part");
        let mut output = tokio::fs::File::create(&path)
            .await
            .map_err(|e| e.to_string())?;
        let mut stream = response.bytes_stream();
        let mut hash = Sha256::new();
        let mut length = 0;
        let mut last_progress = std::time::Instant::now();
        use tokio::io::AsyncWriteExt;
        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| e.to_string())?;
            length += bytes.len();
            if length > SIZE as usize {
                return Err("Embedding download exceeded its expected size.".into());
            }
            hash.update(&bytes);
            output.write_all(&bytes).await.map_err(|e| e.to_string())?;
            if last_progress.elapsed() > Duration::from_millis(150) {
                self.progress(
                    app,
                    "Downloading local embedding model…",
                    length,
                    SIZE as usize,
                );
                last_progress = std::time::Instant::now();
            }
        }
        output.flush().await.map_err(|e| e.to_string())?;
        drop(output);
        if length != SIZE as usize || format!("{:x}", hash.finalize()) != HASH {
            return Err("Embedding model verification failed. Retry setup.".into());
        }
        tokio::fs::rename(path, self.root.join(FILE))
            .await
            .map_err(|e| e.to_string())?;
        std::fs::write(self.root.join("embedding.verified"), HASH).map_err(|e| e.to_string())?;
        self.progress(
            app,
            "Embedding model verified. Ready for offline search.",
            1,
            1,
        );
        Ok(())
    }
    async fn endpoint(&self) -> Result<(String, String), String> {
        if !self.ready() {
            return Err("Set up the RAG Engine in Settings first.".into());
        }
        let (url, key) = {
            let mut slot = self.server.lock().unwrap();
            if slot
                .as_mut()
                .map(|s| s.child.try_wait().ok().flatten().is_some())
                .unwrap_or(true)
            {
                if let Some(mut old) = slot.take() {
                    let _ = old.child.kill();
                    let _ = old.child.wait();
                }
                let listener =
                    std::net::TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
                let port = listener.local_addr().map_err(|e| e.to_string())?.port();
                drop(listener);
                let key = uuid::Uuid::new_v4().to_string();
                let log = std::fs::File::create(self.root.join("embeddings.log"))
                    .map_err(|e| e.to_string())?;
                let mut command = Command::new(&self.runtime);
                command
                    .current_dir(self.runtime.parent().unwrap())
                    .arg("--model")
                    .arg(self.root.join(FILE))
                    .args([
                        "--embedding",
                        "--pooling",
                        "cls",
                        "--ctx-size",
                        "512",
                        "--batch-size",
                        "512",
                        "--ubatch-size",
                        "512",
                        "--parallel",
                        "1",
                        "--threads",
                        "2",
                        "--n-gpu-layers",
                        "0",
                        "--host",
                        "127.0.0.1",
                        "--port",
                        &port.to_string(),
                        "--api-key",
                        &key,
                        "--offline",
                        "--no-webui",
                    ])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::from(log));
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    command.creation_flags(0x08000000);
                }
                let child = command
                    .spawn()
                    .map_err(|e| format!("Cannot start embedding runtime: {e}"))?;
                *slot = Some(EmbeddingServer {
                    child,
                    url: format!("http://127.0.0.1:{port}"),
                    key,
                });
            }
            let server = slot.as_ref().unwrap();
            (server.url.clone(), server.key.clone())
        };
        for _ in 0..30 {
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
            if self
                .server
                .lock()
                .unwrap()
                .as_mut()
                .and_then(|s| s.child.try_wait().ok().flatten())
                .is_some()
            {
                return Err("Embedding runtime exited. Check RAG Engine logs and rebuild.".into());
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
        Err("Embedding model loading timed out.".into())
    }
    async fn embed(&self, text: &str, query: bool) -> Result<Vec<f32>, String> {
        let (url, key) = self.endpoint().await?;
        let text = if query {
            format!("Represent this sentence for searching relevant passages: {text}")
        } else {
            text.into()
        };
        let response: Value = self
            .client
            .post(format!("{url}/v1/embeddings"))
            .bearer_auth(key)
            .json(&json!({"input":text,"model":"bge-small-en-v1.5","encoding_format":"float"}))
            .timeout(Duration::from_secs(60))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())?;
        let mut vector: Vec<f32> = serde_json::from_value(response["data"][0]["embedding"].clone())
            .map_err(|_| "Invalid embedding response.")?;
        if vector.len() != 384 || vector.iter().any(|v| !v.is_finite()) {
            return Err("Unexpected embedding dimensions.".into());
        }
        let norm = vector.iter().map(|v| v * v).sum::<f32>().sqrt();
        if norm <= 0.0 {
            return Err("Empty embedding vector.".into());
        }
        for v in &mut vector {
            *v /= norm;
        }
        Ok(vector)
    }
    async fn index(&self, app: &AppHandle, id: &str) -> Result<(), String> {
        let pages: Vec<Page> = {
            let db = self.db()?;
            let raw: String = db
                .query_row("SELECT pages FROM documents WHERE id=?", [id], |r| r.get(0))
                .map_err(|e| e.to_string())?;
            serde_json::from_str(&raw).map_err(|e| e.to_string())?
        };
        self.db()?
            .execute(
                "UPDATE documents SET status='indexing',error='' WHERE id=?",
                [id],
            )
            .map_err(|e| e.to_string())?;
        let result: Result<(), String> = async {
            self.setup(app).await?;
            let chunks: Vec<_> = pages
                .iter()
                .flat_map(|p| {
                    chunk_text(&p.text)
                        .into_iter()
                        .map(move |text| (p.page, text))
                })
                .collect();
            if chunks.len() > 2000 {
                return Err(
                    "This document is too large to index. Split it into smaller files.".into(),
                );
            }
            let mut indexed = Vec::new();
            for (i, (page, text)) in chunks.iter().enumerate() {
                self.progress(
                    app,
                    &format!("Indexing document · passage {} of {}", i + 1, chunks.len()),
                    i,
                    chunks.len(),
                );
                let vector = self.embed(text, false).await?;
                indexed.push((*page, text, vector));
            }
            let mut db = self.db()?;
            let tx = db.transaction().map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM chunks WHERE document_id=?", [id])
                .map_err(|e| e.to_string())?;
            for (page, text, vector) in indexed {
                let bytes: Vec<u8> = vector.iter().flat_map(|v| v.to_le_bytes()).collect();
                tx.execute(
                    "INSERT INTO chunks(document_id,page,text,vector) VALUES(?,?,?,?)",
                    params![id, page as i64, text, bytes],
                )
                .map_err(|e| e.to_string())?;
            }
            tx.execute(
                "UPDATE documents SET status='ready',error='' WHERE id=?",
                [id],
            )
            .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
            Ok(())
        }
        .await;
        if let Err(error) = &result {
            self.db()?
                .execute(
                    "UPDATE documents SET status='error',error=? WHERE id=?",
                    params![error, id],
                )
                .map_err(|e| e.to_string())?;
        }
        self.progress(
            app,
            if result.is_ok() {
                "Document indexed. Available for offline Library search."
            } else {
                "Indexing failed. Your copied document is retained; retry in Library."
            },
            1,
            1,
        );
        result
    }
}
// Character-bounded overlapping passages also handle CJK and unusually long tokens.
pub fn chunk_text(text: &str) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut result = vec![];
    let mut start = 0;
    while start < chars.len() {
        let mut end = (start + 400).min(chars.len());
        if end < chars.len() {
            if let Some(offset) = chars[start + 280..end]
                .iter()
                .rposition(|c| c.is_whitespace())
            {
                end = start + 280 + offset + 1;
            }
        }
        let chunk: String = chars[start..end].iter().collect();
        if !chunk.trim().is_empty() {
            result.push(chunk.trim().into());
        }
        if end == chars.len() {
            break;
        }
        start = end.saturating_sub(60).max(start + 1);
    }
    result
}
#[tauri::command]
pub fn rag_status(state: State<Rag>) -> Result<Value, String> {
    let db = state.db()?;
    let mut query=db.prepare("SELECT id,name,size,added,status,error,(SELECT COUNT(*) FROM chunks WHERE document_id=documents.id) FROM documents ORDER BY added DESC").map_err(|e|e.to_string())?;
    let docs=query.query_map([],|r|Ok(json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?,"size":r.get::<_,i64>(2)?,"added":r.get::<_,i64>(3)?,"status":r.get::<_,String>(4)?,"error":r.get::<_,String>(5)?,"chunks":r.get::<_,i64>(6)?}))).map_err(|e|e.to_string())?.collect::<Result<Vec<_>,_>>().map_err(|e|e.to_string())?;
    let chunks: i64 = db
        .query_row("SELECT COUNT(*) FROM chunks", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    Ok(
        json!({"ready":state.ready(),"documents":docs,"chunks":chunks,"dimensions":384,"model":"BGE small English v1.5 · Q8","size":SIZE,"storage":state.root,"activity":*state.activity.lock().unwrap(),"busy":state.gate.try_lock().is_err(),"running":state.server.lock().unwrap().is_some()}),
    )
}
#[tauri::command]
pub async fn rag_setup(app: AppHandle, state: State<'_, Rag>) -> Result<(), String> {
    let _guard = state.gate.try_lock().map_err(|_| "Library is busy.")?;
    state.setup(&app).await
}
#[tauri::command]
pub async fn rag_import(
    app: AppHandle,
    state: State<'_, Rag>,
    name: String,
    data: String,
    pages: Vec<Page>,
) -> Result<String, String> {
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "Library is busy. Wait for indexing to finish.")?;
    let extension = name.rsplit('.').next().unwrap_or("").to_lowercase();
    if name.is_empty()
        || name.len() > 260
        || name.contains(['/', '\\', '\0'])
        || !["pdf", "docx", "xlsx", "pptx", "txt", "md", "csv", "json"]
            .contains(&extension.as_str())
        || data.len() > MAX_SOURCE * 4 / 3 + 8
        || pages.is_empty()
        || pages.len() > 2000
        || pages.iter().map(|p| p.text.len()).sum::<usize>() > 2_000_000
    {
        return Err("Use a supported document up to 20 MB and 2 million text bytes.".into());
    }
    if !pages.iter().any(|p| !p.text.trim().is_empty()) {
        return Err("No readable text found. Scanned PDFs need OCR before importing.".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|_| "Invalid document data.")?;
    if bytes.len() > MAX_SOURCE {
        return Err("Document exceeds 20 MB.".into());
    }
    let id = uuid::Uuid::new_v4().to_string();
    let path = state
        .root
        .join("originals")
        .join(format!("{id}.{extension}"));
    tokio::fs::write(&path, &bytes)
        .await
        .map_err(|e| e.to_string())?;
    let added = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    if let Err(error) = state.db()?.execute(
        "INSERT INTO documents(id,name,size,added,pages,status) VALUES(?,?,?,?,?,'pending')",
        params![
            id,
            name,
            bytes.len() as i64,
            added as i64,
            serde_json::to_string(&pages).map_err(|e| e.to_string())?
        ],
    ) {
        let _ = std::fs::remove_file(path);
        return Err(error.to_string());
    }
    state.progress(
        &app,
        "Document copied into your local Library. Indexing…",
        0,
        1,
    );
    state.index(&app, &id).await?;
    Ok(id)
}
#[tauri::command]
pub async fn rag_reindex(app: AppHandle, state: State<'_, Rag>, id: String) -> Result<(), String> {
    let _guard = state.gate.try_lock().map_err(|_| "Library is busy.")?;
    state.index(&app, &id).await
}
#[tauri::command]
pub fn rag_document(state: State<Rag>, id: String) -> Result<Value, String> {
    uuid::Uuid::parse_str(&id).map_err(|_| "Invalid document ID.")?;
    let name: String = state
        .db()?
        .query_row("SELECT name FROM documents WHERE id=?", [&id], |r| r.get(0))
        .map_err(|_| "Document is no longer in the Library.")?;
    let extension = name.rsplit('.').next().unwrap_or("").to_lowercase();
    if !["pdf", "docx", "xlsx", "pptx", "txt", "md", "csv", "json"].contains(&extension.as_str()) {
        return Err("Unsupported document format.".into());
    }
    let root = state
        .root
        .join("originals")
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let path = root
        .join(format!("{id}.{extension}"))
        .canonicalize()
        .map_err(|_| "The Library copy is missing. Import the original again.")?;
    if path.parent() != Some(root.as_path())
        || path.metadata().map_err(|e| e.to_string())?.len() > MAX_SOURCE as u64
    {
        return Err("Document is outside Library storage or exceeds 20 MB.".into());
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    if bytes.len() > MAX_SOURCE {
        return Err("Document exceeds 20 MB.".into());
    }
    Ok(json!({"name":name,"data":base64::engine::general_purpose::STANDARD.encode(bytes)}))
}
#[tauri::command]
pub async fn rag_delete(state: State<'_, Rag>, id: String) -> Result<(), String> {
    let _guard = state.gate.try_lock().map_err(|_| "Library is busy.")?;
    uuid::Uuid::parse_str(&id).map_err(|_| "Invalid document ID.")?;
    let db = state.db()?;
    let name: String = db
        .query_row("SELECT name FROM documents WHERE id=?", [&id], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let extension = name.rsplit('.').next().unwrap_or("").to_lowercase();
    let path = state
        .root
        .join("originals")
        .join(format!("{id}.{extension}"));
    if path.exists() {
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
    }
    db.execute("DELETE FROM documents WHERE id=?", [id])
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
pub fn rag_keyword_search(
    state: State<Rag>,
    query: String,
) -> Result<Vec<crate::keyword_search::DocumentMatch>, String> {
    crate::keyword_search::lookup(&state.db()?, &query)
}
#[tauri::command]
pub async fn rag_search(
    state: State<'_, Rag>,
    query: String,
    options: Option<RetrievalOptions>,
) -> Result<Value, String> {
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "Library is indexing. Try again after it finishes.")?;
    if query.trim().is_empty() || query.len() > 8000 {
        return Err("Use a Library query up to 8,000 characters.".into());
    }
    let options = options.unwrap_or_default();
    if !["closest", "threshold"].contains(&options.mode.as_str())
        || !options.threshold.is_finite()
        || !(0.0..=1.0).contains(&options.threshold)
        || options.max_tokens > 8192
    {
        return Err("Invalid retrieval settings.".into());
    }
    if options.max_tokens < 128 {
        return Ok(json!([]));
    }
    let vector = state
        .embed(&query.chars().take(320).collect::<String>(), true)
        .await?;
    let db = state.db()?;
    let mut stmt=db.prepare("SELECT documents.id,documents.name,chunks.page,chunks.text,chunks.vector FROM chunks JOIN documents ON chunks.document_id=documents.id WHERE documents.status='ready'").map_err(|e|e.to_string())?;
    let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
    let mut matches = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let bytes: Vec<u8> = row.get(4).map_err(|e| e.to_string())?;
        if bytes.len() != 384 * 4 {
            continue;
        }
        let score: f32 = vector
            .iter()
            .zip(bytes.chunks_exact(4))
            .map(|(a, b)| a * f32::from_le_bytes(b.try_into().unwrap()))
            .sum();
        if score.is_finite() && (options.mode == "closest" || score >= options.threshold) {
            matches.push((score,json!({"kind":"library","documentId":row.get::<_,String>(0).map_err(|e|e.to_string())?,"title":row.get::<_,String>(1).map_err(|e|e.to_string())?,"page":row.get::<_,i64>(2).map_err(|e|e.to_string())?,"excerpt":row.get::<_,String>(3).map_err(|e|e.to_string())?,"score":score})));
        }
    }
    matches.sort_by(|a, b| b.0.total_cmp(&a.0));
    let sources = select_passages(matches, &options);
    Ok(json!(sources))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetrievalOptions {
    mode: String,
    threshold: f32,
    max_tokens: usize,
}
impl Default for RetrievalOptions {
    fn default() -> Self {
        Self {
            mode: "threshold".into(),
            threshold: 0.5,
            max_tokens: 2048,
        }
    }
}
fn select_passages(matches: Vec<(f32, Value)>, options: &RetrievalOptions) -> Vec<Value> {
    let mut used = 0;
    let mut result = Vec::new();
    for (_, mut value) in matches {
        let mut cost = (value["excerpt"].as_str().unwrap_or_default().len()
            + value["title"].as_str().unwrap_or_default().len())
        .div_ceil(3)
            + 32;
        if used + cost > options.max_tokens {
            let overhead = value["title"]
                .as_str()
                .unwrap_or_default()
                .len()
                .div_ceil(3)
                + 32;
            let available = options.max_tokens.saturating_sub(used + overhead) * 3;
            if available < 160 {
                continue;
            }
            let original = value["excerpt"].as_str().unwrap_or_default();
            let mut end = available.saturating_sub(3).min(original.len());
            while !original.is_char_boundary(end) {
                end -= 1;
            }
            value["excerpt"] = json!(format!("{}…", &original[..end]));
            cost = (value["excerpt"].as_str().unwrap_or_default().len()
                + value["title"].as_str().unwrap_or_default().len())
            .div_ceil(3)
                + 32;
            if used + cost > options.max_tokens {
                continue;
            }
        }
        used += cost;
        value["id"] = json!(format!("L{}", result.len() + 1));
        result.push(value);
        if (options.mode == "closest" && result.len() == 3) || result.len() == 128 {
            break;
        }
    }
    result
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retrieval_modes_respect_budget_and_keep_more_than_three_matches() {
        let matches: Vec<_> = (0..12)
            .map(|i| {
                (
                    0.9 - i as f32 / 100.0,
                    json!({"title":"Fixture","excerpt":"A relevant passage."}),
                )
            })
            .collect();
        let mut options = RetrievalOptions::default();
        assert_eq!(select_passages(matches.clone(), &options).len(), 12);
        options.mode = "closest".into();
        assert_eq!(select_passages(matches.clone(), &options).len(), 3);
        options.mode = "threshold".into();
        options.max_tokens = 90;
        let selected = select_passages(matches, &options);
        assert!(selected.len() < 3);
        assert_eq!(selected[0]["id"], "L1");
    }
    #[test]
    fn passages_overlap_and_preserve_unicode() {
        let text = "Newton’s gravity 日本語 ".repeat(120);
        let chunks = chunk_text(&text);
        assert!(chunks.len() > 2);
        assert!(chunks.iter().all(|c| c.chars().count() <= 400));
        let dense = "日本語の検索".repeat(200);
        let chunks = chunk_text(&dense);
        for pair in chunks.windows(2) {
            let suffix = pair[0]
                .chars()
                .rev()
                .take(60)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<String>();
            assert!(pair[1].starts_with(&suffix));
        }
        assert!(dense.ends_with(chunks.last().unwrap()));
        assert_eq!(chunk_text("  "), Vec::<String>::new());
    }
    #[test]
    fn large_passages_are_excerpted_instead_of_losing_the_reference() {
        let options = RetrievalOptions {
            max_tokens: 200,
            ..Default::default()
        };
        let selected = select_passages(
            vec![(
                0.9,
                json!({"title":"Notes", "documentId":"real-doc", "page":2, "excerpt":"日本語 orchid ".repeat(200)}),
            )],
            &options,
        );
        assert_eq!(selected.len(), 1);
        assert_eq!(selected[0]["documentId"], "real-doc");
        assert_eq!(selected[0]["id"], "L1");
        assert!(selected[0]["excerpt"].as_str().unwrap().ends_with('…'));
        assert!((selected[0]["excerpt"].as_str().unwrap().len() + 5).div_ceil(3) + 32 <= 200);
    }
}
