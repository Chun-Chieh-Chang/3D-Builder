//! The keyboard after a file dialog. When the system's file dialog closes, Windows gives the focus to the program's outer window and not to
//! the web view in it, so the page gets no key until it is clicked, and it cannot take the focus itself. The page asks for it here
//! (apps/web/src/desktopFocus.ts).

/// Moves the keyboard from the outer window to the page. Anywhere else it is left alone: with another program, a dialog that is still open,
/// or a question of the web view itself. A command that is not async runs on the thread of the window, whose focus `GetFocus` gives.
#[tauri::command]
pub fn focus_page(webview: tauri::Webview) -> bool {
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        extern "system" {
            fn GetFocus() -> *mut core::ffi::c_void;
        }
        let Ok(outer) = webview.window().hwnd() else { return false };
        // SAFETY: takes nothing and only reads which window of this thread has the focus
        if unsafe { GetFocus() } != outer.0 {
            return false;
        }
    }
    webview.set_focus().is_ok()
}
