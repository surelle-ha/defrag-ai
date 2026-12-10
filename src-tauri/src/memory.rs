use std::{path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Manager, State};
pub struct Notebook {
    path: PathBuf,
    gate: Mutex<()>,
}
impl Notebook {
    pub fn new(app: &AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let root = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or(app.path().app_local_data_dir()?);
        std::fs::create_dir_all(&root)?;
        Ok(Self {
            path: root.join("memory.md"),
            gate: Mutex::new(()),
        })
    }
    fn write(&self, markdown: &str) -> Result<(), String> {
        if markdown.chars().count() > 32000 || markdown.contains('\0') {
            return Err("Keep the memory notebook within 32,000 characters.".into());
        }
        let _guard = self.gate.lock().map_err(|e| e.to_string())?;
        let temporary = self.path.with_extension("md.tmp");
        std::fs::write(&temporary, markdown).map_err(|e| e.to_string())?;
        std::fs::rename(temporary, &self.path).map_err(|e| e.to_string())
    }
}
#[tauri::command]
pub fn read_memory(state: State<Notebook>) -> Result<serde_json::Value, String> {
    let _guard = state.gate.lock().map_err(|e| e.to_string())?;
    let markdown = match std::fs::read_to_string(&state.path) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(e.to_string()),
    };
    Ok(serde_json::json!({"markdown":markdown,"path":state.path}))
}
#[tauri::command]
pub fn write_memory(state: State<Notebook>, markdown: String) -> Result<(), String> {
    state.write(&markdown)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn notebook_replaces_atomically_without_affecting_other_files() {
        let root = std::env::temp_dir().join(format!("defrag-memory-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let notebook = Notebook {
            path: root.join("memory.md"),
            gate: Mutex::new(()),
        };
        notebook.write("# Memory\n\nMy name is Alex.").unwrap();
        notebook.write("# Memory\n\n日本語の記憶").unwrap();
        assert_eq!(
            std::fs::read_to_string(&notebook.path).unwrap(),
            "# Memory\n\n日本語の記憶"
        );
        assert!(notebook.write(&"a".repeat(32001)).is_err());
        notebook.write("").unwrap();
        assert_eq!(std::fs::read_to_string(&notebook.path).unwrap(), "");
        std::fs::remove_file(&notebook.path).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
