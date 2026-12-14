//! Reviewed host execution. Process limits are NOT a filesystem/network sandbox.
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{Manager, State};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfo {
    id: String,
    name: String,
    executable: Option<PathBuf>,
    version: String,
    available: bool,
    setup_url: String,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedRun {
    id: String,
    runtime: String,
    code: String,
    executable: PathBuf,
    version: String,
    directory: PathBuf,
    commands: Vec<Vec<String>>,
    #[serde(skip)]
    created: Option<Instant>,
    approved: bool,
    #[serde(skip)]
    context: HashMap<String, String>,
    validation: bool,
}
#[derive(Default)]
pub struct HostRuntimes {
    inventory: Mutex<Option<(Instant, Vec<RuntimeInfo>)>>,
    pending: Mutex<HashMap<String, PreparedRun>>,
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
    busy: AtomicBool,
    // Deliberately memory-only: no grant survives quitting the app.
    permissions: Mutex<HashMap<String, String>>,
}
impl HostRuntimes {
    pub fn shutdown(&self) {
        for cancel in self.active.lock().unwrap().values() {
            cancel.store(true, Ordering::SeqCst);
        }
        self.pending.lock().unwrap().clear();
        self.permissions.lock().unwrap().clear();
    }
    fn inventory(&self, refresh: bool) -> Vec<RuntimeInfo> {
        let mut cached = self.inventory.lock().unwrap();
        if !refresh {
            if let Some((at, value)) = &*cached {
                if at.elapsed() < Duration::from_secs(300) {
                    return value.clone();
                }
            }
        }
        let value = discover();
        *cached = Some((Instant::now(), value.clone()));
        value
    }
    fn approve(&self, id: &str, scope: &str) -> Result<(), String> {
        if !["once", "runtime-session", "all-session"].contains(&scope) {
            return Err("Choose a valid run permission.".into());
        }
        let mut pending = self.pending.lock().unwrap();
        let run = pending
            .get_mut(id)
            .ok_or("Run was cancelled or has expired.")?;
        if run.created.unwrap().elapsed() > Duration::from_secs(300) {
            pending.remove(id);
            return Err("Approval expired. Ask again to review fresh code.".into());
        }
        run.approved = true;
        if scope != "once" {
            let mut permissions = self.permissions.lock().unwrap();
            for runtime in ["python", "rust", "node"] {
                if scope == "all-session" || runtime == run.runtime {
                    permissions.insert(runtime.into(), "allow".into());
                }
            }
        }
        Ok(())
    }
    fn take_approved(&self, id: &str) -> Result<PreparedRun, String> {
        let mut pending = self.pending.lock().unwrap();
        let run = pending.get(id).ok_or("Run was cancelled or has expired.")?;
        let permissions = self.permissions.lock().unwrap();
        let policy = permissions
            .get(&run.runtime)
            .map(String::as_str)
            .unwrap_or("ask");
        if policy == "deny" || (!run.approved && policy != "allow") {
            return Err("Review and approve the exact code before execution.".into());
        }
        if run.created.unwrap().elapsed() > Duration::from_secs(300) {
            pending.remove(id);
            return Err("Run approval expired.".into());
        }
        Ok(pending.remove(id).unwrap())
    }
}

fn candidates(filename: &str) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Some(path) = std::env::var_os("PATH") {
        paths.extend(std::env::split_paths(&path).map(|p| p.join(filename)));
    }
    if let Some(home) = std::env::var_os("USERPROFILE") {
        paths.push(PathBuf::from(home).join(".cargo/bin").join(filename));
    }
    if filename == "node.exe" {
        if let Some(root) = std::env::var_os("ProgramFiles") {
            paths.push(PathBuf::from(root).join("nodejs/node.exe"));
        }
    }
    paths
        .into_iter()
        .filter(|p| {
            p.is_absolute()
                && p.is_file()
                && !p.to_string_lossy().to_lowercase().contains("windowsapps")
        })
        .collect()
}
fn discover() -> Vec<RuntimeInfo> {
    [
        (
            "python",
            "Python",
            "python.exe",
            "https://www.python.org/downloads/windows/",
        ),
        (
            "rust",
            "Rust",
            "rustc.exe",
            "https://www.rust-lang.org/tools/install",
        ),
        (
            "node",
            "Node.js",
            "node.exe",
            "https://nodejs.org/en/download",
        ),
    ]
    .into_iter()
    .map(|(id, name, file, url)| {
        let detected = candidates(file).into_iter().find_map(|mut path| {
            // Resolve rustup's proxy to its installed compiler before showing approval.
            if id == "rust" {
                let rustup = path.with_file_name("rustup.exe");
                if rustup.is_file() {
                    let result = process(
                        &rustup,
                        &["which".into(), "rustc".into()],
                        None,
                        5,
                        &AtomicBool::new(false),
                    )
                    .ok()?;
                    if !result.ok {
                        return None;
                    }
                    path = PathBuf::from(result.stdout.trim());
                }
            }
            let path = path.canonicalize().ok()?;
            let result = process(
                &path,
                &["--version".into()],
                None,
                5,
                &AtomicBool::new(false),
            )
            .ok()?;
            if !result.ok {
                return None;
            }
            Some((
                path,
                format!("{}{}", result.stdout, result.stderr)
                    .trim()
                    .chars()
                    .take(200)
                    .collect::<String>(),
            ))
        });
        RuntimeInfo {
            id: id.into(),
            name: name.into(),
            available: detected.is_some(),
            executable: detected.as_ref().map(|x| x.0.clone()),
            version: detected
                .map(|x| x.1)
                .unwrap_or_else(|| "Not found on PATH".into()),
            setup_url: url.into(),
        }
    })
    .collect()
}
#[tauri::command]
pub async fn host_runtimes(
    app: tauri::AppHandle,
    refresh: Option<bool>,
) -> Result<Vec<RuntimeInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<HostRuntimes>()
            .inventory(refresh.unwrap_or(false))
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn prepare_host_run(
    app: tauri::AppHandle,
    runtime: String,
    code: String,
    validation: Option<bool>,
) -> Result<PreparedRun, String> {
    let validation = validation.unwrap_or(false);
    if validation && runtime != "python" {
        return Err("Host validation currently uses Python assertions; embedded JavaScript checks are also available.".into());
    }
    if !["python", "rust", "node"].contains(&runtime.as_str())
        || code.trim().is_empty()
        || code.len() > 16000
    {
        return Err("Choose Python, Rust, or Node.js with 1–16,000 bytes of source code.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<HostRuntimes>();
        let info = state
            .inventory(false)
            .into_iter()
            .find(|r| r.id == runtime && r.available)
            .ok_or("Requested runtime is not installed. See Settings → Tools & agent.")?;
        let id = uuid::Uuid::new_v4().to_string();
        let directory = app
            .path()
            .app_local_data_dir()
            .map_err(|e| e.to_string())?
            .join("host-runs")
            .join(&id);
        let executable = info.executable.unwrap();
        let commands = match runtime.as_str() {
            "python" => vec![vec![
                executable.to_string_lossy().into_owned(),
                "-I".into(),
                "-S".into(),
                "-B".into(),
                if validation { "check.py".into() } else { "script.py".into() },
                // The extra argument is only consumed by the app-owned check runner.
            ].into_iter().chain(if validation { vec!["script.py".into()] } else { vec![] }).collect()],
            "node" => vec![vec![
                executable.to_string_lossy().into_owned(),
                "--max-old-space-size=128".into(),
                "--no-addons".into(),
                "script.cjs".into(),
            ]],
            _ => vec![
                vec![
                    executable.to_string_lossy().into_owned(),
                    "main.rs".into(),
                    "--edition=2021".into(),
                    "-C".into(),
                    "opt-level=0".into(),
                    "-C".into(),
                    "debug-assertions=yes".into(),
                    "-o".into(),
                    "program.exe".into(),
                ],
                vec![directory.join("program.exe").to_string_lossy().into_owned()],
            ],
        };
        let run = PreparedRun {
            id: id.clone(),
            runtime,
            code,
            executable,
            version: info.version,
            directory,
            commands,
            created: Some(Instant::now()),
            approved: false,
            validation,
            context: [
                ("DEFRAG_DESKTOP", app.path().desktop_dir()),
                ("DEFRAG_DOCUMENTS", app.path().document_dir()),
                ("DEFRAG_DOWNLOADS", app.path().download_dir()),
            ].into_iter().filter_map(|(key, path)| path.ok().map(|value| (key.into(), value.to_string_lossy().into_owned()))).collect(),
        };
        let mut pending = state.pending.lock().unwrap();
        pending.retain(|_, r| r.created.unwrap().elapsed() < Duration::from_secs(300));
        if pending.len() >= 8 {
            return Err("Too many pending runs. Cancel an existing preview first.".into());
        }
        if state.permissions.lock().unwrap().get(&run.runtime).is_some_and(|p| p == "deny") {
            return Err("This runtime is blocked for this session. Change its permission in Settings → Tools & agent.".into());
        }
        pending.insert(id, run.clone());
        let mut preview = run;
        preview.approved = state.permissions.lock().unwrap().get(&preview.runtime).is_some_and(|p| p == "allow");
        Ok(preview)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn approve_host_run(
    state: State<HostRuntimes>,
    id: String,
    scope: Option<String>,
) -> Result<(), String> {
    state.approve(&id, scope.as_deref().unwrap_or("once"))
}
#[tauri::command]
pub fn host_permissions(state: State<HostRuntimes>) -> HashMap<String, String> {
    state.permissions.lock().unwrap().clone()
}
#[tauri::command]
pub fn set_host_permission(
    state: State<HostRuntimes>,
    runtime: String,
    permission: String,
) -> Result<(), String> {
    if !["python", "rust", "node"].contains(&runtime.as_str())
        || !["ask", "allow", "deny"].contains(&permission.as_str())
    {
        return Err("Choose a supported runtime and session permission.".into());
    }
    let mut permissions = state.permissions.lock().unwrap();
    if permission == "ask" {
        permissions.remove(&runtime);
    } else {
        permissions.insert(runtime, permission);
    }
    Ok(())
}
#[tauri::command]
pub fn cancel_host_run(state: State<HostRuntimes>, id: String) {
    state.pending.lock().unwrap().remove(&id);
    if let Some(cancel) = state.active.lock().unwrap().get(&id) {
        cancel.store(true, Ordering::SeqCst);
    }
}
#[tauri::command]
pub async fn execute_host_run(app: tauri::AppHandle, id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<HostRuntimes>();
        if state.busy.swap(true, Ordering::SeqCst) {
            return Err("Another host run is still active.".into());
        }
        struct BusyGuard<'a>(&'a AtomicBool);
        impl Drop for BusyGuard<'_> {
            fn drop(&mut self) {
                self.0.store(false, Ordering::SeqCst);
            }
        }
        let _guard = BusyGuard(&state.busy);
        let cancel = Arc::new(AtomicBool::new(false));
        // Hold the active lock across consuming approval and registering the
        // cancellation flag. cancel_host_run first removes pending approval,
        // then checks active; there must be no gap between those two states.
        let run = {
            let mut active = state.active.lock().unwrap();
            let run = state.take_approved(&id)?;
            active.insert(id.clone(), cancel.clone());
            run
        };
        let result = execute(&run, &cancel);
        state.active.lock().unwrap().remove(&id);
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProcessResult {
    pub(crate) ok: bool,
    pub(crate) exit_code: Option<i32>,
    pub(crate) stdout: String,
    pub(crate) stderr: String,
    pub(crate) timed_out: bool,
    pub(crate) cancelled: bool,
    pub(crate) output_limited: bool,
    pub(crate) elapsed_ms: u128,
}

fn execute(run: &PreparedRun, cancel: &AtomicBool) -> Result<Value, String> {
    std::fs::create_dir_all(&run.directory).map_err(|e| e.to_string())?;
    let file = match run.runtime.as_str() {
        "python" => "script.py",
        "node" => "script.cjs",
        _ => "main.rs",
    };
    std::fs::write(run.directory.join(file), &run.code).map_err(|e| e.to_string())?;
    if run.validation {
        std::fs::write(
            run.directory.join("check.py"),
            include_str!("python_validation.py"),
        )
        .map_err(|e| e.to_string())?;
    }
    let result = (|| {
        let mut phases = Vec::new();
        for (index, command) in run.commands.iter().enumerate() {
            if cancel.load(Ordering::SeqCst) {
                return Ok(
                    json!({"ok":false,"cancelled":true,"runtime":run.runtime,"phases":phases}),
                );
            }
            let compilation = run.runtime == "rust" && index == 0;
            let output = process_with_context(
                Path::new(&command[0]),
                &command[1..],
                Some(&run.directory),
                if compilation { 30 } else { 10 },
                cancel,
                &run.context,
            )?;
            let ok = output.ok;
            phases.push(json!({"phase":if compilation{"compile"}else{"run"},"result":output}));
            if !ok {
                break;
            }
        }
        let report_path = run.directory.join("validation.json");
        let validation = if run.validation && report_path.metadata().is_ok_and(|m| m.len() <= 16000)
        {
            std::fs::read(report_path)
                .ok()
                .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        } else {
            None
        };
        let checked = !run.validation
            || validation.as_ref().is_some_and(|checks| {
                checks["passed"].as_u64().unwrap_or(0) > 0
                    && checks["failed"] == 0
                    && checks["violations"] == 0
                    && checks["error"].is_null()
            });
        Ok(
            json!({"ok":checked && phases.len()==run.commands.len() && phases.iter().all(|p|p["result"]["ok"]==true),"validation":validation,"runtime":run.runtime,"version":run.version,"phases":phases,"limits":{"runSeconds":10,"compileSeconds":30,"jobMemoryMb":1024,"outputBytesPerStream":16000},"security":"Reviewed host execution with your account permissions; not a sandbox","executedAt":chrono::Utc::now().to_rfc3339()}),
        )
    })();
    // Only our known files; never recursively traverse untrusted program output/junctions.
    for file in [file, "program.exe", "program.pdb"] {
        let _ = std::fs::remove_file(run.directory.join(file));
    }
    if run.validation {
        for file in ["check.py", "validation.json"] {
            let _ = std::fs::remove_file(run.directory.join(file));
        }
    }
    let _ = std::fs::remove_dir(&run.directory);
    result
}
fn drain(mut reader: impl Read, overflow: Arc<AtomicBool>) -> String {
    let mut output = Vec::new();
    let mut buffer = [0u8; 4096];
    while let Ok(n) = reader.read(&mut buffer) {
        if n == 0 {
            break;
        }
        let remaining = 16000usize.saturating_sub(output.len());
        output.extend_from_slice(&buffer[..n.min(remaining)]);
        if n > remaining {
            overflow.store(true, Ordering::SeqCst);
        }
    }
    String::from_utf8_lossy(&output).into_owned()
}
// rustc's MSVC target needs the VC linker + Windows SDK environment. Query the
// installed Microsoft toolchain, using only a fixed app-owned command (no model text).
fn msvc_environment() -> &'static Vec<(String, String)> {
    static ENV: std::sync::OnceLock<Vec<(String, String)>> = std::sync::OnceLock::new();
    ENV.get_or_init(|| {
        let Some(root) = std::env::var_os("ProgramFiles(x86)") else {
            return Vec::new();
        };
        let vswhere = PathBuf::from(root).join("Microsoft Visual Studio/Installer/vswhere.exe");
        if !vswhere.is_file() {
            return Vec::new();
        }
        let args = [
            "-latest",
            "-products",
            "*",
            "-requires",
            "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
            "-property",
            "installationPath",
        ]
        .map(String::from);
        let Ok(found) = process(&vswhere, &args, None, 10, &AtomicBool::new(false)) else {
            return Vec::new();
        };
        if !found.ok {
            return Vec::new();
        }
        let batch = PathBuf::from(found.stdout.trim()).join("VC/Auxiliary/Build/vcvars64.bat");
        if !batch.is_file() {
            return Vec::new();
        }
        let Some(system) = std::env::var_os("SystemRoot") else {
            return Vec::new();
        };
        let cmd = PathBuf::from(system).join("System32/cmd.exe");
        let command = format!("call \"{}\" >nul && (set PATH&set LIB&set INCLUDE&set VCToolsInstallDir&set VCINSTALLDIR&set VSINSTALLDIR)", batch.display());
        let Ok(result) = process(
            &cmd,
            &["/d".into(), "/s".into(), "/c".into(), command],
            None,
            15,
            &AtomicBool::new(false),
        ) else {
            return Vec::new();
        };
        if !result.ok {
            return Vec::new();
        }
        result
            .stdout
            .lines()
            .filter_map(|line| line.split_once('='))
            .filter(|(key, _)| {
                [
                    "PATH",
                    "LIB",
                    "LIBPATH",
                    "INCLUDE",
                    "VCToolsInstallDir",
                    "VCINSTALLDIR",
                    "VSINSTALLDIR",
                ]
                .iter()
                .any(|allowed| key.eq_ignore_ascii_case(allowed))
            })
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect()
    })
}
pub(crate) fn process(
    executable: &Path,
    args: &[String],
    cwd: Option<&Path>,
    seconds: u64,
    cancel: &AtomicBool,
) -> Result<ProcessResult, String> {
    process_with_context(executable, args, cwd, seconds, cancel, &HashMap::new())
}
fn process_with_context(
    executable: &Path,
    args: &[String],
    cwd: Option<&Path>,
    seconds: u64,
    cancel: &AtomicBool,
    context: &HashMap<String, String>,
) -> Result<ProcessResult, String> {
    let started = Instant::now();
    let mut cmd = Command::new(executable);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Avoid copying provider keys and other inherited secrets into child environments.
    cmd.env_clear();
    cmd.envs(context);
    for key in [
        "SystemRoot",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "ProgramData",
        "ComSpec",
        "PROCESSOR_ARCHITECTURE",
        "PROCESSOR_IDENTIFIER",
        "NUMBER_OF_PROCESSORS",
        "WINDIR",
        "TEMP",
        "TMP",
        "PATH",
        "PATHEXT",
        "USERPROFILE",
        "RUSTUP_HOME",
        "CARGO_HOME",
        "VSINSTALLDIR",
        "VCToolsInstallDir",
        "VCINSTALLDIR",
        "INCLUDE",
        "LIB",
        "LIBPATH",
    ] {
        if let Some(value) = std::env::var_os(key) {
            cmd.env(key, value);
        }
    }
    if executable
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case("rustc.exe"))
    {
        for (key, value) in msvc_environment() {
            cmd.env(key, value);
        }
    }
    if let Some(cwd) = cwd {
        cmd.current_dir(cwd);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use windows_sys::Win32::System::Threading::{CREATE_NO_WINDOW, CREATE_SUSPENDED};
        cmd.creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED);
    }
    #[cfg(not(windows))]
    return Err("Reviewed host execution currently requires Windows process-tree controls.".into());
    #[cfg(windows)]
    {
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Cannot start {}: {e}", executable.display()))?;
        let job = match job::Job::attach(&child) {
            Ok(job) => job,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e);
            }
        };
        let overflow = Arc::new(AtomicBool::new(false));
        let stdout = child.stdout.take().unwrap();
        let stderr = child.stderr.take().unwrap();
        let outflag = overflow.clone();
        let errflag = overflow.clone();
        let out = std::thread::spawn(move || drain(stdout, outflag));
        let err = std::thread::spawn(move || drain(stderr, errflag));
        let mut timed_out = false;
        let mut cancelled = false;
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break Some(status),
                Err(_) => {
                    job.terminate();
                    let _ = child.wait();
                    break None;
                }
                _ => {}
            }
            timed_out = started.elapsed() >= Duration::from_secs(seconds);
            cancelled = cancel.load(Ordering::SeqCst);
            if timed_out || cancelled || overflow.load(Ordering::SeqCst) {
                job.terminate();
                break child.wait().ok();
            }
            std::thread::sleep(Duration::from_millis(20));
        };
        drop(job); // Also kills descendants that inherited pipes after their parent exited.
        let stdout = out.join().unwrap_or_default();
        let stderr = err.join().unwrap_or_default();
        let output_limited = overflow.load(Ordering::SeqCst);
        Ok(ProcessResult {
            ok: status.is_some_and(|s| s.success()) && !timed_out && !cancelled && !output_limited,
            exit_code: status.and_then(|s| s.code()),
            stdout,
            stderr,
            timed_out,
            cancelled,
            output_limited,
            elapsed_ms: started.elapsed().as_millis(),
        })
    }
}

#[cfg(windows)]
mod job {
    use std::{
        mem::{size_of, zeroed},
        os::windows::io::AsRawHandle,
        process::Child,
    };
    use windows_sys::Win32::{
        Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE},
        System::{
            Diagnostics::ToolHelp::*,
            JobObjects::*,
            Threading::{OpenThread, ResumeThread, THREAD_SUSPEND_RESUME},
        },
    };
    pub struct Job(HANDLE);
    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
    impl Job {
        pub fn terminate(&self) {
            unsafe {
                TerminateJobObject(self.0, 1);
            }
        }
        pub fn attach(child: &Child) -> Result<Self, String> {
            unsafe {
                let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if handle.is_null() {
                    return Err(std::io::Error::last_os_error().to_string());
                }
                let job = Self(handle);
                let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
                limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
                    | JOB_OBJECT_LIMIT_JOB_MEMORY
                    | JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
                limits.BasicLimitInformation.ActiveProcessLimit = 16;
                limits.JobMemoryLimit = 1024 * 1024 * 1024;
                if SetInformationJobObject(
                    handle,
                    JobObjectExtendedLimitInformation,
                    &limits as *const _ as _,
                    size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                ) == 0
                    || AssignProcessToJobObject(handle, child.as_raw_handle() as HANDLE) == 0
                {
                    return Err(format!(
                        "Cannot apply process limits: {}",
                        std::io::Error::last_os_error()
                    ));
                }
                // Spawn suspended so no generated code runs before it belongs to the job.
                let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
                if snapshot == INVALID_HANDLE_VALUE {
                    return Err("Cannot enumerate the suspended process thread.".into());
                }
                let mut entry: THREADENTRY32 = zeroed();
                entry.dwSize = size_of::<THREADENTRY32>() as u32;
                let mut found = false;
                let mut next = Thread32First(snapshot, &mut entry);
                while next != 0 {
                    if entry.th32OwnerProcessID == child.id() {
                        let thread = OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID);
                        if !thread.is_null() {
                            found = ResumeThread(thread) != u32::MAX;
                            CloseHandle(thread);
                        }
                        break;
                    }
                    next = Thread32Next(snapshot, &mut entry);
                }
                CloseHandle(snapshot);
                if !found {
                    return Err("Cannot resume the controlled host process.".into());
                }
                Ok(job)
            }
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    #[test]
    fn python_validation_requires_executed_assertions_and_preserves_artifacts() {
        let Some(python) = discover()
            .into_iter()
            .find(|r| r.id == "python" && r.available)
        else {
            return;
        };
        let root = std::env::temp_dir().join(format!("defrag-checks-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let value = root.join("value.txt");
        std::fs::write(&value, "0.5").unwrap();
        let cases = [
            ("import os\nfrom pathlib import Path\nassert Path(os.environ['DEFRAG_DESKTOP']).joinpath('value.txt').read_text() == '0.5'", true),
            ("print('looks good')", false),
            ("def never_called():\n    assert True", false),
            ("try:\n    assert False\nexcept AssertionError:\n    pass", false),
            ("import os\nfrom pathlib import Path\nPath(os.environ['DEFRAG_DESKTOP']).joinpath('value.txt').write_text('changed')\nassert True", false),
        ];
        for (index, (code, expected)) in cases.into_iter().enumerate() {
            let executable = python.executable.clone().unwrap();
            let run = PreparedRun {
                id: format!("check-{index}"),
                runtime: "python".into(),
                code: code.into(),
                executable: executable.clone(),
                version: "test".into(),
                directory: root.join(index.to_string()),
                commands: vec![vec![
                    executable.to_string_lossy().into_owned(),
                    "-I".into(),
                    "-S".into(),
                    "-B".into(),
                    "check.py".into(),
                    "script.py".into(),
                ]],
                created: Some(Instant::now()),
                approved: true,
                validation: true,
                context: HashMap::from([(
                    "DEFRAG_DESKTOP".into(),
                    root.to_string_lossy().into_owned(),
                )]),
            };
            let result = execute(&run, &AtomicBool::new(false)).unwrap();
            assert_eq!(result["ok"], expected, "{result}");
            assert_eq!(std::fs::read_to_string(&value).unwrap(), "0.5");
        }
        std::fs::remove_file(value).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
    #[test]
    fn job_closes_descendants_and_bounds_output() {
        let Some(info) = discover()
            .into_iter()
            .find(|r| r.id == "python" && r.available)
        else {
            return;
        };
        let dir = std::env::temp_dir().join(format!("defrag-tree-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("test.py"),"import subprocess,sys\np=subprocess.Popen([sys.executable,'-I','-c','import time;time.sleep(60)'])\nprint(p.pid,flush=True)").unwrap();
        let started = Instant::now();
        let result = process(
            info.executable.as_ref().unwrap(),
            &["-I".into(), "test.py".into()],
            Some(&dir),
            5,
            &AtomicBool::new(false),
        )
        .unwrap();
        assert!(result.ok, "{}", result.stderr);
        assert!(started.elapsed() < Duration::from_secs(6));
        let pid = result.stdout.trim().parse::<u32>().unwrap();
        unsafe {
            use windows_sys::Win32::{
                Foundation::CloseHandle,
                System::Threading::{
                    GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
                },
            };
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if !handle.is_null() {
                let mut code = 0;
                assert_ne!(GetExitCodeProcess(handle, &mut code), 0);
                CloseHandle(handle);
                assert_ne!(code, 259, "descendant still active");
            }
        }
        std::fs::write(dir.join("test.py"), "print('x'*100000,flush=True)").unwrap();
        let result = process(
            info.executable.as_ref().unwrap(),
            &["-I".into(), "test.py".into()],
            Some(&dir),
            5,
            &AtomicBool::new(false),
        )
        .unwrap();
        assert!(!result.ok);
        assert!(result.output_limited);
        assert!(result.stdout.len() <= 16000);
        let _ = std::fs::remove_file(dir.join("test.py"));
        let _ = std::fs::remove_dir(dir);
    }
    #[test]
    fn approval_is_required_and_single_use() {
        let state = HostRuntimes::default();
        let run = PreparedRun {
            id: "test".into(),
            runtime: "python".into(),
            code: "print(1)".into(),
            executable: "python.exe".into(),
            version: "test".into(),
            directory: std::env::temp_dir(),
            commands: vec![],
            created: Some(Instant::now()),
            approved: false,
            context: HashMap::new(),
            validation: false,
        };
        state.pending.lock().unwrap().insert(run.id.clone(), run);
        assert!(state.take_approved("test").is_err());
        state.approve("test", "once").unwrap();
        assert!(state.take_approved("test").is_ok());
        assert!(state.take_approved("test").is_err());
    }
    #[test]
    fn session_grants_are_scoped_revocable_and_never_persist() {
        let state = HostRuntimes::default();
        let make_run = |id: &str, runtime: &str| PreparedRun {
            id: id.into(),
            runtime: runtime.into(),
            code: "print(1)".into(),
            executable: "python.exe".into(),
            version: "test".into(),
            directory: std::env::temp_dir(),
            commands: vec![],
            created: Some(Instant::now()),
            approved: false,
            context: HashMap::new(),
            validation: false,
        };
        state
            .pending
            .lock()
            .unwrap()
            .insert("first".into(), make_run("first", "python"));
        assert!(state.approve("first", "forever").is_err());
        state.approve("first", "runtime-session").unwrap();
        state.take_approved("first").unwrap();
        state
            .pending
            .lock()
            .unwrap()
            .insert("next".into(), make_run("next", "python"));
        assert!(state.take_approved("next").is_ok());
        state
            .pending
            .lock()
            .unwrap()
            .insert("rust".into(), make_run("rust", "rust"));
        assert!(state.take_approved("rust").is_err());
        state
            .pending
            .lock()
            .unwrap()
            .insert("revoked".into(), make_run("revoked", "python"));
        state.permissions.lock().unwrap().remove("python");
        assert!(state.take_approved("revoked").is_err());
        state.approve("rust", "all-session").unwrap();
        assert_eq!(state.permissions.lock().unwrap().len(), 3);
        state
            .permissions
            .lock()
            .unwrap()
            .insert("rust".into(), "deny".into());
        assert!(state.take_approved("rust").is_err());
        state.shutdown();
        assert!(state.permissions.lock().unwrap().is_empty());
        assert!(state.pending.lock().unwrap().is_empty());
        assert!(HostRuntimes::default()
            .permissions
            .lock()
            .unwrap()
            .is_empty());
    }
    #[test]
    fn installed_runtimes_execute_and_fail_real_assertions() {
        for info in discover().into_iter().filter(|r| r.available) {
            let dir = std::env::temp_dir().join(format!("defrag-test-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir).unwrap();
            let (file,code,args)=match info.id.as_str() {
                "python"=>("test.py","a,b=37,19\nx=a*b\nassert x//b==a\nprint(x)",vec!["-I","-S","-B","test.py"]),
                "node"=>("test.cjs","const assert=require('node:assert/strict');const a=37,b=19,x=a*b;assert.equal(x/b,a);console.log(x);",vec!["--no-addons","test.cjs"]),
                _=>("main.rs","fn main(){let a=37;let b=19;let x=a*b;assert_eq!(x/b,a);println!(\"{x}\");}",vec!["main.rs","--edition=2021","-o","test.exe"]),
            };
            std::fs::write(dir.join(file), code).unwrap();
            let result = process(
                info.executable.as_ref().unwrap(),
                &args.iter().map(|s| s.to_string()).collect::<Vec<_>>(),
                Some(&dir),
                30,
                &AtomicBool::new(false),
            )
            .unwrap();
            assert!(result.ok, "{}: {}", info.id, result.stderr);
            let output = if info.id == "rust" {
                process(
                    &dir.join("test.exe"),
                    &[],
                    Some(&dir),
                    10,
                    &AtomicBool::new(false),
                )
                .unwrap()
            } else {
                result
            };
            assert!(output.ok);
            assert!(output.stdout.contains("703"));
            if info.id == "python" {
                std::fs::write(dir.join(file), "assert False, 'expected failure'").unwrap();
                let bad = process(
                    info.executable.as_ref().unwrap(),
                    &["-I".into(), "test.py".into()],
                    Some(&dir),
                    10,
                    &AtomicBool::new(false),
                )
                .unwrap();
                assert!(!bad.ok);
                assert!(bad.stderr.contains("AssertionError"));
                std::fs::write(dir.join(file), "while True: pass").unwrap();
                let timeout = process(
                    info.executable.as_ref().unwrap(),
                    &["-I".into(), "test.py".into()],
                    Some(&dir),
                    1,
                    &AtomicBool::new(false),
                )
                .unwrap();
                assert!(!timeout.ok);
                assert!(timeout.timed_out);
                let cancelled = process(
                    info.executable.as_ref().unwrap(),
                    &["-I".into(), "test.py".into()],
                    Some(&dir),
                    10,
                    &AtomicBool::new(true),
                )
                .unwrap();
                assert!(cancelled.cancelled);
            }
            for file in [file, "test.exe", "test.pdb"] {
                let _ = std::fs::remove_file(dir.join(file));
            }
            let _ = std::fs::remove_dir(dir);
        }
    }
}
