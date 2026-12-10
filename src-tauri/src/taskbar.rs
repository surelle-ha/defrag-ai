//! Give Windows a large taskbar icon, separately from Tauri's small window icon.
//! The HICON must stay alive as long as the native window uses it.
#[cfg(debug_assertions)]
use std::path::PathBuf;
use std::{io, os::windows::ffi::OsStrExt};
use tauri::{AppHandle, Manager, WebviewWindow};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    DestroyIcon, LoadImageW, SendMessageW, ICON_BIG, IMAGE_ICON, LR_DEFAULTSIZE, LR_LOADFROMFILE,
    WM_SETICON,
};

struct TaskbarIcon(isize);
impl Drop for TaskbarIcon {
    fn drop(&mut self) {
        unsafe {
            DestroyIcon(self.0 as _);
        }
    }
}

pub fn configure(
    app: &AppHandle,
    window: &WebviewWindow,
) -> Result<(), Box<dyn std::error::Error>> {
    #[cfg(debug_assertions)]
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("icons/icon.ico");
    #[cfg(not(debug_assertions))]
    let path = app
        .path()
        .resource_dir()?
        .join("taskbar/defrag-portrait.ico");
    let path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let icon = unsafe {
        LoadImageW(
            std::ptr::null_mut(),
            path.as_ptr(),
            IMAGE_ICON,
            0,
            0,
            LR_LOADFROMFILE | LR_DEFAULTSIZE,
        )
    };
    if icon.is_null() {
        return Err(io::Error::last_os_error().into());
    }
    let hwnd = window.hwnd()?;
    unsafe {
        SendMessageW(hwnd.0 as _, WM_SETICON, ICON_BIG as usize, icon as isize);
    }
    app.manage(TaskbarIcon(icon as isize));
    Ok(())
}
