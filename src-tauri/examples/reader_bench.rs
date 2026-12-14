//! Run the bundled UI against a local test fixture, without tray/shortcut registration.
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
    let text = std::fs::read_to_string(std::env::args_os().nth(1).unwrap()).unwrap();
    json!([{"type":"open", "id":1, "file":{"path":"sample.md","text":text}}])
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
        .invoke_handler(tauri::generate_handler![
            mail,
            preferences,
            measured,
            recents,
            documents
        ])
        .setup(|app| {
            WebviewWindowBuilder::new(app, "main-bench", tauri::WebviewUrl::default())
                .inner_size(1050., 760.)
                .title("MarkPulse · Performance")
                .initialization_script(include_str!("reader_bench.js"))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap();
}
