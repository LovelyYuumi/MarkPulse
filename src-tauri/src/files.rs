use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

pub type Result<T> = std::result::Result<T, String>;
pub const FILTERS: &[(&str, &[&str])] = &[
    (
        "所有支持的文件",
        &[
            "md", "markdown", "mdown", "mkd", "pdf", "txt", "log", "json", "jsonc", "yaml", "yml",
            "toml", "csv", "tsv", "xml", "ini", "env", "conf", "cfg", "js", "jsx", "mjs", "cjs",
            "ts", "tsx", "py", "rs", "go", "sh", "bash", "sql", "css", "html", "htm", "diff",
            "patch",
        ],
    ),
    ("Markdown", &["md", "markdown", "mdown", "mkd"]),
    ("PDF 文档", &["pdf"]),
    ("纯文本", &["txt", "log"]),
    ("所有文件", &["*"]),
];

pub fn check_format(path: &Path) -> Result<()> {
    let extension = path
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if matches!(
        extension.as_str(),
        "pdf"
            | "doc"
            | "docx"
            | "docm"
            | "xls"
            | "xlsx"
            | "xlsm"
            | "ppt"
            | "pptx"
            | "pptm"
            | "mp3"
            | "mp4"
            | "m4a"
            | "flac"
            | "aac"
            | "wav"
            | "ogg"
            | "opus"
            | "avi"
            | "mkv"
            | "mov"
            | "webm"
            | "wmv"
            | "m4v"
            | "png"
            | "jpg"
            | "jpeg"
            | "webp"
            | "gif"
            | "heic"
            | "avif"
            | "zip"
            | "gz"
            | "7z"
            | "rar"
            | "exe"
            | "dll"
            | "dmg"
    ) {
        return Err("不支持此文件格式，请选择 UTF-8 文本。".into());
    }
    Ok(())
}

pub fn canonical(path: &Path) -> Result<PathBuf> {
    check_format(path)?;
    let resolved = dunce::canonicalize(path).map_err(|e| e.to_string())?;
    check_format(&resolved)?;
    if !resolved.is_file() {
        return Err("只能打开普通文本文件。".into());
    }
    Ok(resolved)
}

fn utf8_text(bytes: &[u8]) -> Result<&str> {
    let raw = std::str::from_utf8(bytes).map_err(|_| "文件不是有效的 UTF-8，已阻止有损编辑。")?;
    if raw.contains('\0') || raw.trim_start_matches('\u{feff}').starts_with("%PDF-") {
        return Err("无法编辑二进制文件。".into());
    }
    Ok(raw)
}

pub fn same(a: &Path, b: &Path) -> bool {
    a == b || same_file::is_same_file(a, b).unwrap_or(false)
}

#[derive(Clone, Debug, Serialize)]
pub struct FileInfo {
    pub path: PathBuf,
    pub text: String,
    pub bom: bool,
    pub crlf: bool,
    #[serde(skip)]
    digest: [u8; 32],
    #[serde(skip)]
    separators: Vec<bool>,
    #[serde(skip)]
    pub len: u64,
    #[serde(skip)]
    pub modified: Option<std::time::SystemTime>,
}

impl FileInfo {
    pub fn version(&self) -> String {
        self.digest.iter().map(|b| format!("{b:02x}")).collect()
    }
    pub fn stamp(&self) -> Option<(u64, std::time::SystemTime)> {
        Some((self.len, self.modified?))
    }
    pub fn refresh_stamp(&mut self) {
        if let Ok(meta) = fs::metadata(&self.path) {
            self.len = meta.len();
            self.modified = meta.modified().ok();
        } else {
            self.modified = None;
        }
    }
    fn decode(path: PathBuf, bytes: &[u8]) -> Result<Self> {
        let raw = utf8_text(bytes)?;
        let bom = raw.starts_with('\u{feff}');
        let raw = raw.strip_prefix('\u{feff}').unwrap_or(raw);
        let separators: Vec<_> = raw
            .split_inclusive('\n')
            .filter(|s| s.ends_with('\n'))
            .map(|s| s.ends_with("\r\n"))
            .collect();
        let crlf = separators.first().copied().unwrap_or(cfg!(windows));
        Ok(Self {
            path,
            text: raw.replace("\r\n", "\n"),
            bom,
            crlf,
            separators,
            digest: Sha256::digest(bytes).into(),
            len: bytes.len() as u64,
            modified: None,
        })
    }

    pub fn read(path: PathBuf) -> Result<Self> {
        let path = canonical(&path)?;
        let bytes = fs::read(&path).map_err(|e| e.to_string())?;
        let mut info = Self::decode(path, &bytes)?;
        info.refresh_stamp();
        Ok(info)
    }

    // Keep the unchanged prefix and suffix, including their original line separators.
    fn encode(&self, text: &str) -> Vec<u8> {
        let mut out = String::with_capacity(text.len() + 3);
        if self.bom {
            out.push('\u{feff}');
        }
        let before: Vec<_> = self.text.split_inclusive('\n').collect();
        let after: Vec<_> = text.split_inclusive('\n').collect();
        let prefix = before
            .iter()
            .zip(&after)
            .take_while(|(a, b)| a == b)
            .count();
        let suffix = before[prefix..]
            .iter()
            .rev()
            .zip(after[prefix..].iter().rev())
            .take_while(|(a, b)| a == b)
            .count();
        for (idx, line) in after.iter().enumerate() {
            if let Some(body) = line.strip_suffix('\n') {
                out.push_str(body);
                let source = if idx >= after.len() - suffix {
                    before.len() - (after.len() - idx)
                } else {
                    idx
                };
                if self.separators.get(source).copied().unwrap_or(self.crlf) {
                    out.push('\r');
                }
                out.push('\n');
            } else {
                out.push_str(line);
            }
        }
        out.into_bytes()
    }
}

fn signature(path: &Path) -> Result<Option<[u8; 32]>> {
    match fs::read(path) {
        Ok(data) => {
            // Save As must never turn an existing binary into a text document.
            utf8_text(&data)?;
            Ok(Some(Sha256::digest(data).into()))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(Debug)]
pub struct Target {
    pub path: PathBuf,
    expected: Option<[u8; 32]>,
}
impl Target {
    pub fn prepare(path: &Path, original: Option<&FileInfo>) -> Result<Self> {
        check_format(path)?;
        let requested = path;
        let path = if path.try_exists().map_err(|e| e.to_string())? {
            canonical(path)?
        } else {
            dunce::canonicalize(
                path.parent()
                    .filter(|p| !p.as_os_str().is_empty())
                    .unwrap_or(Path::new(".")),
            )
            .map_err(|e| e.to_string())?
            .join(path.file_name().ok_or("文件名为空")?)
        };
        if original.is_some_and(|o| o.path == requested && o.path != path) {
            return Err("文件路径已被重定向，请另存为。".into());
        }
        let expected = match original.filter(|o| same(&o.path, &path)) {
            Some(info) => Some(info.digest),
            None => signature(&path)?,
        };
        Ok(Self { path, expected })
    }
    pub fn write(self, base: Option<&FileInfo>, text: &str) -> Result<FileInfo> {
        let path = self.path;
        let parent = path.parent().ok_or("无效目录")?;
        let bytes = match base {
            Some(info) => info.encode(text),
            None if cfg!(windows) => text.replace('\n', "\r\n").into_bytes(),
            None => text.as_bytes().to_vec(),
        };
        let next = FileInfo::decode(path.clone(), &bytes)?;
        let mut temp = NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
        if let Ok(meta) = fs::metadata(&path) {
            if meta.permissions().readonly() {
                return Err("文件只读，请另存为。".into());
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if meta.nlink() > 1 {
                    return Err("目标有多个硬链接，请另存为以保留链接。".into());
                }
            }
            temp.as_file()
                .set_permissions(meta.permissions())
                .map_err(|e| e.to_string())?;
        }
        temp.write_all(&bytes)
            .and_then(|_| temp.as_file().sync_all())
            .map_err(|e| e.to_string())?;
        if signature(&path)? != self.expected {
            return Err("磁盘文件已更改或移除，原文件未覆盖。请另存为后核对。".into());
        }
        if self.expected.is_some() {
            temp.persist(&path)
        } else {
            temp.persist_noclobber(&path)
        }
        .map_err(|e| e.error.to_string())?;
        let mut next = next;
        next.refresh_stamp();
        Ok(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn encodings_roundtrip() {
        for source in ["", "\u{feff}中文\r\nhello\r\n", "abc\nxyz", "a\r\nb\nc\r\n"] {
            let doc = FileInfo::decode("x.md".into(), source.as_bytes()).unwrap();
            assert_eq!(doc.encode(&doc.text), source.as_bytes());
        }
        assert!(FileInfo::decode("x.md".into(), &[0xff]).is_err());
    }
    #[test]
    fn new_and_modified() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("测试 #1.MDOWN");
        let doc = Target::prepare(&p, None)
            .unwrap()
            .write(None, "abc")
            .unwrap();
        let next = Target::prepare(&p, Some(&doc))
            .unwrap()
            .write(Some(&doc), "new")
            .unwrap();
        assert_eq!(next.text, "new");
        assert_eq!(fs::read_to_string(p).unwrap(), "new");
    }
    #[test]
    fn text_paths_roundtrip_without_adding_an_extension() {
        let dir = tempfile::tempdir().unwrap();
        for name in [
            "notes.TXT",
            "debug.log",
            "代码 1.py",
            "settings.jsonc",
            "data.tsv",
            "a.custom",
            "LICENSE",
            ".env",
        ] {
            let p = dir.path().join(name);
            fs::write(&p, "\u{feff}a\r\nb\r\n").unwrap();
            let base = FileInfo::read(p.clone()).unwrap();
            let updated = Target::prepare(&p, Some(&base))
                .unwrap()
                .write(Some(&base), "a\n新内容\n")
                .unwrap();
            assert_eq!(updated.path.file_name().unwrap(), name);
            assert_eq!(fs::read_to_string(p).unwrap(), "\u{feff}a\r\n新内容\r\n");
        }
    }

    #[test]
    fn binary_files_cannot_be_opened_or_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        assert!(canonical(dir.path()).is_err());
        for (name, bytes) in [
            ("report.PDF", &b"plain"[..]),
            ("book.xlsx", b"text"),
            ("doc.docx", b"text"),
            ("slides.pptx", b"text"),
            ("audio.mp3", b"text"),
            ("video.mp4", b"text"),
            ("binary.dat", b"abc\0xyz"),
            ("invalid.txt", b"\xff"),
            ("renamed", b"%PDF-1.4"),
        ] {
            let path = dir.path().join(name);
            fs::write(&path, bytes).unwrap();
            assert!(FileInfo::read(path.clone()).is_err());
            assert!(Target::prepare(&path, None).is_err());
            assert_eq!(fs::read(path).unwrap(), bytes);
        }
        assert!(Target::prepare(&dir.path().join("new.docx"), None).is_err());
    }

    #[test]
    fn no_silent_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("文档.md");
        fs::write(&p, "one").unwrap();
        let doc = FileInfo::read(p.clone()).unwrap();
        fs::write(&p, "two").unwrap();
        assert!(Target::prepare(&p, Some(&doc))
            .unwrap()
            .write(Some(&doc), "three")
            .is_err());
        assert_eq!(fs::read_to_string(&p).unwrap(), "two");
        fs::remove_file(&p).unwrap();
        assert!(Target::prepare(&p, Some(&doc))
            .unwrap()
            .write(Some(&doc), "three")
            .is_err());
        assert!(!p.exists());
        let target = Target::prepare(&p, None).unwrap();
        fs::write(&p, "race").unwrap();
        assert!(target.write(None, "oops").is_err());
        assert_eq!(fs::read_to_string(p).unwrap(), "race");
    }
}
