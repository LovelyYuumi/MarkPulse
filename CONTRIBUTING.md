# Contributing to MarkPulse

Read the [setup guide](README.en.md#local-development) and [design notes](docs/architecture.zh-CN.md). The project focuses on opening, reading and editing local Markdown files. For a new feature or theme, describe the intended workflow in an issue before making broad changes.

## Local checks

Use pnpm with the committed lockfile and a stable Rust toolchain with rustfmt and Clippy.

```sh
pnpm format:check
pnpm lint
pnpm check
pnpm test
pnpm build
cd src-tauri
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

For file-handling changes, use disposable fixtures to cover UTF-8 BOM, LF, CRLF, paths with spaces and Unicode, external changes and failed saves. Test unsaved edits when moving tabs and closing windows. Check app associations in a packaged build and report the platforms you actually tested.

## Pull requests

- Keep changes focused. Include a short description, test results and any remaining platform gaps.
- Include before and after images for UI changes. Check keyboard focus and text contrast.
- Never include tokens, signing material, unrelated local paths or private documents in reports.
- Contributions are distributed under the [MIT license](LICENSE).
