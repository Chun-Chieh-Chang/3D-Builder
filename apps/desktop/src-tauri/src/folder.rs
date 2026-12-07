//! The folder of an opened file (ADR 0277). A web page reads only the file the user picked; an assembly or a drawing refers to files beside
//! it. The page posts the `File` it got from `<input type="file">`, and the shell answers with two real File System Access handles: the file
//! (read and write, to save in place) and the folder it is in (read; writing there still asks the user).
//!
//! The page cannot name a path: WebView2 gives one only for a `File` that is on the disk, which a script cannot make.

use std::path::Path;
use webview2_com::{take_pwstr, Microsoft::Web::WebView2::Win32::*, WebMessageReceivedEventHandler};
use windows_core::{Interface, HSTRING, IUnknown, PWSTR};

/// Starts every message of this exchange. The messages are strings: for any other kind, the handler wry registers before this one fails and
/// WebView2 does not call ours.
const PREFIX: &str = "3db-folder:";

/// Only the program's own pages are answered.
fn allowed_source(source: &str, development: bool) -> bool {
    source.starts_with("http://tauri.localhost/") || (development && source.starts_with("http://127.0.0.1:5391/"))
}

/// The folder of a file is handed out only for the documents that refer to other files, or are referred to by them.
fn folder_of(path: &Path) -> Option<&Path> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    if !["3dbx", "3dba", "3dbd"].contains(&extension.as_str()) || !path.is_absolute() {
        return None;
    }
    path.parent()
}

pub fn install(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    use tauri::Manager;
    let window = app.get_webview_window("main").ok_or("no main window")?;
    window.with_webview(|webview| {
        // without the handler the page's probe is not answered, and it opens files as the web version does
        if let Err(e) = unsafe { listen(webview) } {
            eprintln!("the folder of opened files is not available: {e}");
        }
    })?;
    Ok(())
}

unsafe fn listen(platform: tauri::webview::PlatformWebview) -> windows_core::Result<()> {
    let environment = platform.environment();
    let webview = platform.controller().CoreWebView2()?;
    let handler = WebMessageReceivedEventHandler::create(Box::new(move |webview, args| {
        let (Some(webview), Some(args)) = (webview, args) else { return Ok(()) };
        let mut source = PWSTR::null();
        args.Source(&mut source)?;
        let mut message = PWSTR::null();
        if args.TryGetWebMessageAsString(&mut message).is_err() {
            return Ok(());
        }
        let message = take_pwstr(message);
        let Some(id) = message.strip_prefix(PREFIX).and_then(|id| id.parse::<u32>().ok()) else { return Ok(()) };
        if !allowed_source(&take_pwstr(source), cfg!(debug_assertions)) {
            return Ok(());
        }
        if answer(&environment, &webview, &args, id).is_err() {
            let refusal = serde_json::json!({ "threeDbFolder": id, "ok": false }).to_string();
            webview.PostWebMessageAsJson(&HSTRING::from(refusal))?;
        }
        Ok(())
    }));
    let mut token = 0;
    webview.add_WebMessageReceived(&handler, &mut token)
}

/// A message with no file asks whether this WebView2 can do it; one with a file asks for the handles.
unsafe fn answer(
    environment: &ICoreWebView2Environment,
    webview: &ICoreWebView2,
    args: &ICoreWebView2WebMessageReceivedEventArgs,
    id: u32,
) -> windows_core::Result<()> {
    // all three interfaces are there from WebView2 1.0.2651 on
    let environment: ICoreWebView2Environment14 = environment.cast()?;
    let webview: ICoreWebView2_23 = webview.cast()?;
    let args: ICoreWebView2WebMessageReceivedEventArgs2 = args.cast()?;
    let reply = HSTRING::from(serde_json::json!({ "threeDbFolder": id, "ok": true }).to_string());

    let mut count = 0;
    let objects = args.AdditionalObjects().ok();
    if let Some(objects) = &objects {
        objects.Count(&mut count)?;
    }
    let Some(objects) = objects.filter(|_| count == 1) else {
        return webview.cast::<ICoreWebView2>()?.PostWebMessageAsJson(&reply);
    };

    let file: ICoreWebView2File = objects.GetValueAtIndex(0)?.cast()?;
    let mut path = PWSTR::null();
    file.Path(&mut path)?;
    let path = take_pwstr(path);
    let folder = folder_of(Path::new(&path)).filter(|_| Path::new(&path).is_file()).ok_or_else(windows_core::Error::empty)?;

    let folder = environment.CreateWebFileSystemDirectoryHandle(
        &HSTRING::from(folder.as_os_str()),
        COREWEBVIEW2_FILE_SYSTEM_HANDLE_PERMISSION_READ_ONLY,
    )?;
    let own = environment.CreateWebFileSystemFileHandle(&HSTRING::from(path.as_str()), COREWEBVIEW2_FILE_SYSTEM_HANDLE_PERMISSION_READ_WRITE)?;
    let mut items = [Some(folder.cast::<IUnknown>()?), Some(own.cast::<IUnknown>()?)];
    let mut collection = None;
    environment.CreateObjectCollection(2, items.as_mut_ptr(), &mut collection)?;
    let collection: ICoreWebView2ObjectCollectionView = collection.ok_or_else(windows_core::Error::empty)?.cast()?;
    webview.PostWebMessageAsJsonWithAdditionalObjects(&reply, &collection)
}

#[cfg(test)]
mod tests {
    use super::{allowed_source, folder_of};
    use std::path::Path;

    #[test]
    fn only_the_programs_own_pages_are_answered() {
        assert!(allowed_source("http://tauri.localhost/", false));
        assert!(allowed_source("http://127.0.0.1:5391/", true));
        assert!(!allowed_source("http://127.0.0.1:5391/", false));
        assert!(!allowed_source("http://tauri.localhost.example.com/", false));
        assert!(!allowed_source("https://example.com/", true));
    }

    #[test]
    fn a_folder_is_handed_out_only_for_the_programs_documents() {
        assert_eq!(folder_of(Path::new("D:\\專案\\圖.3DBD")), Some(Path::new("D:\\專案")));
        assert_eq!(folder_of(Path::new("C:\\a\\b.3dba")), Some(Path::new("C:\\a")));
        assert_eq!(folder_of(Path::new("C:\\a\\secret.txt")), None);
        assert_eq!(folder_of(Path::new("relative\\b.3dbx")), None);
        assert_eq!(folder_of(Path::new("")), None);
    }
}
