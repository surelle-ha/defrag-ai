use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    process::{Command, Stdio},
    time::{Duration, Instant},
};
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub mode: String,
    pub threads: usize,
    pub gpu_layers: usize,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            mode: "auto".into(),
            threads: 0,
            gpu_layers: 16,
        }
    }
}
pub struct Acceleration {
    pub settings: Settings,
    pub path: PathBuf,
    pub devices: Vec<String>,
    pub runtime: PathBuf,
    pub effective: String,
    pub note: String,
    pub auto_failed: bool,
}
impl Acceleration {
    pub fn new(app: &tauri::AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        use tauri::Manager;
        let path = app.path().app_local_data_dir()?.join("acceleration.json");
        let settings = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let runtime = crate::ai::runtime_path(app, true)?;
        let devices = probe(&runtime);
        Ok(Self {
            settings,
            path,
            devices,
            runtime,
            effective: "Not loaded".into(),
            note: String::new(),
            auto_failed: false,
        })
    }
}
fn probe(runtime: &PathBuf) -> Vec<String> {
    if !runtime.exists() {
        return vec![];
    }
    let mut command = Command::new(runtime);
    command
        .current_dir(runtime.parent().unwrap())
        .arg("--list-devices")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let Ok(mut child) = command.spawn() else {
        return vec![];
    };
    let deadline = Instant::now() + Duration::from_secs(8);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(50)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return vec![];
            }
        }
    }
    let Ok(output) = child.wait_with_output() else {
        return vec![];
    };
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter(|line| line.trim().starts_with("Vulkan") && line.contains(':'))
        .map(|line| line.trim().to_string())
        .collect()
}
