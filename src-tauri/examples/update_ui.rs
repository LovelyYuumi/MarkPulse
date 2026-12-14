//! Exercises the production all-window guard in two native WebViews. Mock only the
//! release service / installer. Uses temporary files and an isolated app identifier.
#![allow(dead_code)]
#[path = "../src/files.rs"]
mod files;
#[path = "../src/operations.rs"]
mod operations;
#[path = "../src/pdf_input.rs"]
mod pdf_input;
#[path = "../src/update_session.rs"]
mod update_session;
#[path = "../src/workspace.rs"]
mod workspace;
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow, WebviewWindowBuilder};
use workspace::{lock, Workspace};

mod library {
    pub type Position = serde_json::Value;
    pub struct Visit {
        pub path: std::path::PathBuf,
    }
    pub fn history_enabled(_: &tauri::AppHandle) -> bool {
        true
    }
    pub fn renamed(_: &tauri::AppHandle, _: &std::path::Path, _: &std::path::Path) {}
}
mod monitor {
    pub fn refresh(_: &tauri::AppHandle) {}
}
fn documents_changed(_: &AppHandle) {}
fn label() -> String {
    "main-restored".to_owned()
}
fn create(_: &AppHandle, _: &str) -> files::Result<()> {
    Err("not used".into())
}

#[tauri::command]
fn mail(window: WebviewWindow, state: State<Workspace>) -> Vec<Value> {
    lock(&state.inbox)
        .remove(window.label())
        .unwrap_or_default()
}
#[tauri::command]
fn preferences() -> Value {
    json!({})
}
#[tauri::command]
fn recents() -> Value {
    json!({"enabled":true,"items":[]})
}
#[tauri::command]
fn documents() -> Value {
    json!([])
}
#[tauri::command]
fn disk_change() -> Value {
    Value::Null
}
#[tauri::command]
fn update_settings() -> Value {
    json!({"automatic":false,"background":false,"checked":0,"skipped":""})
}
#[tauri::command]
async fn update_action(app: AppHandle, action: String) -> Value {
    let state = app.state::<Mutex<Value>>();
    let (data, slow) = {
        let mut s = lock(&state);
        let slow = action == "download" && s["phase"] == "failed";
        match action.as_str() {
            "download" => {
                s["phase"] = json!("downloading");
                s["bytes"] = json!(50);
                s["total"] = json!(100);
            }
            "cancel" => s["phase"] = json!("available"),
            "schedule" => s["onExit"] = json!(true),
            "unschedule" => s["onExit"] = json!(false),
            _ => return s.clone(),
        }
        s["revision"] = json!(s["revision"].as_u64().unwrap_or(0) + 1);
        (s.clone(), slow)
    };
    app.emit("update-progress", &data).unwrap();
    if slow {
        tauri::async_runtime::spawn_blocking(|| {
            std::thread::sleep(std::time::Duration::from_millis(300))
        })
        .await
        .unwrap();
    }
    data
}
#[tauri::command]
fn simulate(app: AppHandle, window: WebviewWindow, phase: String, state: State<Mutex<Value>>) {
    let mut s = lock(&state);
    let revision = s["revision"].as_u64().unwrap_or(0) + 1;
    *s = json!({"revision":revision,"phase":phase,"version":"9.9.9","bytes":0,"total":null,"onExit":false});
    app.emit("update-progress", &*s).unwrap();
    if phase == "available" {
        workspace::send(&app, window.label(), json!({"type":"updateSettings"}))
    }
}
#[tauri::command]
async fn guard(app: AppHandle) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ok = update_session::prepare(&app, "9.9.9").is_ok();
        let p = app
            .path()
            .app_config_dir()
            .unwrap()
            .join("update-session.json");
        if ok {
            let raw = std::fs::read_to_string(&p).unwrap();
            let saved: Value = serde_json::from_str(&raw).unwrap();
            assert_eq!(saved["windows"].as_array().unwrap().len(), 2);
            assert_eq!(raw.matches("fixture-").count(), 2);
            assert!(!raw.contains("PRIVATE_SAMPLE"));
        } else {
            assert!(!p.exists());
        }
        update_session::clear(&app);
        update_session::unlock(&app);
        ok
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
fn finish(app: AppHandle, error: String) {
    let _ = std::fs::remove_dir(app.path().app_config_dir().unwrap());
    if error.is_empty() {
        println!("Verified update UI and all-window dirty guard");
    } else {
        eprintln!("{error}");
    }
    app.exit(i32::from(!error.is_empty()));
}
fn main() {
    let dir = tempfile::tempdir().unwrap();
    let mut context = tauri::generate_context!();
    context.config_mut().identifier =
        format!("io.github.lovelyyuumi.markpulse.test{}", std::process::id());
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_secs(55));
        std::process::exit(2)
    });
    tauri::Builder::default()
        .manage(Workspace::default())
        .manage(update_session::Barrier::default())
        .manage(Mutex::new(
            json!({"version":"","phase":"idle","revision":0}),
        ))
        .invoke_handler(tauri::generate_handler![
            mail,
            preferences,
            recents,
            documents,
            disk_change,
            simulate,
            update_settings,
            update_action,
            guard,
            update_session::update_response,
            finish
        ])
        .setup(move |app| {
            let state = app.state::<Workspace>();
            for index in 0..2 {
                let name = format!("main-{index}");
                let path = dir.path().join(format!("fixture-{index}.md"));
                std::fs::write(&path, "# PRIVATE_SAMPLE")?;
                let (_, msg) = lock(&state.books).open(&name, &path)?;
                lock(&state.inbox).insert(name.clone(), vec![msg]);
                lock(&state.recent).push(name.clone());
                let mut builder =
                    WebviewWindowBuilder::new(app, &name, tauri::WebviewUrl::default())
                        .title("MarkPulse · Update QA")
                        .inner_size(700., 540.)
                        .position(55. + index as f64 * 260., 80.);
                if index == 1 {
                    builder = builder.initialization_script(include_str!("update_ui.js"));
                }
                builder.build()?;
            }
            app.manage(dir);
            Ok(())
        })
        .run(context)
        .unwrap()
}
