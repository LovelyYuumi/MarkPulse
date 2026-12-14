//! Only update the app's native list when the user has opted in.
use std::path::PathBuf;
use tauri::AppHandle;

pub fn publish(app: &AppHandle, paths: Vec<PathBuf>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if !apply(paths) {
            use tauri::Emitter;
            let _ = handle.emit("system-history-error", ());
        }
    });
}

#[cfg(target_os = "macos")]
fn apply(paths: Vec<PathBuf>) -> bool {
    use objc2::MainThreadMarker;
    use objc2_app_kit::NSDocumentController;
    use objc2_foundation::NSURL;
    let Some(mtm) = MainThreadMarker::new() else {
        return false;
    };
    let controller = NSDocumentController::sharedDocumentController(mtm);
    // AppKit has no per-URL removal API. Rebuild only MarkPulse's document list.
    unsafe { controller.clearRecentDocuments(None) };
    for path in paths.iter().rev() {
        if let Some(url) = NSURL::from_file_path(path) {
            controller.noteNewRecentDocumentURL(&url);
        }
    }
    true
}

#[cfg(windows)]
pub fn set_id() {
    use windows::{core::w, Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID};
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(w!("io.github.lovelyyuumi.markpulse"));
    }
}

#[cfg(windows)]
fn apply(paths: Vec<PathBuf>) -> bool {
    use windows::{
        core::{w, Interface, HSTRING},
        Win32::{
            Storage::EnhancedStorage::PKEY_Title,
            System::Com::{CoCreateInstance, StructuredStorage::PROPVARIANT, CLSCTX_INPROC_SERVER},
            UI::Shell::{
                Common::{IObjectArray, IObjectCollection},
                DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW,
                PropertiesSystem::IPropertyStore,
                ShellLink,
            },
        },
    };
    // The window thread owns the COM apartment. Shell links always run this executable,
    // even when the file's default handler is another application.
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let result = (|| -> windows::core::Result<()> {
        let app_id = w!("io.github.lovelyyuumi.markpulse");
        unsafe {
            let list: ICustomDestinationList =
                CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
            list.SetAppID(app_id)?;
            if paths.is_empty() {
                return list.DeleteList(app_id);
            }
            let items: IObjectCollection =
                CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
            for path in paths {
                let Some(name) = path.file_name() else {
                    continue;
                };
                if !path.is_absolute() || path.to_string_lossy().contains(['"', '\0']) {
                    continue;
                }
                let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                link.SetPath(&HSTRING::from(exe.as_os_str()))?;
                link.SetArguments(&HSTRING::from(format!("\"{}\"", path.display())))?;
                link.SetDescription(&HSTRING::from(path.as_os_str()))?;
                let props: IPropertyStore = link.cast()?;
                props.SetValue(
                    &PKEY_Title,
                    &PROPVARIANT::from(name.to_string_lossy().as_ref()),
                )?;
                props.Commit()?;
                items.AddObject(&link)?;
            }
            let mut slots = 0;
            let _removed: IObjectArray = list.BeginList(&mut slots)?;
            if let Err(e) = list.AddUserTasks(&items).and_then(|_| list.CommitList()) {
                let _ = list.AbortList();
                return Err(e);
            }
            Ok(())
        }
    })();
    result.is_ok()
}

#[cfg(not(any(windows, target_os = "macos")))]
fn apply(_: Vec<PathBuf>) -> bool {
    true
}
