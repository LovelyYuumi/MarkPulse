use crate::{
    files::Result,
    workspace::{lock, Workspace},
};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::{State, WebviewWindow};

pub fn is_image(p: &Path) -> bool {
    matches!(
        p.extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase()
            .as_str(),
        "png" | "jpeg" | "jpg" | "gif" | "webp" | "avif"
    )
}
pub fn format(bytes: &[u8]) -> Result<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok("png")
    } else if bytes.starts_with(&[255, 216, 255]) {
        Ok("jpg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Ok("gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Ok("webp")
    } else if bytes.get(4..12) == Some(b"ftypavif") {
        Ok("avif")
    } else {
        Err("不支持该图片格式。".into())
    }
}

fn store(document: &Path, data: &[u8]) -> Result<String> {
    if data.len() > 32 * 1024 * 1024 {
        return Err("单张图片不能超过 32 MiB".into());
    }
    let ext = format(data)?;
    let parent = document.parent().ok_or("无效文档路径")?;
    let folder = dunce::canonicalize(parent)
        .map_err(|e| e.to_string())?
        .join("assets");
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    if dunce::canonicalize(&folder).map_err(|e| e.to_string())? != folder {
        return Err("assets 目录不能重定向。".into());
    }
    let mut file = tempfile::Builder::new()
        .prefix("image-")
        .suffix(&format!(".{ext}"))
        .rand_bytes(12)
        .tempfile_in(&folder)
        .map_err(|e| e.to_string())?;
    file.write_all(data)
        .and_then(|_| file.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    let (_, path) = file.keep().map_err(|e| e.error.to_string())?;
    Ok(format!(
        "assets/{}",
        path.file_name().unwrap().to_string_lossy()
    ))
}

#[tauri::command]
pub async fn insert_image(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    drop_id: u64,
) -> Result<String> {
    let document = lock(&state.books)
        .editable_path(window.label(), key)?
        .ok_or("请先保存文档")?;
    let path = lock(&state.images)
        .remove(&(window.label().to_string(), drop_id))
        .ok_or("图片拖入已过期")?;
    store(&document, &read_drop(path)?)
}

#[tauri::command]
pub async fn paste_image(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    request: tauri::ipc::Request<'_>,
) -> Result<String> {
    let key = request
        .headers()
        .get("x-document-id")
        .and_then(|h| h.to_str().ok()?.parse().ok())
        .ok_or("缺少文档标识")?;
    let path = lock(&state.books)
        .editable_path(window.label(), key)?
        .ok_or("请先保存文档")?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少图片数据".into());
    };
    store(&path, bytes)
}

fn read_drop(path: PathBuf) -> Result<Vec<u8>> {
    let meta = path.metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > 32 * 1024 * 1024 {
        return Err("图片无效或超过 32 MiB".into());
    }
    fs::read(path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_images_and_unique_paths() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("example.md");
        assert!(store(&file, b"not an image").is_err());
        let data = include_bytes!("../icons/32x32.png");
        let a = store(&file, data).unwrap();
        assert_ne!(a, store(&file, data).unwrap());
        assert_eq!(fs::read(dir.path().join(a)).unwrap(), data);
    }
}
