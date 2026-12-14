//! Test the real verifier against a previous client version. macOS installs only
//! into a temporary bundle. Windows installation is restricted to hosted CI.
#[allow(dead_code)]
#[path = "../src/update_package.rs"]
mod package;
use serde_json::json;
use std::{env, fs, path::Path};
use tauri_plugin_updater::UpdaterExt;

fn test(app: &tauri::AppHandle) -> Result<(), String> {
    let target = env::args().nth(1).expect("platform");
    let version = env!("CARGO_PKG_VERSION");
    if env::args().nth(2).as_deref() == Some("--live") {
        let pkg =
            tauri::async_runtime::block_on(package::fetch_for(app, version, &target, |_, _| true))?;
        assert_eq!(pkg.update.version, version);
        println!(
            "Verified published {target} update ({} bytes) without installing",
            pkg.bytes.len()
        );
        return Ok(());
    }
    let asset = package::asset(&target, version)?;
    let dir = Path::new("release-assets");
    let sig = fs::read_to_string(dir.join(format!("{asset}.sig"))).map_err(|e| e.to_string())?;
    let mut bytes = fs::read(dir.join(&asset)).map_err(|e| e.to_string())?;
    let url = format!("{}download/v{version}/{asset}", package::RELEASES);
    let manifest = json!({"version":version,"platforms":{(target.clone()):{"url":url,"signature":sig.trim()}}});
    let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
    let dest = temp.path().join("MarkPulse.app");
    let exe = dest.join("Contents/MacOS/markpulse");
    fs::create_dir_all(exe.parent().unwrap()).unwrap();
    fs::write(&exe, b"old").unwrap();
    let builder = || app.updater_builder().executable_path(&exe);
    let update = package::resolve(builder(), manifest.clone(), version, &target)?;
    package::verify(&update, &bytes)?;
    bytes[0] ^= 1;
    assert!(update.install(&bytes).is_err());
    assert_eq!(fs::read(&exe).unwrap(), b"old");
    bytes[0] ^= 1;
    let mut fake = manifest.clone();
    fake["platforms"][&target]["url"] = json!("https://example.invalid/update");
    assert!(package::resolve(builder(), fake, version, &target).is_err());
    let mut wrong = update.clone();
    wrong.version = "999.0.0".into();
    assert!(package::verify(&wrong, &bytes).is_err());
    let mut other = update.clone();
    other.target = if target == "darwin-x86_64" {
        "darwin-aarch64"
    } else {
        "darwin-x86_64"
    }
    .into();
    assert!(package::verify(&other, &bytes).is_err());
    println!("Verified {target}, rejected changed bytes, address, version and platform");
    #[cfg(target_os = "macos")]
    {
        update.install(&bytes).map_err(|e| e.to_string())?;
        let status = std::process::Command::new("lipo")
            .arg(&exe)
            .arg("-verify_arch")
            .arg(if target == "darwin-aarch64" {
                "arm64"
            } else {
                "x86_64"
            })
            .status()
            .unwrap();
        assert!(status.success());
        for (key, expected) in [
            ("CFBundleShortVersionString", version),
            ("CFBundleIdentifier", "io.github.lovelyyuumi.markpulse"),
        ] {
            let out = std::process::Command::new("plutil")
                .args(["-extract", key, "raw"])
                .arg(dest.join("Contents/Info.plist"))
                .output()
                .unwrap();
            assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), expected);
        }
        println!("Replaced isolated app bundle");
    }
    #[cfg(windows)]
    if env::args().nth(2).as_deref() == Some("--install") {
        assert_eq!(env::var("GITHUB_ACTIONS").as_deref(), Ok("true"));
        assert_eq!(
            env::var("RUNNER_ENVIRONMENT").as_deref(),
            Ok("github-hosted")
        );
        drop(temp);
        update
            .restart_after_install(false)
            .install(&bytes)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
fn main() {
    let mut context = tauri::generate_context!();
    context.package_info_mut().version = semver::Version::new(0, 1, 4);
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)
        .unwrap();
    test(app.handle()).unwrap();
}
