[简体中文](README.md) · English

<img src="src-tauri/icons/128x128.png" alt="" width="80" align="left">

# MarkPulse

A desktop Markdown reader and source editor for macOS and Windows. Open a file, read it, press **⌘E** or **Ctrl+E** to edit, then save it in place. Your files stay in their original folders.

**Development preview** · MIT · Tauri 2 · Svelte 5 · CodeMirror 6

## What works today

- Open `.md`, `.markdown`, `.mdown` and `.mkd` files from the desktop, a file picker, the command line or a window drop.
- Read tables, footnotes, task lists, strikethrough, links, highlighted code with a copy button, and relative images within the document directory.
- Switch tabs, move a draft into a separate window and reopen a file to focus its existing tab.
- Save UTF-8 documents using a temporary file and an atomic replacement. MarkPulse checks for external changes before saving. If the disk version differs, use Save As and compare the files.
- The current interface is in Simplified Chinese. Use a copy of important files while testing this preview.

## Text files

The same editor can read and save UTF-8 text, logs, JSON/JSONC, CSV/TSV, YAML, TOML, XML, INI, dotfiles, source code and patches. Use **All files** for unknown extensions or extensionless paths. Markup in a text or HTML file stays literal. Files over 16 MiB require confirmation. Binary formats, PDF, Office documents and non-UTF-8 input are unsupported. Dedicated table and JSON structure views are planned.

## Installation

The commands require the scripts on main and a matching [GitHub Release](https://github.com/LovelyYuumi/MarkPulse/releases). Before the first release, [build locally](#local-development). Quit the app before updating. Review the scripts before executing them. The SHA-256 manifest checks download integrity and does not authenticate the publisher.

### Option 1 · One command (recommended)

**macOS** · Open Terminal. The [script](scripts/install.sh) detects Apple Silicon or Intel and installs into /Applications or ~/Applications. It clears extended attributes including quarantine on the verified staged app. To pin a version, replace the final `bash` with `VERSION=v0.1.0 bash`.

```bash
curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/MarkPulse/main/scripts/install.sh | bash
```

**Windows x64** · Open PowerShell. The [script](scripts/install.ps1) runs the NSIS installer. Optionally set `$env:VERSION = 'v0.1.0'` and/or `$env:SILENT = '1'` first. Close that shell afterwards to discard the variables.

```powershell
irm https://raw.githubusercontent.com/LovelyYuumi/MarkPulse/main/scripts/install.ps1 | iex
```

### Option 2 · Download manually

Open [Releases](https://github.com/LovelyYuumi/MarkPulse/releases), expand **Assets** and download the installer and SHA256SUMS. Replace the sample tag with an actual release.

- **Mac** · Choose `MarkPulse-v0.1.0-macos-aarch64.dmg` for Apple Silicon or `MarkPulse-v0.1.0-macos-x64.dmg` for Intel. Compare `shasum -a 256 <file>` against the manifest. Open the disk image, drag MarkPulse.app into Applications and eject the volume. For a trusted, verified unsigned build, review [Apple’s guidance](https://support.apple.com/guide/mac-help/mh40616/mac). Only if you intend to remove quarantine and other extended attributes, run `xattr -cr /Applications/MarkPulse.app` on this app alone.
- **Windows** · Choose `MarkPulse-v0.1.0-windows-x64-setup.exe` or `MarkPulse-v0.1.0-windows-x64.msi`. Compare `Get-FileHash <file> -Algorithm SHA256` against the manifest, then open the installer. If SmartScreen warns about reputation, check **More info**. Proceed only for a verified, trusted file when permitted by device policy. Stop on a threat or checksum mismatch. Never disable system protection.

### Uninstall and data

Save your files and quit. Move MarkPulse.app from Applications or ~/Applications to Trash, or use Windows Settings → Apps → Installed apps → MarkPulse → Uninstall. Your documents stay where you saved them. The preview has no separate preferences file yet. After backing up, you may remove the app-specific directories if present.

| OS | Configuration | WebView and cache |
| --- | --- | --- |
| macOS | `~/Library/Application Support/io.github.lovelyyuumi.markpulse/` | `~/Library/WebKit/io.github.lovelyyuumi.markpulse/`, `~/Library/Caches/io.github.lovelyyuumi.markpulse/` |
| Windows | `%APPDATA%\io.github.lovelyyuumi.markpulse\` | `%LOCALAPPDATA%\io.github.lovelyyuumi.markpulse\` |

## Local development

Build locally with Node.js 24, pnpm 12.23.0, stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```sh
git clone https://github.com/LovelyYuumi/MarkPulse.git
cd MarkPulse
pnpm install --frozen-lockfile
pnpm tauri dev
```

Open [the sample document](tests/fixtures/first.md). Use `pnpm tauri build --bundles app` on macOS or `pnpm tauri build --bundles nsis,msi` on Windows. Look in `src-tauri/target/release/bundle/`. Local builds are unsigned development artifacts. To choose a default, use Finder’s Get Info → Open with → Change All, or Windows Settings → Apps → Default apps.

## Keyboard

| Action | macOS | Windows |
| --- | --- | --- |
| New tab / window | ⌘N / ⇧⌘N | Ctrl+N / Ctrl+Shift+N |
| Open | ⌘O | Ctrl+O |
| Read / edit | ⌘E | Ctrl+E |
| Save / Save As | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Move tab to window | ⇧⌘D | Ctrl+Shift+D |
| Close tab | ⌘W | Ctrl+W |
| Select a tab | ⌘1…9 | Ctrl+1…9 |
| Next / previous tab | Ctrl+Tab / Ctrl+Shift+Tab | Ctrl+Tab / Ctrl+Shift+Tab |

## Theme roadmap

**Paper White** is the current reading surface. Planned everyday themes include Warm Sepia, Graphite, Midnight OLED and Nordic Mist. Cyber Neon, Aurora Glass, Deep Space, Retro CRT and Sakura Drift will add optional motion.

<!-- Theme gallery screenshots and reduced-motion previews belong here once available. -->

Split view, synchronized scrolling, the command palette, global shortcut, file watching, math, diagrams, image insertion and export are planned. See [design notes in Chinese](docs/architecture.zh-CN.md) and [contributing](CONTRIBUTING.md).

[MIT license](LICENSE) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/LovelyYuumi/MarkPulse/issues/new/choose)
