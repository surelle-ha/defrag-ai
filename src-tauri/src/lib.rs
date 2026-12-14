mod acceleration;
mod agent;
mod ai;
mod desktop_files;
mod device;
mod downloads;
mod file_workspace;
mod host_runtime;
mod keyword_search;
mod mcp;
mod memory;
mod rag;
#[cfg(windows)]
mod taskbar;
mod updates;
mod usage;
mod voice;
mod web;
use serde::Serialize;
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager, State, WebviewWindow,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

struct WindowState {
    shortcut_error: Mutex<Option<String>>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProtectionStatus {
    supported: bool,
    active: bool,
    affinity: u32,
    shortcut_error: Option<String>,
}

fn protection(window: &WebviewWindow, state: &WindowState) -> Result<ProtectionStatus, String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::GetWindowDisplayAffinity;
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        let mut affinity = 0;
        if unsafe { GetWindowDisplayAffinity(hwnd.0 as _, &mut affinity) } == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(ProtectionStatus {
            supported: true,
            active: affinity == 0x11,
            affinity,
            shortcut_error: state.shortcut_error.lock().unwrap().clone(),
        })
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        Ok(ProtectionStatus {
            supported: false,
            active: false,
            affinity: 0,
            shortcut_error: state.shortcut_error.lock().unwrap().clone(),
        })
    }
}
#[tauri::command]
fn protection_status(
    window: WebviewWindow,
    state: State<WindowState>,
) -> Result<ProtectionStatus, String> {
    protection(&window, &state)
}
#[tauri::command]
fn set_capture_protection(
    window: WebviewWindow,
    state: State<WindowState>,
    enabled: bool,
) -> Result<ProtectionStatus, String> {
    window
        .set_content_protected(enabled)
        .map_err(|e| e.to_string())?;
    protection(&window, &state)
}
#[tauri::command]
fn set_always_on_top(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    window.set_always_on_top(enabled).map_err(|e| e.to_string())
}
fn toggle_window(window: &WebviewWindow) {
    if window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false) {
        let _ = window.hide();
    } else {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.state::<mcp::Mcp>().shutdown();
    app.state::<voice::Voice>().shutdown();
    app.state::<host_runtime::HostRuntimes>().shutdown();
    app.state::<ai::Inference>().shutdown();
    app.state::<rag::Rag>().shutdown();
    app.exit(0);
}

pub fn run() {
    let _ = rustls::crypto::ring::default_provider().install_default();
    tauri::Builder::default()
        .manage(WindowState {
            shortcut_error: Mutex::new(None),
        })
        .manage(host_runtime::HostRuntimes::default())
        .manage(desktop_files::DesktopFiles::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            app.manage(ai::Inference::new(app.handle())?);
            app.manage(rag::Rag::new(app.handle())?);
            app.manage(web::WebSearch::new(app.handle())?);
            app.manage(usage::Usage::new(app.handle())?);
            app.manage(memory::Notebook::new(app.handle())?);
            app.manage(mcp::Mcp::new(app.handle())?);
            app.manage(voice::Voice::new(app.handle())?);
            app.manage(updates::Updates::new(app.handle())?);
            app.manage(file_workspace::FileWorkspace::new(app.handle())?);
            let window = app
                .get_webview_window("main")
                .ok_or("Main window missing")?;
            #[cfg(windows)]
            window.set_content_protected(true)?;
            #[cfg(windows)]
            taskbar::configure(app.handle(), &window)?;
            let state = app.state::<WindowState>();
            if let Err(error) = app.global_shortcut().on_shortcut(
                "CommandOrControl+Shift+Space",
                |app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        if let Some(window) = app.get_webview_window("main") {
                            toggle_window(&window);
                        }
                    }
                },
            ) {
                *state.shortcut_error.lock().unwrap() = Some(error.to_string());
            }
            let show = MenuItem::with_id(app, "show", "Show / hide Defrag AI", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Defrag AI", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let mut tray = TrayIconBuilder::new()
                .tooltip("Defrag AI · Ctrl+Shift+Space")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            toggle_window(&window);
                        }
                    }
                    "quit" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.unminimize();
                            let _ = window.show();
                            let _ = window.set_focus();
                            let _ = window.emit("close-requested", ());
                        }
                    }
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            window.show()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
                let _ = window.emit("close-requested", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            quit_app,
            agent::agent_clock,
            agent::agent_javascript,
            agent::agent_host_info,
            host_runtime::host_runtimes,
            host_runtime::prepare_host_run,
            host_runtime::approve_host_run,
            host_runtime::host_permissions,
            host_runtime::set_host_permission,
            host_runtime::execute_host_run,
            host_runtime::cancel_host_run,
            desktop_files::desktop_directory,
            desktop_files::prepare_desktop_file,
            desktop_files::cancel_desktop_file,
            desktop_files::create_desktop_file,
            file_workspace::file_workspace_status,
            file_workspace::prepare_folder_access,
            file_workspace::grant_folder_access,
            file_workspace::revoke_folder_access,
            file_workspace::cancel_file_action,
            file_workspace::agent_file_read,
            file_workspace::agent_file_list,
            file_workspace::prepare_file_write,
            file_workspace::prepare_file_edit,
            file_workspace::apply_file_change,
            usage::usage_status,
            updates::updates_check,
            updates::updates_download,
            updates::updates_install,
            voice::voice_status,
            voice::voice_setup,
            voice::voice_transcribe,
            voice::voice_cancel,
            mcp::mcp_status,
            mcp::mcp_save,
            mcp::mcp_remove,
            mcp::mcp_connect,
            mcp::mcp_disconnect,
            mcp::mcp_revoke,
            mcp::mcp_prepare,
            mcp::mcp_cancel,
            mcp::mcp_call,
            memory::read_memory,
            memory::write_memory,
            usage::sync_usage,
            rag::rag_status,
            rag::rag_setup,
            rag::rag_import,
            rag::rag_document,
            rag::rag_reindex,
            rag::rag_delete,
            rag::rag_search,
            rag::rag_keyword_search,
            web::web_settings,
            web::save_web_settings,
            web::web_search,
            web::agent_weather,
            web::open_reference,
            ai::set_acceleration,
            protection_status,
            set_capture_protection,
            set_always_on_top,
            ai::engine_status,
            ai::start_engine,
            ai::chat,
            ai::pull_model,
            ai::delete_model,
            ai::cancel_request
        ])
        .build(tauri::generate_context!())
        .expect("Defrag AI could not start")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<mcp::Mcp>().shutdown();
                app.state::<voice::Voice>().shutdown();
                app.state::<host_runtime::HostRuntimes>().shutdown();
                app.state::<ai::Inference>().shutdown();
                app.state::<rag::Rag>().shutdown();
            }
        });
}
