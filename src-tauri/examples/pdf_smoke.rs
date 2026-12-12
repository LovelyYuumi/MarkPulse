//! Exercise the native WebView print path without interacting with user documents.
#[path = "../src/pdf.rs"]
mod pdf;
use std::{fs, io::Write, thread, time::Duration};
use tauri::RunEvent;

fn verify(app: &tauri::AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let dir = tempfile::tempdir()?;
    let output = dir.path().join("fixture.pdf");
    let text = "<p>读写测试 · Reading and writing</p>".repeat(120);
    let html = format!(
        "<!doctype html><meta charset=utf-8><h1>MarkPulse</h1>{text}<h2>End of document</h2>"
    );
    pdf::print(app, html, &output)?;
    let bytes = fs::read(&output)?;
    if !bytes.starts_with(b"%PDF-") || bytes.len() < 5000 {
        return Err("Invalid PDF output".into());
    }
    println!("PDF bytes: {}", bytes.len());
    if let Some(path) = std::env::args_os().nth(1) {
        fs::File::create_new(path)?.write_all(&bytes)?;
    }
    Ok(())
}
fn main() {
    pdf::install(tauri::Builder::default())
        .setup(|app| {
            let app = app.handle().clone();
            thread::spawn(|| {
                thread::sleep(Duration::from_secs(105));
                std::process::exit(2);
            });
            thread::spawn(move || match verify(&app) {
                Ok(()) => app.exit(0),
                Err(error) => {
                    eprintln!("{error}");
                    app.exit(1);
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .unwrap()
        .run(|_, event| {
            if let RunEvent::ExitRequested {
                code: None, api, ..
            } = event
            {
                api.prevent_exit();
            }
        });
}
