#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod assets;
mod desktop;
#[cfg(target_os = "macos")]
mod diagram_copy;
mod diagram_window;
mod export;
mod files;
mod folder;
mod library;
mod monitor;
mod operations;
mod pdf;
mod pdf_input;
mod system_recent;
mod update_package;
mod update_session;
mod updates;
mod workspace;

use files::Result;
#[cfg(target_os = "macos")]
mod mac_picker;
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::DialogExt;
use workspace::{focus, id, lock, send, Workspace};

fn label() -> String {
    format!("main-{}", id())
}

fn create(app: &AppHandle, name: &str) -> Result<()> {
    let builder = WebviewWindowBuilder::new(app, name, tauri::WebviewUrl::default())
        .title("MarkPulse")
        .inner_size(1050., 760.)
        .min_inner_size(490., 340.)
        .on_navigation(|url| {
            matches!(
                (url.scheme(), url.host_str()),
                ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
            ) || (cfg!(debug_assertions)
                && url.origin().ascii_serialization() == "http://localhost:1420")
        });
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(16., 21.));
    #[cfg(windows)]
    let builder = builder.decorations(false);
    builder.build().map_err(|e| e.to_string())?;
    recent(app, name);
    Ok(())
}

fn recent(app: &AppHandle, name: &str) {
    let state = app.state::<Workspace>();
    let mut order = lock(&state.recent);
    order.retain(|n| n != name);
    order.push(name.to_owned());
}

fn last(app: &AppHandle) -> Option<String> {
    lock(&app.state::<Workspace>().recent).last().cloned()
}

fn route(app: &AppHandle, target: Option<String>, paths: Vec<PathBuf>) {
    route_with(app, target, paths, None, None);
}
fn documents_changed(app: &AppHandle) {
    let _ = app.emit("documents-changed", ());
}
fn route_with(
    app: &AppHandle,
    target: Option<String>,
    paths: Vec<PathBuf>,
    position: Option<library::Position>,
    link: Option<(u64, String)>,
) {
    // Finder may send Opened before Tauri runs setup. Serialize the handoff with setup.
    let workspace = app.state::<Workspace>();
    let mut startup = lock(&workspace.startup);
    let Some(target) = target.or_else(|| last(app)) else {
        startup.extend(paths);
        return;
    };
    drop(startup);
    if paths.is_empty() {
        focus(app, &target);
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Workspace>();
        let mut active = target.clone();
        for path in paths {
            if !pdf_input::is_pdf(&path)
                && path
                    .metadata()
                    .is_ok_and(|m| m.is_file() && m.len() > 16 * 1024 * 1024)
                && !app
                    .dialog()
                    .message(format!(
                        "{} 超过 16 MiB，载入全文可能占用较多内存。继续打开？",
                        path.display()
                    ))
                    .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel)
                    .blocking_show()
            {
                continue;
            }
            let result = lock(&state.books).open(&target, &path);
            match result {
                Ok((owner, mut msg)) => {
                    if let Some(file) = msg["file"]["path"].as_str() {
                        let saved = library::opened(&app, PathBuf::from(file));
                        msg["position"] = json!(position.clone().or(saved));
                    }
                    if let Some((from, anchor)) = &link {
                        msg["anchor"] = json!(anchor);
                        msg["from"] = json!(from);
                    }
                    active = owner.clone();
                    send(&app, &owner, msg);
                }
                Err(error) => send(
                    &app,
                    &target,
                    json!({"type":"error","message":format!("{} · {}",path.display(),error)}),
                ),
            }
        }
        monitor::refresh(&app);
        documents_changed(&app);
        focus(&app, &active);
    });
}
fn arguments(args: impl Iterator<Item = String>, cwd: &Path) -> Vec<PathBuf> {
    args.skip(1)
        .filter(|arg| !arg.is_empty() && arg != "--" && !arg.starts_with("-psn_"))
        .map(|s| cwd.join(s))
        .collect()
}

#[tauri::command]
fn mail(window: WebviewWindow, state: State<Workspace>) -> Vec<Value> {
    lock(&state.inbox)
        .remove(window.label())
        .unwrap_or_default()
}

#[tauri::command]
async fn open_files(window: WebviewWindow) -> Result<()> {
    #[cfg(target_os = "macos")]
    let paths = mac_picker::pick(&window)?;
    #[cfg(not(target_os = "macos"))]
    let paths = {
        let mut dialog = window.dialog().file().set_parent(&window);
        for (title, extensions) in files::FILTERS {
            dialog = dialog.add_filter(*title, extensions);
        }
        dialog
            .blocking_pick_files()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|p| p.into_path().ok())
            .collect::<Vec<_>>()
    };
    if !paths.is_empty() {
        route(window.app_handle(), Some(window.label().into()), paths);
    }
    Ok(())
}

#[tauri::command]
fn draft(window: WebviewWindow, state: State<Workspace>) -> u64 {
    lock(&state.books).draft(window.label())
}

#[tauri::command]
async fn new_window(app: AppHandle) -> Result<()> {
    let name = label();
    send(&app, &name, json!({"type":"draft"}));
    create(&app, &name)
}

#[tauri::command]
async fn save(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    text: String,
    save_as: bool,
    overwrite: Option<String>,
) -> Result<Option<PathBuf>> {
    let original = lock(&state.books).editable_path(window.label(), key)?;
    let path = if let Some(old) = original.as_ref().filter(|_| !save_as) {
        old.clone()
    } else {
        let mut picker = window.dialog().file().set_parent(&window);
        if let Some(path) = &original {
            if let Some(dir) = path.parent() {
                picker = picker.set_directory(dir);
            }
            picker = picker.set_file_name(path.file_name().unwrap_or_default().to_string_lossy());
        } else {
            picker = picker.set_file_name("Untitled.md");
        }
        let Some(dest) = picker.blocking_save_file() else {
            return Ok(None);
        };
        dest.into_path().map_err(|e| e.to_string())?
    };
    let saved = lock(&state.books).save(window.label(), key, &path, &text, overwrite.as_deref())?;
    monitor::refresh(window.app_handle());
    if original.as_ref() != Some(&saved) {
        library::opened(window.app_handle(), saved.clone());
        documents_changed(window.app_handle());
    }
    Ok(Some(saved))
}

#[tauri::command]
fn close_tab(
    window: WebviewWindow,
    state: State<Workspace>,
    key: u64,
    position: Option<library::Position>,
) -> Result<()> {
    let mut books = lock(&state.books);
    let file = books.path(window.label(), key)?;
    books.close(window.label(), key)?;
    drop(books);
    if let Some(path) = file {
        let mut closed = lock(&state.closed);
        let stack = closed.entry(window.label().to_string()).or_default();
        library::remember(window.app_handle(), &path, position.clone());
        stack.push(library::Visit::new(path, position));
        if stack.len() > 30 {
            stack.remove(0);
        }
    }
    documents_changed(window.app_handle());
    monitor::refresh(window.app_handle());
    Ok(())
}

#[tauri::command]
fn reopen(window: WebviewWindow, state: State<Workspace>) -> Result<()> {
    let path = lock(&state.closed)
        .entry(window.label().to_string())
        .or_default()
        .pop()
        .ok_or("没有可恢复的文件")?;
    route_with(
        window.app_handle(),
        Some(window.label().into()),
        vec![path.path],
        path.position,
        None,
    );
    Ok(())
}

fn rollback(app: &AppHandle, to: &str) {
    let state = app.state::<Workspace>();
    let result = lock(&state.books).finish(to, false);
    if let Ok((from, key)) = result {
        lock(&state.inbox).remove(to);
        send(app, &from, json!({"type":"cancelMove","id":key}));
        if let Some(w) = app.get_webview_window(to) {
            let _ = w.destroy();
        }
        focus(app, &from);
    }
}

#[tauri::command]
async fn detach(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    snapshot: Value,
) -> Result<()> {
    let to = label();
    let app = window.app_handle().clone();
    lock(&state.books).begin(window.label(), key, &to)?;
    send(
        &app,
        &to,
        json!({"type":"receive","id":key,"snapshot":snapshot}),
    );
    if let Err(err) = create(&app, &to) {
        rollback(&app, &to);
        return Err(err);
    }
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(15));
        rollback(&app, &to);
    });
    Ok(())
}
#[tauri::command]
fn accept(window: WebviewWindow, state: State<Workspace>) -> Result<()> {
    let (from, key) = lock(&state.books).finish(window.label(), true)?;
    send(window.app_handle(), &from, json!({"type":"moved","id":key}));
    Ok(())
}

#[tauri::command]
async fn finish_window(window: WebviewWindow, quit: bool) -> Result<()> {
    let app = window.app_handle().clone();
    let other = app
        .webview_windows()
        .keys()
        .find(|k| k.starts_with("main-") && *k != window.label())
        .cloned();
    if other.is_none() {
        for (label, win) in app.webview_windows() {
            if label.starts_with("diagram-") {
                let _ = win.destroy();
            }
        }
    }
    window.destroy().map_err(|e| e.to_string())?;
    if let Some(name) = other.filter(|_| quit) {
        focus(&app, &name);
        send(&app, &name, json!({"type":"quit"}));
    }
    Ok(())
}

fn is_forbidden_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
        }
        std::net::IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_unique_local()
                || v6.is_unicast_link_local()
                || v6.is_multicast()
        }
    }
}

fn validate_remote_image_url(url: &str) -> Result<tauri::Url> {
    let parsed = tauri::Url::parse(url).map_err(|_| "远程图片地址无效。")?;
    if parsed.scheme() != "https" {
        return Err("仅允许加载 HTTPS 远程图片。".into());
    }
    let host = parsed.host_str().ok_or("远程图片缺少主机名。")?;
    let lower = host.trim_end_matches('.').to_ascii_lowercase();
    if lower.is_empty() || lower == "localhost" || lower.ends_with(".local") {
        return Err("已阻止访问本地或内网图片地址。".into());
    }
    let bare = lower.trim_start_matches('[').trim_end_matches(']');
    if let Ok(ip) = bare.parse::<std::net::IpAddr>() {
        if is_forbidden_ip(ip) {
            return Err("已阻止访问内网或回环地址图片。".into());
        }
    }
    Ok(parsed)
}

fn validate_image_payload(bytes: &[u8], maybe_svg: bool) -> Result<()> {
    if bytes.is_empty() || bytes.len() > 16 * 1024 * 1024 {
        return Err("图片为空或超过 16 MiB。".into());
    }
    if assets::format(bytes).is_ok() {
        return Ok(());
    }
    if maybe_svg && bytes.len() <= 4 * 1024 * 1024 {
        let text = std::str::from_utf8(bytes).map_err(|_| "SVG 编码无效。")?;
        if text.contains("<svg") && !text.to_ascii_lowercase().contains("<!doctype") {
            return Ok(());
        }
    }
    Err("响应内容不是受支持的安全图片格式。".into())
}

#[tauri::command]
async fn image_bytes(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    relative: String,
    allow_outside: Option<bool>,
) -> Result<tauri::ipc::Response> {
    let path = lock(&state.books)
        .editable_path(window.label(), key)?
        .ok_or("未保存的文档")?;
    let root = path.parent().ok_or("无效路径")?;
    let rel = Path::new(&relative);
    if rel.is_absolute()
        || rel.components().any(|c| {
            matches!(
                c,
                std::path::Component::Prefix(_) | std::path::Component::RootDir
            )
        })
    {
        return Err("不支持绝对路径图片".into());
    }
    let outside_allowed = allow_outside == Some(true);
    let ws_root = lock(&state.folders).get(window.label()).cloned();
    if !outside_allowed
        && ws_root.is_none()
        && rel
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("OUTSIDE_DIR:图片位于当前文档目录之外".into());
    }
    let path = dunce::canonicalize(root.join(rel)).map_err(|e| e.to_string())?;
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    let in_workspace = ws_root.as_ref().is_some_and(|r| path.starts_with(r));
    if !outside_allowed && !in_workspace && !path.starts_with(root) {
        return Err("OUTSIDE_DIR:图片位于当前文档目录之外".into());
    }
    if !path.is_file()
        || !matches!(
            ext.as_str(),
            "jpg" | "jpeg" | "png" | "webp" | "gif" | "avif" | "svg"
        )
        || path.metadata().map_err(|e| e.to_string())?.len() > 32 * 1024 * 1024
    {
        return Err("不支持的图片或图片过大".into());
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    if ext == "svg" {
        let text = std::str::from_utf8(&bytes).map_err(|_| "SVG 编码无效")?;
        if !rel
            .extension()
            .is_some_and(|v| v.eq_ignore_ascii_case("svg"))
            || bytes.len() > 4 * 1024 * 1024
            || !text.contains("<svg")
            || text.to_ascii_lowercase().contains("<!doctype")
        {
            return Err("不支持该 SVG 文件".into());
        }
    } else {
        assets::format(&bytes)?;
    }
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn remote_image_bytes(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    url: String,
) -> Result<tauri::ipc::Response> {
    let _ = lock(&state.books).editable_path(window.label(), key)?;
    let parsed = validate_remote_image_url(&url)?;
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 5 {
            return attempt.error("重定向次数过多");
        }
        match validate_remote_image_url(attempt.url().as_str()) {
            Ok(_) => attempt.follow(),
            Err(err) => attempt.error(err),
        }
    });
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(policy)
        .build()
        .map_err(|e| e.to_string())?;
    let mut response = client
        .get(parsed.as_str())
        .header(reqwest::header::USER_AGENT, "MarkPulse/0.2")
        .send()
        .await
        .map_err(|e| format!("无法加载远程图片：{e}"))?;
    if !response.status().is_success() {
        return Err(format!("远程图片返回 HTTP {}", response.status()));
    }
    if response
        .content_length()
        .is_some_and(|len| len > 16 * 1024 * 1024)
    {
        return Err("远程图片超过 16 MiB。".into());
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    let maybe_svg =
        content_type.contains("image/svg") || parsed.path().to_ascii_lowercase().ends_with(".svg");
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if bytes.len() + chunk.len() > 16 * 1024 * 1024 {
            return Err("远程图片超过 16 MiB。".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    validate_image_payload(&bytes, maybe_svg)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(target_os = "macos")]
fn menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, MenuItem, SubmenuBuilder};
    let main = SubmenuBuilder::new(app, "MarkPulse")
        .about(None)
        .text("updates", "检查更新…")
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(&MenuItem::with_id(
            app,
            "quit",
            "退出 MarkPulse",
            true,
            Some("Cmd+Q"),
        )?)
        .build()?;
    let mut file = SubmenuBuilder::new(app, "文件");
    for (id, title, shortcut) in [
        ("draft", "新建", "Cmd+N"),
        ("window", "新建窗口", "Cmd+Shift+N"),
        ("openFile", "打开…", "Cmd+O"),
        ("openFolder", "打开文件夹…", "Cmd+Alt+O"),
        ("save", "保存", "Cmd+S"),
        ("saveAs", "另存为…", "Cmd+Shift+S"),
        ("close", "关闭标签", "Cmd+W"),
    ] {
        file = file.item(&MenuItem::with_id(app, id, title, true, Some(shortcut))?);
    }
    file = file
        .separator()
        .item(&MenuItem::with_id(
            app,
            "recent",
            "最近阅读…",
            true,
            Some("Cmd+Shift+H"),
        )?)
        .text("rename", "重命名…")
        .text("reveal", "在 Finder 中显示")
        .text("copyPath", "复制文件路径")
        .separator()
        .text("html", "导出 HTML…")
        .text("pdf", "导出 PDF…");
    let edit = SubmenuBuilder::new(app, "编辑")
        .text("find", "查找…")
        .text("replace", "查找与替换…")
        .separator()
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let display = SubmenuBuilder::new(app, "显示")
        .text("read", "阅读")
        .text("edit", "编辑")
        .text("split", "双栏分屏")
        .text("sidebar", "工作区侧栏")
        .text("outline", "文档大纲")
        .text("focusMode", "专注阅读")
        .separator()
        .text("larger", "放大")
        .text("smaller", "缩小")
        .text("reset", "实际大小")
        .text("gallery", "外观与排版…")
        .build()?;
    let window = SubmenuBuilder::new(app, "窗口")
        .minimize()
        .maximize()
        .fullscreen()
        .build()?;
    app.set_menu(
        MenuBuilder::new(app)
            .item(&main)
            .item(&file.build()?)
            .item(&edit)
            .item(&display)
            .item(&window)
            .build()?,
    )?;
    app.on_menu_event(|app, event| {
        if let Some(name) = last(app) {
            if event.id().as_ref().starts_with("mp-") || desktop::is_recording(app, &name) {
                return;
            }
            if let Some(chart) = app
                .webview_windows()
                .values()
                .find(|w| w.label().starts_with("diagram-") && w.is_focused().unwrap_or(false))
            {
                match event.id().as_ref() {
                    "close" => {
                        let _ = chart.close();
                        return;
                    }
                    "larger" | "smaller" | "reset" | "find" => {
                        let _ = chart.emit("diagram-key", event.id().as_ref());
                        return;
                    }
                    "save" | "saveAs" | "edit" | "read" | "rename" | "replace" | "split"
                    | "html" | "pdf" => return,
                    _ => {}
                }
            }
            if event.id().as_ref() == "quit" {
                focus(app, &name);
            }
            send(app, &name, json!({"type":event.id().as_ref()}));
        }
    });
    Ok(())
}

fn main() {
    #[cfg(windows)]
    system_recent::set_id();
    pdf::install(tauri::Builder::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            route(app, None, arguments(args.into_iter(), Path::new(&cwd)));
        }))
        .manage(Workspace::default())
        .manage(diagram_window::Pending::default())
        .manage(desktop::Desktop::default())
        .manage(monitor::Monitor::default())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, key, event| desktop::shortcut_event(app, key, event.state))
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            mail,
            library::documents,
            library::focus_document,
            library::recents,
            updates::check_updates,
            updates::update_action,
            updates::install_update,
            update_session::update_response,
            updates::update_settings,
            library::visit_tab,
            library::missing_recents,
            library::open_recent,
            library::remember_view,
            library::change_recents,
            library::open_link,
            pdf_input::pdf_bytes,
            export::export_document,
            export::export_diagram,
            #[cfg(target_os = "macos")]
            export::copy_diagram,
            diagram_window::open_diagram,
            diagram_window::take_diagram,
            operations::reveal_file,
            operations::rename_file,
            open_files,
            folder::pick_folder,
            folder::open_folder_for_tab,
            folder::close_folder,
            folder::folder_children,
            folder::folder_refresh,
            folder::open_workspace_file,
            folder::folder_create,
            folder::folder_rename,
            folder::folder_trash,
            folder::reveal_path,
            folder::search_workspace,
            draft,
            new_window,
            save,
            close_tab,
            detach,
            accept,
            finish_window,
            image_bytes,
            remote_image_bytes,
            assets::insert_image,
            assets::paste_image,
            monitor::disk_change,
            monitor::reload_file,
            reopen,
            desktop::preferences,
            desktop::update_preferences,
            desktop::probe_key,
            desktop::recording
        ])
        .setup(|app| {
            library::init(app.handle());
            updates::init(app.handle());
            #[cfg(target_os = "macos")]
            menu(app)?;
            monitor::start(app.handle());
            if let Err(error) = desktop::setup(app.handle()) {
                eprintln!("托盘初始化失败: {error}");
            }
            let name = label();
            create(app.handle(), &name)?;
            let mut args = std::mem::take(&mut *lock(&app.state::<Workspace>().startup));
            args.extend(arguments(std::env::args(), &std::env::current_dir()?));
            update_session::restore(app.handle(), &name, &mut args);
            if !args.is_empty() {
                route(app.handle(), Some(name), args);
            }
            Ok(())
        })
        .on_window_event(|win, event| {
            let app = win.app_handle();
            let name = win.label();
            if name.starts_with("diagram-") && matches!(event, WindowEvent::Destroyed) {
                lock(&app.state::<diagram_window::Pending>()).remove(name);
            }
            if !name.starts_with("main-") {
                return;
            }
            match event {
                WindowEvent::Focused(true) => recent(app, name),
                WindowEvent::Focused(false) => desktop::end_recording(app, name),
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    let desktop = app.state::<desktop::Desktop>();
                    use std::sync::atomic::Ordering;
                    if desktop.tray.load(Ordering::Relaxed) && desktop.hide.load(Ordering::Relaxed)
                    {
                        let _ = win.hide();
                    } else {
                        send(app, name, json!({"type":"closeWindow"}));
                    }
                }
                WindowEvent::Destroyed => {
                    let state = app.state::<Workspace>();
                    lock(&state.recent).retain(|v| v != name);
                    lock(&state.inbox).remove(name);
                    rollback(app, name);
                    lock(&state.books).remove_window(name);
                    lock(&state.folders).remove(name);
                    lock(&state.images).retain(|(owner, _), _| owner != name);
                    lock(&state.closed).remove(name);
                    documents_changed(app);
                    desktop::end_recording(app, name);
                    monitor::refresh(app);
                }
                WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, position }) => {
                    let (images, files): (Vec<_>, Vec<_>) =
                        paths.iter().cloned().partition(|p| assets::is_image(p));
                    if !images.is_empty() {
                        let state = app.state::<Workspace>();
                        let mut pending = lock(&state.images);
                        pending.retain(|(owner, _), _| owner != name);
                        let ids: Vec<_> = images
                            .into_iter()
                            .map(|p| {
                                let key = id();
                                pending.insert((name.into(), key), p);
                                key
                            })
                            .collect();
                        send(
                            app,
                            name,
                            json!({"type":"drop","ids":ids,"x":position.x,"y":position.y}),
                        );
                    }
                    if !files.is_empty() {
                        route(app, Some(name.into()), files);
                    }
                }
                _ => (),
            }
        })
        .build(tauri::generate_context!())
        .expect("MarkPulse startup failed")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => route(
                app,
                None,
                urls.into_iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .collect(),
            ),
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => {
                if let Some(name) = last(app) {
                    focus(app, &name);
                }
            }
            RunEvent::ExitRequested { api, code, .. } => {
                if updates::installing(app) {
                    if code.is_none() {
                        api.prevent_exit();
                    }
                    return;
                }
                if let Some(name) = last(app) {
                    api.prevent_exit();
                    send(app, &name, json!({"type":"quit"}));
                }
            }
            _ => (),
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn forwarded_paths_use_launch_directory_and_keep_spaces() {
        let base = Path::new("notes");
        let args = [
            "markpulse.exe",
            "中文 #1.md",
            "b.markdown",
            "c.MDOWN",
            "d.mkd",
            "other.txt",
            ".env",
            "LICENSE",
            "unknown.any",
            "main.rs",
            "--",
        ];
        let result = arguments(args.into_iter().map(String::from), base);
        assert_eq!(result.len(), 9);
        assert_eq!(result[5], base.join(".env"));
        assert_eq!(result[0], base.join("中文 #1.md"));
    }

    #[test]
    fn remote_image_validation_blocks_insecure_and_private_targets() {
        assert!(validate_remote_image_url("https://example.com/a.png").is_ok());
        for bad in [
            "http://example.com/a.png",
            "file:///etc/passwd",
            "https://localhost/a.png",
            "https://127.0.0.1/a.png",
            "https://10.0.0.1/a.png",
            "https://192.168.1.2/a.png",
            "https://[::1]/a.png",
            "https://foo.local/a.png",
        ] {
            assert!(
                validate_remote_image_url(bad).is_err(),
                "expected err for {bad}"
            );
        }
        assert!(validate_image_payload(include_bytes!("../icons/32x32.png"), false).is_ok());
        assert!(
            validate_image_payload(b"<svg xmlns='http://www.w3.org/2000/svg'></svg>", true).is_ok()
        );
        assert!(validate_image_payload(b"<!DOCTYPE svg><svg></svg>", true).is_err());
        assert!(validate_image_payload(b"<html>not image</html>", true).is_err());
    }
}
