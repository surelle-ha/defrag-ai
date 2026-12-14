use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{path::PathBuf, time::Duration};
use tauri::{AppHandle, Manager, State};

pub struct Usage {
    path: PathBuf,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InventoryChat {
    id: String,
    messages: Vec<InventoryMessage>,
}
#[derive(Deserialize)]
pub struct InventoryMessage {
    id: String,
    role: String,
}
pub struct Record<'a> {
    pub id: &'a str,
    pub kind: &'a str,
    pub prompt: Option<u64>,
    pub generated: Option<u64>,
    pub seconds: f64,
    pub completed: bool,
}
impl Usage {
    pub fn new(app: &AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        // Keep statistics with an explicitly selected WebView profile as well as its history.
        // Normal desktop launches use the app-local data directory.
        let root = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or(app.path().app_local_data_dir()?);
        std::fs::create_dir_all(&root)?;
        let state = Self {
            path: root.join("usage.sqlite"),
        };
        state.db()?.execute_batch("CREATE TABLE IF NOT EXISTS chats(id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,chat_id TEXT NOT NULL,role TEXT NOT NULL); CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,kind TEXT NOT NULL,prompt INTEGER,generated INTEGER,seconds REAL NOT NULL,completed INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT OR IGNORE INTO metadata(key,value) VALUES('started',strftime('%Y-%m-%dT%H:%M:%SZ','now'));")?;
        Ok(state)
    }
    fn db(&self) -> Result<Connection, String> {
        let db = Connection::open(&self.path).map_err(|e| e.to_string())?;
        db.busy_timeout(Duration::from_secs(3))
            .map_err(|e| e.to_string())?;
        Ok(db)
    }
    pub fn track(
        &self,
        chat: &str,
        user: Option<&str>,
        assistant: Option<&str>,
    ) -> Result<(), String> {
        if chat.is_empty() || chat.len() > 128 {
            return Ok(());
        }
        let mut db = self.db()?;
        let tx = db.transaction().map_err(|e| e.to_string())?;
        tx.execute("INSERT OR IGNORE INTO chats(id) VALUES(?)", [chat])
            .map_err(|e| e.to_string())?;
        for (id, role) in [(user, "user"), (assistant, "assistant")] {
            if let Some(id) = id.filter(|s| !s.is_empty() && s.len() <= 128) {
                tx.execute(
                    "INSERT OR IGNORE INTO messages(id,chat_id,role) VALUES(?,?,?)",
                    params![id, chat, role],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn record(&self, event: Record<'_>) -> Result<(), String> {
        self.db()?.execute("INSERT OR IGNORE INTO requests(id,kind,prompt,generated,seconds,completed) VALUES(?,?,?,?,?,?)",params![event.id,event.kind,event.prompt.map(|n|n.min(i64::MAX as u64) as i64),event.generated.map(|n|n.min(i64::MAX as u64) as i64),event.seconds.max(0.0),event.completed]).map_err(|e|e.to_string())?;
        Ok(())
    }
}
#[tauri::command]
pub fn sync_usage(state: State<Usage>, chats: Vec<InventoryChat>) -> Result<(), String> {
    if chats.len() > 2000 || chats.iter().map(|c| c.messages.len()).sum::<usize>() > 100_000 {
        return Err("Usage inventory is too large.".into());
    }
    let mut db = state.db()?;
    let tx = db.transaction().map_err(|e| e.to_string())?;
    for chat in chats {
        if chat.id.is_empty() || chat.id.len() > 128 {
            continue;
        }
        tx.execute("INSERT OR IGNORE INTO chats(id) VALUES(?)", [&chat.id])
            .map_err(|e| e.to_string())?;
        for message in chat.messages {
            if !["user", "assistant"].contains(&message.role.as_str())
                || message.id.is_empty()
                || message.id.len() > 128
            {
                continue;
            }
            tx.execute(
                "INSERT OR IGNORE INTO messages(id,chat_id,role) VALUES(?,?,?)",
                params![message.id, chat.id, message.role],
            )
            .map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}
fn query_count(db: &Connection) -> Result<i64, String> {
    db.query_row("SELECT COUNT(DISTINCT CASE WHEN length(id)>=36 AND substr(id,9,1)='-' AND substr(id,14,1)='-' AND substr(id,19,1)='-' AND substr(id,24,1)='-' THEN substr(id,1,36) ELSE id END) FROM requests WHERE kind IN ('reply','agent','compact')",[],|r|r.get(0)).map_err(|e|e.to_string())
}
#[tauri::command]
pub fn usage_status(state: State<Usage>) -> Result<Value, String> {
    let db = state.db()?;
    let count = |sql: &str| {
        db.query_row(sql, [], |r| r.get::<_, i64>(0))
            .map_err(|e| e.to_string())
    };
    let seconds: f64 = db
        .query_row("SELECT COALESCE(SUM(seconds),0.0) FROM requests", [], |r| {
            r.get(0)
        })
        .map_err(|e| e.to_string())?;
    let started: String = db
        .query_row("SELECT value FROM metadata WHERE key='started'", [], |r| {
            r.get(0)
        })
        .map_err(|e| e.to_string())?;
    Ok(
        json!({"chats":count("SELECT COUNT(*) FROM chats")?,"userMessages":count("SELECT COUNT(*) FROM messages WHERE role='user'")?,"assistantReplies":count("SELECT COUNT(*) FROM messages WHERE role='assistant'")?,"generatedTokens":count("SELECT COALESCE(SUM(generated),0) FROM requests")?,"promptTokens":count("SELECT COALESCE(SUM(prompt),0) FROM requests")?,"replyRequests":count("SELECT COUNT(*) FROM requests WHERE kind='reply'")?,"queryRequests":query_count(&db)?,"internalRequests":count("SELECT COUNT(*) FROM requests WHERE kind!='reply'")?,"unreportedRequests":count("SELECT COUNT(*) FROM requests WHERE generated IS NULL")?,"seconds":seconds,"started":started}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn query_turns_group_agent_passes_and_exclude_background_requests() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE requests(id TEXT,kind TEXT);")
            .unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        for (suffix, kind) in [
            ("-agent-1", "agent"),
            ("-agent-2", "agent"),
            ("", "reply"),
            ("-memory", "memory"),
            ("-title", "title"),
        ] {
            db.execute(
                "INSERT INTO requests VALUES(?,?)",
                params![format!("{id}{suffix}"), kind],
            )
            .unwrap();
        }
        assert_eq!(query_count(&db).unwrap(), 1);
        db.execute("INSERT INTO requests VALUES('legacy-reply','reply')", [])
            .unwrap();
        assert_eq!(query_count(&db).unwrap(), 2);
    }
    #[test]
    fn events_and_message_ids_are_idempotent_without_retaining_text() {
        let path =
            std::env::temp_dir().join(format!("defrag-usage-{}.sqlite", uuid::Uuid::new_v4()));
        let state = Usage { path: path.clone() };
        state.db().unwrap().execute_batch("CREATE TABLE chats(id TEXT PRIMARY KEY);CREATE TABLE messages(id TEXT PRIMARY KEY,chat_id TEXT,role TEXT);CREATE TABLE requests(id TEXT PRIMARY KEY,kind TEXT,prompt INTEGER,generated INTEGER,seconds REAL,completed INTEGER);").unwrap();
        for _ in 0..2 {
            state
                .track("chat", Some("user"), Some("assistant"))
                .unwrap();
            state
                .record(Record {
                    id: "request",
                    kind: "reply",
                    prompt: Some(12),
                    generated: Some(5),
                    seconds: 2.5,
                    completed: true,
                })
                .unwrap();
        }
        let db = state.db().unwrap();
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM messages", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            2
        );
        assert_eq!(
            db.query_row("SELECT SUM(generated) FROM requests", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            5
        );
        drop(db);
        std::fs::remove_file(path).unwrap();
    }
}
