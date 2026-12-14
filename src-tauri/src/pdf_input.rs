//! PDF input never enters the UTF-8 decoder or the text save pipeline.
use crate::{
    files::Result,
    workspace::{lock, Workspace},
};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};
use tauri::{State, WebviewWindow};

const MAX_BYTES: u64 = 128 * 1024 * 1024;

pub fn is_pdf(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
}

fn checked_file(path: &Path) -> Result<File> {
    let mut input = File::open(path).map_err(|e| e.to_string())?;
    let meta = input.metadata().map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return Err("PDF 仅支持 128 MiB 以内的本地普通文件。".into());
    }
    let mut header = [0u8; 5];
    if input.read_exact(&mut header).is_err() || &header != b"%PDF-" {
        return Err("文件缺少 PDF 标识，请检查文件是否完整。".into());
    }
    Ok(input)
}

pub fn validate(path: &Path) -> Result<PathBuf> {
    let resolved = dunce::canonicalize(path).map_err(|e| e.to_string())?;
    if !is_pdf(&resolved) || !resolved.is_file() {
        return Err("请选择有效的 PDF 文件。".into());
    }
    checked_file(&resolved)?;
    Ok(resolved)
}

fn read(path: &Path) -> Result<Vec<u8>> {
    if !is_pdf(path)
        || dunce::canonicalize(path).map_err(|e| e.to_string())? != path
        || !path.is_file()
    {
        return Err("PDF 路径已发生变化，请重新打开。".into());
    }
    let mut input = checked_file(path)?;
    input.seek(SeekFrom::Start(0)).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    input
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES || !bytes.starts_with(b"%PDF-") {
        return Err("无法读取 PDF，请重新打开。".into());
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn pdf_bytes(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
) -> Result<tauri::ipc::Response> {
    let path = lock(&state.books).pdf_path(window.label(), key)?;
    tauri::async_runtime::spawn_blocking(move || read(&path).map(tauri::ipc::Response::new))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_header_size_and_external_changes() {
        let temp = tempfile::tempdir().unwrap();
        let p = temp.path().join("note.PDF");
        std::fs::write(&p, "not a pdf").unwrap();
        assert!(validate(&p).is_err());
        let bytes = b"%PDF-1.6\n\0binary";
        std::fs::write(&p, bytes).unwrap();
        let path = validate(&p).unwrap();
        assert_eq!(read(&path).unwrap(), bytes);
        std::fs::OpenOptions::new()
            .write(true)
            .open(&p)
            .unwrap()
            .set_len(MAX_BYTES + 1)
            .unwrap();
        assert!(validate(&p).is_err());
        assert!(read(&path).is_err());
        std::fs::write(&p, "changed").unwrap();
        assert!(read(&path).is_err());
    }
}
