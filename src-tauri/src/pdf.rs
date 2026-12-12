use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::{webview::PageLoadEvent, AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

type Result<T> = std::result::Result<T, String>;
#[derive(Default)]
pub struct PrintPages(Mutex<HashMap<String, Vec<u8>>>);

const SCHEME: &str = "mpprint";
#[cfg(windows)]
const URL: &str = "http://mpprint.localhost/";
#[cfg(not(windows))]
const URL: &str = "mpprint://localhost/";

pub fn install(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    const POLICY: &str = concat!(
        "default-src 'none'; style-src 'unsafe-inline'; img-src data:; ",
        "font-src data:; base-uri 'none'; form-action 'none'"
    );
    builder
        .manage(PrintPages::default())
        .register_uri_scheme_protocol(SCHEME, |ctx, req| {
            let pages = ctx.app_handle().state::<PrintPages>();
            let document = if req.uri().path() == "/" {
                pages.0.lock().unwrap().remove(ctx.webview_label())
            } else {
                None
            };
            tauri::http::Response::builder()
                .status(if document.is_some() { 200 } else { 404 })
                .header("Content-Type", "text/html; charset=utf-8")
                .header("Cache-Control", "no-store")
                .header("Content-Security-Policy", POLICY)
                .body(document.unwrap_or_default())
                .unwrap()
        })
}

// Called from a worker, never while holding the document registry lock.
pub fn print(app: &AppHandle, html: String, output: &Path) -> Result<()> {
    static JOB: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    let label = format!(
        "print-{}",
        JOB.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
    );
    let pages = app.state::<PrintPages>();
    let (tx, rx) = mpsc::channel();
    let target = output.to_path_buf();
    let ready = std::sync::atomic::AtomicBool::new(false);
    pages
        .0
        .lock()
        .unwrap()
        .insert(label.clone(), html.into_bytes());
    let job = WebviewWindowBuilder::new(
        app,
        &label,
        WebviewUrl::CustomProtocol(URL.parse().unwrap()),
    )
    .inner_size(794., 1123.)
    .visible(false)
    .focused(false)
    .skip_taskbar(true)
    .on_navigation(|url| url.as_str() == URL)
    .on_page_load(move |window, page| {
        if page.event() != PageLoadEvent::Finished
            || page.url().as_str() != URL
            || ready.swap(true, std::sync::atomic::Ordering::Relaxed)
        {
            return;
        }
        let done = tx.clone();
        let path = target.clone();
        if let Err(e) = window.with_webview(move |view| print_native(view, path, done)) {
            let _ = tx.send(Err(e.to_string()));
        }
    })
    .build();
    let result = match job {
        Ok(window) => {
            let status = rx
                .recv_timeout(Duration::from_secs(90))
                .unwrap_or_else(|_| Err("打印引擎未及时响应，请重试。".into()));
            let _ = window.destroy();
            status
        }
        Err(e) => Err(e.to_string()),
    };
    pages.0.lock().unwrap().remove(&label);
    result
}

#[cfg(target_os = "macos")]
fn print_native(
    view: tauri::webview::PlatformWebview,
    path: PathBuf,
    tx: mpsc::Sender<Result<()>>,
) {
    use objc2_app_kit::{
        NSPrintInfo, NSPrintJobSavingURL, NSPrintSaveJob, NSPrintingPaginationMode,
    };
    use objc2_foundation::{NSSize, NSURL};
    use objc2_web_kit::WKWebView;
    let Some(url) = NSURL::from_file_path(path) else {
        let _ = tx.send(Err("无效的 PDF 路径".into()));
        return;
    };
    // with_webview runs on the AppKit thread. Use an isolated print job, never
    // mutate the user's shared print settings or send data to a printer.
    use objc2::{
        define_class, msg_send, rc::Retained, runtime::NSObject, sel, DefinedClass,
        MainThreadMarker, MainThreadOnly,
    };
    use objc2_app_kit::NSPrintOperation;
    define_class!(
        #[unsafe(super = NSObject)]
        #[thread_kind = MainThreadOnly]
        #[ivars = mpsc::Sender<Result<()>>]
        struct MarkPulsePrintDelegate;
        impl MarkPulsePrintDelegate {
            #[unsafe(method(printOperationDidRun:success:contextInfo:))]
            fn did_run(&self, _op: &NSPrintOperation, success: bool, context: *mut std::ffi::c_void) {
                let result = if success { Ok(()) } else { Err("macOS 无法生成 PDF。".into()) };
                let _ = self.ivars().send(result);
                unsafe { drop(Retained::from_raw(context.cast::<Self>())); }
            }
        }
    );
    unsafe {
        let web = &*view.inner().cast::<WKWebView>();
        let info = NSPrintInfo::new();
        info.setPaperSize(NSSize::new(595.28, 841.89));
        info.setTopMargin(42.);
        info.setBottomMargin(42.);
        info.setLeftMargin(42.);
        info.setRightMargin(42.);
        info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
        info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
        info.setJobDisposition(NSPrintSaveJob);
        info.dictionary().insert(NSPrintJobSavingURL, &*url);
        let op = web.printOperationWithPrintInfo(&info);
        if let Some(print_view) = op.view() {
            print_view.setFrameSize(NSSize::new(511.28, 757.89));
        }
        op.setCanSpawnSeparateThread(true);
        op.setShowsPrintPanel(false);
        op.setShowsProgressPanel(false);
        let delegate =
            MarkPulsePrintDelegate::alloc(MainThreadMarker::new().unwrap()).set_ivars(tx);
        let delegate: Retained<MarkPulsePrintDelegate> = msg_send![super(delegate), init];
        // NSPrintOperation does not retain the delegate. Its completion callback releases this reference.
        let context = Retained::into_raw(delegate.clone()).cast();
        op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            &*view.ns_window().cast(),
            Some(&delegate),
            Some(sel!(printOperationDidRun:success:contextInfo:)),
            context,
        );
    }
}

#[cfg(windows)]
fn print_native(
    view: tauri::webview::PlatformWebview,
    path: PathBuf,
    tx: mpsc::Sender<Result<()>>,
) {
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::ICoreWebView2_7, PrintToPdfCompletedHandler,
    };
    use windows::core::{Interface, HSTRING};
    let done = tx.clone();
    let handler = PrintToPdfCompletedHandler::create(Box::new(move |status, ok| {
        let _ = done.send(status.map_err(|e| e.to_string()).and_then(|()| {
            if ok {
                Ok(())
            } else {
                Err("WebView2 无法生成 PDF。".into())
            }
        }));
        Ok(())
    }));
    let result = unsafe {
        view.controller()
            .CoreWebView2()
            .and_then(|web| web.cast::<ICoreWebView2_7>())
            .and_then(|web| web.PrintToPdf(&HSTRING::from(path.as_os_str()), None, &handler))
    };
    if let Err(err) = result {
        let _ = tx.send(Err(err.to_string()));
    }
}
