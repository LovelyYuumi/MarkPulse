简体中文 · [English](README.md)

<img src="src-tauri/icons/128x128.png" alt="" width="80" align="left">

# MarkPulse

为 macOS 与 Windows 设计的 Markdown 阅读与源码编辑器。双击文件先读正文，按 **⌘E** 或 **Ctrl+E** 进入源码。文档留在原来的目录中，无需建库或导入。

**开发预览版** · MIT · Tauri 2 · Svelte 5 · CodeMirror 6

## 当前功能

- 通过系统打开、文件选择器、命令行或窗口拖放载入 `.md`、`.markdown`、`.mdown` 和 `.mkd` 文件。
- 阅读表格、脚注、任务列表、删除线、链接、可复制的高亮代码块与文档目录内的相对路径图片。
- 在标签之间切换，或将草稿移到独立窗口。再次打开同一文件会聚焦已有标签。
- 使用同目录临时文件和原子替换保存 UTF-8 文档。保存前检查磁盘版本，若外部已修改，请另存为后比较两份文件。
- 当前界面为简体中文。预览阶段建议使用重要文档的副本试用。

## 本地运行

尚未发布预编译安装包。请准备 Node.js 24、pnpm 12.23.0、稳定版 Rust 和对应平台的 [Tauri 环境](https://v2.tauri.app/start/prerequisites/)。

```sh
git clone https://github.com/LovelyYuumi/MarkPulse.git
cd MarkPulse
pnpm install --frozen-lockfile
pnpm tauri dev
```

打开[示例文档](tests/fixtures/first.md)试读。macOS 使用 `pnpm tauri build --bundles app`，Windows 使用 `pnpm tauri build --bundles nsis,msi`。产物位于 `src-tauri/target/release/bundle/`，本地构建没有正式发行签名。

在 macOS 的 Finder 中选择「显示简介 → 打开方式 → 全部更改」，或在 Windows 的「设置 → 应用 → 默认应用」里选择 MarkPulse。

## 快捷键

| 操作 | macOS | Windows |
| --- | --- | --- |
| 新建标签 / 窗口 | ⌘N / ⇧⌘N | Ctrl+N / Ctrl+Shift+N |
| 打开 | ⌘O | Ctrl+O |
| 阅读 / 源码 | ⌘E | Ctrl+E |
| 保存 / 另存为 | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| 将标签拆到新窗口 | ⇧⌘D | Ctrl+Shift+D |
| 关闭标签 | ⌘W | Ctrl+W |
| 选择标签 | ⌘1…9 | Ctrl+1…9 |
| 下一页签 / 上一页签 | Ctrl+Tab / Ctrl+Shift+Tab | Ctrl+Tab / Ctrl+Shift+Tab |

## 主题计划

当前内置 **Paper White 纸白**。后续的简约主题包括暖纸、静谧深灰、午夜纯黑、北欧冷雾。特效主题计划推出赛博霓虹、极光流体、深空星轨、复古终端和落樱光斑。

<!-- 主题画廊截图与动态演示将在主题实装后加入。 -->

分屏同步滚动、命令面板、全局快捷键、文件监听、数学公式、图表、图片插入和导出仍在规划中。详见[架构设计](docs/architecture.zh-CN.md)和[贡献指南](CONTRIBUTING.md)。

[MIT 许可证](LICENSE) · [变更日志](CHANGELOG.md) · [反馈问题](https://github.com/LovelyYuumi/MarkPulse/issues/new/choose)
