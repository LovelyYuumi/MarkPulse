//! Run the bundled UI against a local test fixture, without tray/shortcut registration.
#[cfg(target_os = "macos")]
#[path = "../src/diagram_copy.rs"]
mod diagram_copy;
#[path = "../src/diagram_window.rs"]
mod diagram_window;
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::{Manager, WebviewWindowBuilder};

#[tauri::command]
fn preferences() -> Value {
    json!({})
}

#[tauri::command]
fn recents() -> Value {
    json!({"enabled":false,"items":[]})
}
#[tauri::command]
fn documents() -> Value {
    json!([])
}

#[tauri::command]
fn mail() -> Value {
    let mut text = if std::env::args().nth(1).as_deref() == Some("--diagram-perf") {
        let mut doc = String::from("# Performance\n\n");
        for i in 0..36 {
            doc.push_str(&format!("## Journey {i}\n\n```mermaid\nflowchart LR\n A[起点 {i}] --> B[海风] --> C{{换乘}}\n C -->|是| D[湖水] --> E[绿地] --> F[终点]\n C -->|否| H[古镇] --> G[公园] --> F\n```\n\n"));
        }
        doc
    } else {
        std::fs::read_to_string(std::env::args_os().nth(1).unwrap()).unwrap()
    };
    if std::env::args().nth(2).as_deref() == Some("--diagrams") {
        text.push_str("\n\n```mermaid\nflowchart TD\nA[Unclosed\n```\n\n![Logo](mark.png)\n");
    }
    json!([{"type":"open", "id":1, "file":{"path":"sample.md","text":text}}])
}

#[tauri::command]
fn export_diagram(format: String, data: String) -> Result<String, String> {
    match format.as_str() {
        "svg"
            if data.starts_with("<svg") && data.contains("viewBox") && data.ends_with("</svg>") =>
        {
            Ok(format)
        }
        "png" if data.starts_with("iVBORw0KGgo") && data.len() > 3000 => Ok(format),
        _ => Err("Unexpected diagram payload".into()),
    }
}
#[cfg(target_os = "macos")]
#[tauri::command]
fn copy_diagram(data: String) -> Result<(), String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypePNG};
    let bytes = STANDARD.decode(data).map_err(|e| e.to_string())?;
    if !bytes.starts_with(b"\x89PNG") {
        return Err("Expected PNG".into());
    }
    let board = NSPasteboard::pasteboardWithUniqueName();
    diagram_copy::write(&board, &bytes)?;
    let saved = board
        .dataForType(unsafe { NSPasteboardTypePNG })
        .ok_or("No image")?;
    if saved.to_vec() != bytes {
        return Err("Pasteboard mismatch".into());
    }
    board.clearContents();
    Ok(())
}

#[tauri::command]
fn chart_ready(app: tauri::AppHandle) -> bool {
    app.webview_windows()
        .iter()
        .any(|(id, w)| id.starts_with("diagram-") && w.title().is_ok_and(|s| s.starts_with("1 · ")))
}
#[tauri::command]
fn image_bytes(relative: String) -> Result<tauri::ipc::Response, String> {
    if relative == "mark.png" {
        return Ok(tauri::ipc::Response::new(
            include_bytes!("../icons/128x128.png").to_vec(),
        ));
    }
    if relative != "travel.svg" {
        return Err("Unexpected fixture".into());
    }
    Ok(tauri::ipc::Response::new(
        include_bytes!("../../tests/fixtures/travel.svg").to_vec(),
    ))
}
#[tauri::command]
fn update_preferences(app: tauri::AppHandle, patch: Value) -> Value {
    use tauri::Emitter;
    app.emit("preferences", &patch).unwrap();
    patch
}

#[tauri::command]
fn measured(app: tauri::AppHandle, data: Value) {
    println!(
        "{}",
        json!({"elapsed":app.state::<Instant>().elapsed().as_millis(),"data":data})
    );
    app.exit(i32::from(data.get("error").is_some()));
}

fn main() {
    let start = Instant::now();
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(45));
        std::process::exit(2);
    });
    tauri::Builder::default()
        .manage(start)
        .manage(diagram_window::Pending::default())
        .invoke_handler(tauri::generate_handler![
            mail,
            preferences,
            measured,
            recents,
            documents,
            export_diagram,
            #[cfg(target_os = "macos")]
            copy_diagram,
            diagram_window::open_diagram,
            diagram_window::take_diagram,
            chart_ready,
            image_bytes,
            update_preferences
        ])
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main-bench", tauri::WebviewUrl::default())
                .inner_size(1050., 760.)
                .title("MarkPulse · Performance")
                .initialization_script(
                    if std::env::args().nth(1).as_deref() == Some("--diagram-perf") {
                        include_str!("diagram_perf.js")
                    } else if std::env::args().nth(2).as_deref() == Some("--diagrams") {
                        include_str!("diagram_smoke.js")
                    } else if std::env::args().nth(2).as_deref() == Some("--find") {
                        include_str!("find_smoke.js")
                    } else {
                        include_str!("reader_bench.js")
                    },
                )
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap();
}
