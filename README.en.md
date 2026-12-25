[简体中文](README.md) · English

<img src="src-tauri/icons/128x128.png" alt="" width="80" align="left">

# MarkPulse

A desktop Markdown reader and source editor for macOS and Windows. Open a file, read it, press **⌘E** or **Ctrl+E** to edit, then save it in place. Your files stay in their original folders.

[**Download v0.2.0**](https://github.com/LovelyYuumi/MarkPulse/releases/tag/v0.2.0) · MIT · Tauri 2 · Svelte 5 · CodeMirror 6

![A bilingual note in Aurora Glass](docs/images/aurora.png)

[Install](#installation) · [Shortcuts](#keyboard) · [Themes](#themes-and-windows) · [Build](#local-development)

## Find and replace

Press **Cmd+F / Ctrl+F** to search, or select text first to start at that occurrence. The current match appears in orange and other matches in yellow. In the search field, press **Enter** for the next match or **Shift+Enter** for the previous one. Closing the bar clears the highlights.

![Split view with the second of five matches highlighted in both panes](docs/images/find-split.png)

- **Reading** searches displayed text across inline formatting. Each tab remembers its own query. Escape restores the previous position if you have yet to confirm a jump.
- **Source and split view** count matches in the source. A link destination can match even when it is invisible in the preview. Both panes emphasize the current match when the mapping is clear.
- **Replace** opens with Option+Cmd+F / Ctrl+H and edits the source. For example, the displayed word “Keyword” can appear as `Key**word**` in Markdown. If the location is ambiguous, use the arrow buttons to choose a source match first. Undo reverses a Replace All operation in one step.
- **PDF search** requires extractable text. PDFs are read-only. Scanned images require OCR before searching.

## Diagram reading

![Route diagram exported by MarkPulse](docs/images/flowchart.png)

Try the [sample document](tests/fixtures/diagrams.md). Hover or focus a diagram to switch between image and source, collapse, copy, or edit at its source line. The outline includes a diagram index. Errors keep the original code visible with a location hint.

- Click a chart, local image or equation to open the viewer. Drag to pan, double-click to toggle fit and original size, and zoom with pinch, Cmd/Ctrl + wheel or + / − / 0. Drag the minimap when zoomed in. Press Escape to return.
- Hover over a flowchart node to see direct connections. Use Cmd/Ctrl+F to search recognized nodes by name or ID, then Enter or Shift+Enter to navigate. Use a separate chart snapshot window to compare edits. Snapshots remain unchanged and close with the last document window.
- Copy a PNG or the Mermaid source depending on the active view. The output menu offers SVG code, PNG and SVG files, 1×/2×/3× PNG resolution and theme, white or transparent backgrounds. Default output is 2× with the theme background. Use SVG for images above 16 megapixels or 8,192 pixels per side.
- Choose Soft or Technical in Settings for theme-aware rendering. For supported layered flowcharts, Soft rounds the corners of orthogonal connectors and Technical uses sharp bends. Complex graphs retain the Mermaid layout. Soft distinguishes flowchart endpoints and common decision branches. It colors sequence messages by sender and adds role icons to short participant labels. Original keeps neutral Mermaid styling on a white sheet. HTML exports embed static diagrams and PDF uses a light palette.
- Diagrams allow up to 40,000 characters and 500 edges. External resources, configuration directives and click scripts are disabled. Static SVG illustrations within the document folder are limited to 4 MiB. HTML labels, references and animated content may be simplified during sanitization.

## Recent reading and updates

- Press **Cmd+Shift+H / Ctrl+Shift+H** to search by name, path or type. Use the arrow keys and Enter to resume. Home shows up to six files with pins first, progress for long documents and page counts for PDFs.
- The list groups files by local date. Relocate missing files using the file picker. File pins are independent of tab pins.
- Keep up to 100 unpinned paths plus unlimited pins. Select a 7, 30 or 90 day retention period in history settings to prune old entries immediately. Pause to keep the list without recording visits or progress. Clearing preserves pins unless explicitly included. Removing entries leaves files intact.
- System integration is opt-in. It shares up to six paths with the macOS Dock or Windows Jump List, subject to system settings. Pausing or disabling integration withdraws the app list. The OS manages its own file history.

### In-app updates from v0.1.5

Install the latest release manually once if you have v0.1.4 or earlier. Settings offers separate switches for daily checks and background downloads, both on by default. No document paths or content are sent. You can cancel, retry, skip a version or open the release page.

After verifying the package signature, version and platform, choose to restart now or install on exit. Hiding the window in the tray does not count as exiting. A scheduled installation lasts for the current session. Quitting without installing discards the downloaded bytes. You may see a system permission prompt.

All document windows must approve the update. Resolve unsaved changes, conflicts or pending file operations first. With recent reading enabled, MarkPulse restores file tabs and reading positions on launch. Missing files and text files larger than 16 MiB may require manual reopening. The temporary update-session.json contains only file and view metadata and is removed on launch.

Choose DMG, EXE or MSI for manual installation. The .app.tar.gz files, signatures and latest.json are used by the updater. Update signatures are independent of OS publisher certificates and Apple notarization.

## Reading and editing

- Switch from a search hit or selection to source to edit at its end when the mapping is exact.
- Duplicate names show their parent directories. Search files across windows in the command palette. Drag to reorder, middle-click to close or right-click to pin. Bulk close skips pinned tabs.
- Follow local Markdown and PDF links, including heading anchors and `#page=4`. Destinations outside the document folder require confirmation.
- Hover over controls for hints and shortcuts. Adjust reading width, line height and paragraph spacing in Settings. In focus mode move the pointer to the top to reveal controls or press Escape to exit.
- Double-click a PDF to switch between page and width fit. Pinch to zoom, rotate pages, browse bookmarks and choose continuous, single or two-page layouts. Reopening reads the current file from disk and restores the reading position.

- Open or drop a PDF for read-only viewing. Use thumbnails, the page field, or arrow keys to navigate. Zoom, fit a page or its width, select text and search with Cmd+F or Ctrl+F. Press Enter or Shift+Enter to navigate matches.
- PDF input is limited to 128 MiB and 5,000 pages. Password entry, OCR, annotations and interactive forms are unavailable. MarkPulse registers as an alternate viewer.
- Use the white sheet button to read the current Markdown tab on white paper without changing theme preferences. Double-click an empty area of the title bar to maximize or restore the window.

## What works today

- Open `.md`, `.markdown`, `.mdown` and `.mkd` files from the desktop, a file picker, the command line or a window drop.
- Read tables, footnotes, task lists, strikethrough, links, highlighted code with a copy button, and relative images within the document directory.
- Switch tabs, move a draft into a separate window and reopen a file to focus its existing tab.
- Save UTF-8 documents using a temporary file and an atomic replacement. Unmodified tabs reload on external changes. If you have edits, keep the buffer, reload, or save a copy. The app checks the disk version again before replacing it.
- Try [the rich document sample](tests/fixtures/stage3.md) for a source-linked split view, outline, collapsible frontmatter, math and Mermaid diagrams.
- Paste or drop an image in the Markdown source pane to save it under the document’s assets/ directory and insert a relative link. Images are limited to 32 MiB. Undoing the insertion leaves the image file intact.
- Right-click a tab to reveal the document in Finder or File Explorer, copy its path, or rename it in place. F2 selects the name without the extension. Renaming keeps unsaved edits in memory and refuses to overwrite an existing file.
- Export the current buffer, including unsaved changes, to standalone HTML or PDF. HTML keeps the theme colors and collapsible frontmatter. PDF uses light print styles and expands frontmatter. Review metadata and embedded local images before sharing.
- The interface is in Simplified Chinese.

## Text files

The same editor can read and save UTF-8 text, logs, JSON/JSONC, CSV/TSV, YAML, TOML, XML, INI, dotfiles, source code and patches. Use **All files** for unknown extensions or extensionless paths. Markup in a text or HTML file stays literal. Files over 16 MiB require confirmation. The editor rejects binary formats, Office documents and non-UTF-8 input. CSV and TSV readers support sticky headers, multiline records, search and split editing. JSON and JSONC support folding, error locations and undoable formatting.

## Installation

Requires macOS 13 or later on Apple Silicon or Intel, or Windows x64 with WebView2. [Release packages](https://github.com/LovelyYuumi/MarkPulse/releases/latest) have no publisher signature or Apple notarization. Quit the app before updating. Review the scripts before executing them. The SHA-256 manifest checks download integrity and does not authenticate the publisher.

### Option 1 · One command (recommended)

**macOS** · Open Terminal. The [script](scripts/install.sh) detects Apple Silicon or Intel and installs into /Applications or ~/Applications. It clears extended attributes including quarantine on the verified staged app. To pin a version, replace the final `bash` with `VERSION=v0.2.0 bash`.

```bash
curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/MarkPulse/main/scripts/install.sh | bash
```

**Windows x64** · Open PowerShell. The [script](scripts/install.ps1) runs the NSIS installer. Optionally set `$env:VERSION = 'v0.2.0'` and/or `$env:SILENT = '1'` first. Close that shell afterwards to discard the variables.

```powershell
irm https://raw.githubusercontent.com/LovelyYuumi/MarkPulse/main/scripts/install.ps1 | iex
```

### Option 2 · Download manually

Open [Releases](https://github.com/LovelyYuumi/MarkPulse/releases), expand **Assets** and download the installer and SHA256SUMS.

- **Mac** · Choose `MarkPulse-v0.2.0-macos-aarch64.dmg` for Apple Silicon or `MarkPulse-v0.2.0-macos-x64.dmg` for Intel. Compare `shasum -a 256 <file>` against the manifest. Open the disk image, drag MarkPulse.app into Applications and eject the volume. For a trusted, verified unsigned build, review [Apple’s guidance](https://support.apple.com/guide/mac-help/mh40616/mac). Only if you intend to remove quarantine and other extended attributes, run `xattr -cr /Applications/MarkPulse.app` on this app alone.
- **Windows** · Choose `MarkPulse-v0.2.0-windows-x64-setup.exe` or `MarkPulse-v0.2.0-windows-x64.msi`. Compare `Get-FileHash <file> -Algorithm SHA256` against the manifest, then open the installer. If SmartScreen warns about reputation, check **More info**. Proceed only for a verified, trusted file when permitted by device policy. Stop on a threat or checksum mismatch. Never disable system protection.

### Uninstall and data

Save your files and quit. Move MarkPulse.app from Applications or ~/Applications to Trash, or use Windows Settings → Apps → Installed apps → MarkPulse → Uninstall. Your documents stay where you saved them. Preferences are stored in settings.json inside the configuration directory. The same directory holds `recent.json` for paths, visit times, pins, reading positions and retention settings, and `updates.json` for the update preference, last successful check and skipped version. Neither document text nor search terms are saved there. After backing up, you may remove the app-specific directories if present.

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
| Rename / reveal file | F2 / ⇧⌘R | F2 / Ctrl+Shift+R |
| Recent reading | ⇧⌘H | Ctrl+Shift+H |
| All tabs / Focus mode / Back | ⇧⌘A / ⇧⌘F / ⌘[ | Ctrl+Shift+A / Ctrl+Shift+F / Ctrl+[ |
| Export HTML / PDF | ⇧⌘E / ⌥⌘P | Ctrl+Shift+E / Ctrl+Alt+P |
| Move tab to window | ⇧⌘D | Ctrl+Shift+D |
| Close tab | ⌘W | Ctrl+W |
| Select a tab | ⌘1…9 | Ctrl+1…9 |
| Next / previous tab | Ctrl+Tab / Ctrl+Shift+Tab | Ctrl+Tab / Ctrl+Shift+Tab |
| Reopen closed file | ⇧⌘T | Ctrl+Shift+T |
| Split view | ⌘\ | Ctrl+\ |
| Outline | ⇧⌘O | Ctrl+Shift+O |
| Find / replace | ⌘F / ⌥⌘F | Ctrl+F / Ctrl+H |
| Next / previous in Find | Enter / ⇧Enter | Enter / Shift+Enter |
| Command palette | ⌘K or ⇧⌘P | Ctrl+K or Ctrl+Shift+P |
| Shortcut reference / settings | ⌘/ or ⌘, | Ctrl+/ or Ctrl+, |
| Theme gallery / toggle motion | ⇧⌘L / ⌥⌘L | Ctrl+Shift+L / Ctrl+Alt+L |
| Increase / decrease / reset font size | ⌘= / ⌘- / ⌘0 | Ctrl+= / Ctrl+- / Ctrl+0 |
| Global hide / show | ⌥⇧M | Alt+Shift+M |

Use Space and Shift+Space to page through a document. Enable J/K scrolling in settings.

## Themes and windows

![One document shown in ten themes](docs/images/themes.gif)

[Paper White](docs/images/white.png) · [Cyber Neon](docs/images/neon.png) · [Aurora Glass](docs/images/aurora.png)

Paper White, Warm Sepia, Graphite, Midnight OLED and Nordic Mist are static. Cyber Neon, Aurora Glass, Deep Space, Retro CRT and Sakura Drift offer full, light or color-only effects. Motion stops when the window loses focus or the system requests reduced motion.

Preview a theme with the arrow keys, press Enter to apply or Escape to cancel. Star one theme per group and switch favorites in the gallery. Settings also allow closing to the tray and recording a new global shortcut. Press it again within ten seconds to verify it before replacing the old binding.

[Performance and verification](docs/stage4-verification.md) · [design notes in Chinese](docs/architecture.zh-CN.md) and [contributing](CONTRIBUTING.md).

[MIT license](LICENSE) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/LovelyYuumi/MarkPulse/issues/new/choose)
