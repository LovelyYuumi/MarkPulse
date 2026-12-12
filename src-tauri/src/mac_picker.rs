// The default macOS open dialog merges all filters, including "*", into one list.
use crate::files::{Result, FILTERS};
use objc2::rc::Retained;
use objc2::runtime::{NSObject, NSObjectProtocol};
use objc2::{define_class, msg_send, sel, DefinedClass, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSModalResponseOK, NSOpenPanel, NSPopUpButton};
use objc2_foundation::{NSArray, NSString};
use std::path::PathBuf;

define_class!(
    #[unsafe(super = NSObject)]
    #[thread_kind = MainThreadOnly]
    #[ivars = Retained<NSOpenPanel>]
    struct MarkPulseFilter;

    unsafe impl NSObjectProtocol for MarkPulseFilter {}

    impl MarkPulseFilter {
        #[unsafe(method(selectFormat:))]
        fn select(&self, menu: &NSPopUpButton) {
            let Some((_, extensions)) = FILTERS.get(menu.indexOfSelectedItem() as usize) else { return };
            let all = *extensions == ["*"];
            let types = extensions.iter().map(|s| NSString::from_str(s)).collect::<Vec<_>>();
            let panel = self.ivars();
            // Extension-based filtering also works for extensions without a registered UTI.
            #[allow(deprecated)]
            panel.setAllowedFileTypes((!all).then_some(&NSArray::from_retained_slice(&types)));
            panel.setShowsHiddenFiles(all);
        }
    }
);

fn show(mtm: MainThreadMarker) -> Vec<PathBuf> {
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setAllowsMultipleSelection(true);
    panel.setCanChooseDirectories(false);
    let menu = NSPopUpButton::new(mtm);
    for (name, _) in FILTERS {
        menu.addItemWithTitle(&NSString::from_str(name));
    }
    menu.sizeToFit();
    let handler = MarkPulseFilter::alloc(mtm).set_ivars(panel.clone());
    // NSControl keeps a weak target. The local retained value lives through runModal.
    let handler: Retained<MarkPulseFilter> = unsafe { msg_send![super(handler), init] };
    unsafe {
        menu.setTarget(Some(&handler));
        menu.setAction(Some(sel!(selectFormat:)));
    }
    menu.selectItemAtIndex(0);
    handler.select(sel!(selectFormat:), &menu);
    panel.setAccessoryView(Some(&menu));
    panel.setAccessoryViewDisclosed(true);
    if panel.runModal() != NSModalResponseOK {
        return vec![];
    }
    panel
        .URLs()
        .iter()
        .filter_map(|url| url.to_file_path())
        .collect()
}

pub fn pick(window: &tauri::WebviewWindow) -> Result<Vec<PathBuf>> {
    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let _ = tx.send(show(MainThreadMarker::new().expect("AppKit main thread")));
        })
        .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())
}
