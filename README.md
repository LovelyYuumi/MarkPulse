[简体中文](README.zh-CN.md) · English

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

## Try it

Prebuilt installers have not been published. Build locally with Node.js 24, pnpm 12.23.0, stable Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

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
