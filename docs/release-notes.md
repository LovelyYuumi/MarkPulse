## 轻量文件夹工作区与混合实时编辑

MarkPulse **v0.2.0** 带来三大核心升级，同时保持零建库、本地优先的轻量体验：

- **混合实时预览（Live Preview）**：打开文档仍默认进入安全「阅读」模式，按 **⌘E / Ctrl+E**（或点击「实时」）进入基于 CodeMirror 6 的所见即所得实时编辑——标题/引用/Alerts 实时排版、光标进入行才显现标记，支持直接编辑 GFM 表格单元格与增删行列、点击切换任务复选框、渲染本地图片、KaTeX 公式（自动隔离代码块内 `$$`）与 Mermaid 图表。原始「源码」与「双栏分屏」模式完整保留。
- **轻量文件夹工作区与统一侧栏**：无需建库，打开任意文件夹即可在可拖拽缩放的统一侧栏（**文件 / 大纲 / 图表 / 搜索**）中懒加载目录树、新建/重命名/移至废纸篓（回收站），并使用 Rust 多线程按需全文搜索直达目标行；工作区内相对路径图片与链接自动授权。
- **阅读、视觉与性能底座升级**：全 10 套主题语义化色彩令牌与字体切换（优化复古终端 CRT 与深空星轨配色）、增量块级 DOM 补丁、5 类 GitHub Alerts、可折叠 YAML Frontmatter 卡片、阅读模式可点击任务清单、大 CSV 虚拟滚动（`> 400` 行）、大 JSON 高性能直显（`> 512 KB`）、代码独立行号槽、查找栏全词/正则模式、可视化磁盘冲突对比，以及默认拦截并支持单文档按需放行的 HTTPS 远程图片安全代理。

## 升级方式

**v0.1.5 / v0.1.6 用户**可在「设置 → 版本更新」检查更新，下载并验证后选择立即重启或退出时安装。请先保存所有窗口中的改动。

**v0.1.4 或更早版本**请直接手动安装 v0.2.0，无需逐版升级。

## 选择安装包

- Apple Silicon Mac 选 macos-aarch64.dmg，Intel Mac 选 macos-x64.dmg。
- Windows x64 选 setup.exe 或 MSI，升级时沿用原安装类型。
- .app.tar.gz、.sig、latest.json 供内置更新器使用。手动下载请核对 SHA256SUMS。

本次更新包带有 MarkPulse 的更新签名。安装包尚无操作系统发行证书及 Apple 公证。

[安装说明](https://github.com/LovelyYuumi/MarkPulse#安装) · [English](https://github.com/LovelyYuumi/MarkPulse/blob/main/README.en.md) · [反馈问题](https://github.com/LovelyYuumi/MarkPulse/issues/new/choose)
