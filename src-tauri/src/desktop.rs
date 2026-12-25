use crate::{
    files::Result,
    last,
    workspace::{focus, lock, send},
};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{menu::MenuBuilder, tray::TrayIconBuilder, AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tempfile::NamedTempFile;

pub const DEFAULT_KEY: &str = "Alt+Shift+KeyM";
#[derive(Default)]
pub struct Desktop {
    preferences: Mutex<Value>,
    shortcut: Mutex<Option<Shortcut>>,
    pub tray: AtomicBool,
    pub hide: AtomicBool,
    recording: Mutex<Option<String>>,
    candidate: Mutex<Option<Shortcut>>,
    pressed: AtomicBool,
}

fn parse_key(key: &str) -> Result<Option<Shortcut>> {
    if key.is_empty() {
        return Ok(None);
    }
    let shortcut: Shortcut = key
        .replace("Meta+", "Super+")
        .parse()
        .map_err(|_| "无法识别该快捷键")?;
    if shortcut.mods.is_empty() {
        return Err("请至少使用一个修饰键".into());
    }
    Ok(Some(shortcut))
}

fn toggle(app: &AppHandle) {
    if let Some(label) = last(app) {
        if let Some(win) = app.get_webview_window(&label) {
            if win.is_focused().unwrap_or(false) && win.is_visible().unwrap_or(false) {
                let _ = win.hide();
            } else {
                focus(app, &label);
            }
        }
    }
}

pub fn shortcut_event(app: &AppHandle, key: &Shortcut, event: ShortcutState) {
    let desktop = app.state::<Desktop>();
    if event == ShortcutState::Released {
        desktop.pressed.store(false, Ordering::Relaxed);
        return;
    }
    if desktop.pressed.swap(true, Ordering::Relaxed) {
        return;
    }
    let recording = lock(&desktop.recording).clone();
    if let Some(label) = recording {
        let verified = lock(&desktop.candidate).as_ref() == Some(key);
        let _ = app.emit_to(&label, "recorded-key", verified);
    } else {
        toggle(app);
    }
}

fn config_path(app: &AppHandle) -> Result<std::path::PathBuf> {
    app.path()
        .app_config_dir()
        .map(|p| p.join("settings.json"))
        .map_err(|e| e.to_string())
}

pub fn setup(app: &AppHandle) -> Result<()> {
    let state = app.state::<Desktop>();
    let prefs = fs::read(config_path(app)?)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}));
    let key = prefs["shortcut"].as_str().unwrap_or(DEFAULT_KEY);
    if let Ok(Some(shortcut)) = parse_key(key) {
        if app.global_shortcut().register(shortcut).is_ok() {
            *lock(&state.shortcut) = Some(shortcut);
        }
    }
    state
        .hide
        .store(prefs["tray"].as_bool().unwrap_or(false), Ordering::Relaxed);
    *lock(&state.preferences) = prefs;
    let menu = MenuBuilder::new(app)
        .text("mp-show", "显示 MarkPulse")
        .text("mp-show-all", "显示所有窗口")
        .separator()
        .text("mp-draft", "新建文档")
        .text("mp-openFile", "打开文件…")
        .text("mp-window", "新建窗口")
        .text("mp-recent", "最近阅读…")
        .text("mp-updates", "检查更新…")
        .text("mp-settings", "设置…")
        .separator()
        .text("mp-quit", "退出 MarkPulse")
        .build()
        .map_err(|e| e.to_string())?;
    let icon = app.default_window_icon().ok_or("缺少托盘图标")?.clone();
    TrayIconBuilder::with_id("markpulse")
        .icon(icon)
        .tooltip("MarkPulse")
        .menu(&menu)
        .on_menu_event(|app, event| {
            if let (Some(name), Some(command)) =
                (last(app), event.id().as_ref().strip_prefix("mp-"))
            {
                if command == "show-all" {
                    for window in app
                        .webview_windows()
                        .values()
                        .filter(|w| w.label().starts_with("main-"))
                    {
                        let _ = window.show();
                        let _ = window.unminimize();
                    }
                }
                focus(app, &name);
                if !matches!(command, "show" | "show-all") {
                    send(app, &name, json!({"type":command}));
                }
            }
        })
        .build(app)
        .map_err(|e| e.to_string())?;
    state.tray.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub fn recording(window: tauri::WebviewWindow, state: State<Desktop>, enabled: bool) -> Result<()> {
    if enabled {
        let mut owner = lock(&state.recording);
        if owner
            .as_deref()
            .is_some_and(|label| label != window.label())
        {
            return Err("另一窗口正在录制快捷键。".into());
        }
        *owner = Some(window.label().into());
    } else {
        end_recording(window.app_handle(), window.label());
    }
    Ok(())
}

#[tauri::command]
pub fn probe_key(
    window: tauri::WebviewWindow,
    state: State<Desktop>,
    binding: String,
) -> Result<()> {
    if !is_recording(window.app_handle(), window.label()) {
        return Err("录制已取消。".into());
    }
    let shortcut = parse_key(&binding)?.ok_or("缺少按键")?;
    if lock(&state.candidate).is_some() {
        return Err("请先完成当前验证。".into());
    }
    if *lock(&state.shortcut) == Some(shortcut) {
        return Err("这个组合已经生效。".into());
    }
    window
        .global_shortcut()
        .register(shortcut)
        .map_err(|_| "该组合已被占用或系统拒绝注册，请重新录制。")?;
    *lock(&state.candidate) = Some(shortcut);
    Ok(())
}

pub fn is_recording(app: &AppHandle, label: &str) -> bool {
    lock(&app.state::<Desktop>().recording).as_deref() == Some(label)
}
pub fn end_recording(app: &AppHandle, label: &str) {
    let desktop = app.state::<Desktop>();
    let mut owner = lock(&desktop.recording);
    if owner.as_deref() == Some(label) {
        *owner = None;
        drop(owner);
        let trial = lock(&desktop.candidate).take();
        if let Some(key) = trial {
            let _ = app.global_shortcut().unregister(key);
        }
        desktop.pressed.store(false, Ordering::Relaxed);
    }
}

#[tauri::command]
pub fn preferences(state: State<Desktop>) -> Value {
    let mut data = lock(&state.preferences).clone();
    data["registered"] = json!(lock(&state.shortcut).is_some());
    data["trayAvailable"] = json!(state.tray.load(Ordering::Relaxed));
    data
}

#[tauri::command]
pub fn update_preferences(app: AppHandle, state: State<Desktop>, patch: Value) -> Result<Value> {
    let mut prefs = lock(&state.preferences);
    let mut next = prefs.clone();
    for (key, value) in patch.as_object().ok_or("设置格式错误")? {
        if matches!(
            key.as_str(),
            "theme"
                | "mode"
                | "light"
                | "dark"
                | "favorite"
                | "spectacle"
                | "intensity"
                | "motion"
                | "font"
                | "width"
                | "leading"
                | "paragraph"
                | "chartStyle"
                | "fontFamily"
                | "customFont"
                | "remoteImages"
                | "showLineNumbers"
                | "jk"
                | "tray"
                | "shortcut"
        ) {
            next[key] = value.clone();
        }
    }
    let mut key = lock(&state.shortcut);
    let proposed = match patch.get("shortcut") {
        Some(value) => parse_key(value.as_str().ok_or("快捷键格式错误")?)?,
        None => *key,
    };
    if proposed != *key {
        if let Some(candidate) = proposed {
            app.global_shortcut()
                .register(candidate)
                .map_err(|_| "快捷键已被占用或系统拒绝注册，原设置未改变。")?;
        }
    }
    let persist = || -> Result<()> {
        let path = config_path(&app)?;
        let dir = path.parent().ok_or("设置路径错误")?;
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        let mut file = NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
        file.write_all(next.to_string().as_bytes())
            .map_err(|e| e.to_string())?;
        file.persist(path).map_err(|e| e.error.to_string())?;
        Ok(())
    };
    if let Err(e) = persist() {
        if let Some(new) = proposed.filter(|_| proposed != *key) {
            let _ = app.global_shortcut().unregister(new);
        }
        return Err(e);
    }
    if proposed != *key {
        if let Some(old) = *key {
            let _ = app.global_shortcut().unregister(old);
        }
        state.pressed.store(false, Ordering::Relaxed);
        *key = proposed;
    }
    state
        .hide
        .store(next["tray"].as_bool().unwrap_or(false), Ordering::Relaxed);
    *prefs = next.clone();
    next["registered"] = json!(key.is_some());
    next["trayAvailable"] = json!(state.tray.load(Ordering::Relaxed));
    let _ = app.emit("preferences", &next);
    Ok(next)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn global_key_requires_modifier() {
        assert!(parse_key(DEFAULT_KEY).unwrap().is_some());
        assert!(parse_key("KeyM").is_err());
        assert!(parse_key("").unwrap().is_none());
        assert!(parse_key("Ctrl+Shift+KeyZ").is_ok());
        assert!(parse_key("Meta+Shift+Y").is_ok());
    }
}
