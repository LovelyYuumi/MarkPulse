简体中文 · [English](README.en.md)

<img src="src-tauri/icons/128x128.png" alt="" width="80" align="left">

# MarkPulse

为 macOS 与 Windows 设计的 Markdown 阅读与源码编辑器。双击文件先读正文，按 **⌘E** 或 **Ctrl+E** 进入源码。文档留在原来的目录中，无需建库或导入。

[**v0.2.0 下载**](https://github.com/LovelyYuumi/MarkPulse/releases/tag/v0.2.0) · MIT · Tauri 2 · Svelte 5 · CodeMirror 6

![MarkPulse 极光流体主题中的中英文笔记](docs/images/aurora.png)

[安装](#安装) · [快捷键](#快捷键) · [主题](#主题与窗口) · [本地运行](#本地运行)

## 文档查找与替换

按 **⌘F / Ctrl+F** 输入关键词，也可以先选中一段文字再按快捷键。当前结果用橙色突出，其他匹配项用黄色标记。在查找框里按 **Enter** 前往下一处，按 **Shift+Enter** 返回上一处。关闭查找栏即可清除标记。

![分屏查找示例，源码和预览都突出显示第 2 处关键词](docs/images/find-split.png)

- **阅读**按显示的文字查找，可以跨越加粗等行内样式。每个标签保留自己的查询。输入搜索词后，如果还没确认跳转，按 Esc 可以回到原来的位置。
- **源码和分屏**按原文计数。链接地址也可能匹配，所以右侧预览的标记可能更少。能确定对应位置时，两侧同步突出当前项。
- **替换**用 ⌥⌘F / Ctrl+H 打开，始终修改源码。比如阅读里的“关键词”在原文中写成 `关**键词**`，它就不是连续的源码。若无法准确定位，请用上下箭头按钮选择要替换的源码匹配项。全部替换可以一次撤销。
- **PDF** 支持查找可提取的文字，只读预览中不能替换。纯图片扫描件需要先做文字识别。

## 图表阅读

![MarkPulse 导出的路线流程图](docs/images/flowchart.png)

[打开图表示例](tests/fixtures/diagrams.md) · 把鼠标移到图表上或用 Tab 聚焦，可切换图表与源码、折叠、定位编辑或复制。阅读时的显示操作不会修改原文。

- **查图**。在大纲中切换到「图表」，或在命令面板搜索「图表目录」。点击条目跳到对应图表。语法错误会保留源码并提供行号和编辑入口。
- **看图**。点击图表、文内本地图片或数学公式放大。拖动平移，双击切换适合窗口与原始大小。支持触控板捏合、⌘ / Ctrl + 滚轮和 + / − / 0。放大后可拖动缩略地图，Esc 返回。矢量图放大上限 500%，超大图可按窗口缩小。
- **查找节点**。流程图支持悬停突出直接相连的上下游与连线。查看器中按 ⌘F / Ctrl+F 按名称或 ID 查找，按回车 / Shift+回车切换。仅对能识别节点的图形提供搜索。图表菜单可打开独立快照，方便边看边改。快照不跟随源码变化，最后一个主窗口关闭时一并关闭。
- **分享**。图表模式复制 PNG，源码模式复制 Mermaid 文本。「更多图表操作」可复制 SVG 代码、保存 PNG 或 SVG，选择 1× / 2× / 3× PNG 和主题、白色、透明背景。默认 2× 主题背景。超出 1,600 万像素或任一边大于 8,192 像素时，请降低倍率或选择 SVG。
- **风格**。设置 → 图表风格提供「柔和现代」「专业工程」「原始样式」。常见的分层流程图优先使用水平和垂直连线，柔和现代使用小圆角，专业工程使用直角。无法可靠排位时保留 Mermaid 布局。默认风格标出流程起止点和常见的判断分支，时序图按发送者区分消息颜色，为短名称添加角色图标。前两种跟随十套主题，深色下调整浅色节点亮度。原始样式使用白底中性主题。独立 HTML 内嵌静态图表，PDF 采用浅色排版。
- **限制**。图表最多 40,000 字符、500 条连线，停用外部资源、文档内配置和点击脚本。支持查看文档目录内不超过 4 MiB 的静态 SVG 图片，过滤脚本和外部引用。部分依赖 HTML 标签、外部字体、引用或动画的图形可能简化。

## 最近阅读与更新提醒

- 按 **⌘⇧H / Ctrl+Shift+H** 打开最近阅读。搜索文件名、目录或类型，用 ↑ ↓ 选择，回车打开。首页最多展示 6 份，固定项优先。长文显示阅读百分比，PDF 显示页码和总页数。
- 历史按本地日期分组。文件失效后可点「重新定位」，选择移动后的文件。固定阅读记录和固定窗口标签相互独立。
- 默认保留最近 100 份未固定文件，固定项不占名额。在历史面板右上角设置 7、30 或 90 天的清理期限。更改立即生效。暂停时保留旧列表并停止更新进度。清空默认保留固定项，可勾选一起清除。移除记录不会删除实际文件。
- 系统入口默认关闭。在历史设置里开启后，最多 6 个路径交给 macOS Dock 或 Windows 任务栏跳转列表，显示受系统策略控制。暂停或关闭后撤回 MarkPulse 提供的列表。操作系统自身的文件访问记录由系统管理。

### 应用内更新（v0.1.5 起）

使用 v0.1.4 或更早版本时，请先按下方说明手动升级一次。此后可在「设置 → 版本更新」分别控制每天检查和后台下载，默认均开启。检查与下载只访问官方发布资源，不上传文档路径和内容。

1. 发现新版后应用下载匹配的更新包，显示进度，核验签名、版本及平台。可取消、重试、跳过版本，或打开发行说明手动下载。
2. 验证通过后选择「立即重启更新」或「退出时安装」。后者仅本次运行有效，隐藏到托盘不会安装。系统可能要求确认权限。未选择安装时，退出会丢弃内存中的更新包。
3. 如果任何窗口有未保存的改动、外部冲突或正在处理文件，安装会暂停。请先处理文档，再重新选择安装时间。
4. 开启最近阅读时，下次启动会重新打开文件并恢复视图。已删除、不可读取或超过 16 MiB 的文本需手动处理。暂停最近阅读时不保存恢复路径。

手动安装请选 DMG、EXE 或 MSI。发布页的 .app.tar.gz、.sig 和 latest.json 由应用使用。更新包签名与操作系统的发行证书和公证是独立的。


## 阅读与编辑

- 在阅读中选词或查找，切到编辑后光标落在可准确定位的文字末尾。
- 同名标签补充上级目录，按 ⌘K / Ctrl+K 搜索文件和路径，可跨窗口切换。拖动标签排序，右键固定或批量关闭，中键关闭当前点击的标签。批量关闭跳过固定标签。
- 点击 Markdown 中指向 Markdown 或 PDF 的相对链接可在应用内打开，支持标题和 `#page=4`。目标位于当前目录外时会先询问。
- 鼠标停留在图标上查看提示与快捷键。设置中可调整阅读宽度、行距和段距。专注模式下把鼠标移到窗口顶部显示工具栏，按 Esc 退出。
- 双击 PDF 在整页和适宽间切换，支持触控板缩放、旋转、书签、单页、连续和双页浏览。恢复关闭的标签时会重新读盘并尽量还原阅读位置。

- 在「打开文件」中选择 PDF，或将它拖入窗口。点击缩略图、输入页码后按回车，或用左右方向键翻页。支持适合宽度、适合整页、缩放、选择并复制文字。按 ⌘F / Ctrl+F 查找，回车与 Shift+回车切换结果。扫描件没有可提取文字时无法查找。
- PDF 只读，限 128 MiB 和 5,000 页。暂不提供密码输入、OCR、批注和表单填写。系统「打开方式」把 MarkPulse 列为备选，保留原默认程序。
- Markdown 纯阅读模式使用居中纸面。点击标题栏的「白纸阅读」可让当前标签临时使用白底黑字，再点一次恢复主题配色。双击标题栏空白处可最大化或还原窗口。

## 当前功能

- 双击或拖入 Markdown 文件即可阅读，也可用文件选择器、命令行和系统「打开方式」打开其他 UTF-8 文本。
- 阅读表格、脚注、任务列表、删除线、链接、可复制的高亮代码块与文档目录内的相对路径图片。
- 在标签之间切换，或将草稿移到独立窗口。再次打开同一文件会聚焦已有标签。
- 监测外部修改。未修改的标签自动重载，有本地编辑时可保留、重新加载或另存为。覆盖前重新核对磁盘版本，使用同目录临时文件和原子替换。
- Markdown 分屏按源码行双向定位，拖动中线调整宽度，双击恢复等分。大纲、折叠的 YAML Frontmatter、KaTeX 公式和 Mermaid 图表可用[示例文档](tests/fixtures/stage3.md)试读。
- 在 Markdown 源码区粘贴或拖入图片，保存到文档同级的 `assets/` 并插入相对链接。单张图片上限 32 MiB，未命名文档会先提示保存。撤销插入不会删除已保存的图片。
- 右键点击文件标签，选择「在 Finder 中显示」或「在文件资源管理器中显示」定位原文件。也可以复制路径、按 F2 重命名。默认选中文件名并保留扩展名。重命名保留未保存的编辑，不会替你保存或覆盖同名文件。
- 在文件菜单导出独立 HTML 或 PDF，包含操作当时尚未保存的内容。HTML 保留主题配色和可折叠的 Frontmatter，PDF 使用适合打印的浅色排版并展开 Frontmatter。二者都包含可读取的本地图片、公式和静态图表。导出前请检查文档元数据和图片是否适合分享。
- 当前界面为简体中文。

## 支持的文件

| 文件 | 当前阅读体验 |
| --- | --- |
| Markdown · `.md`、`.markdown`、`.mdown`、`.mkd` | 排版阅读，按 ⌘E / Ctrl+E 编辑源码 |
| 纯文本、日志 · `.txt`、`.log` | 保留缩进、换行和原始标记，常见日志级别着色 |
| 结构化文本 · JSON、JSONC、YAML、TOML、XML、INI、`.env` | 高亮原文，JSON 和 JSONC 可折叠、定位语法错误和格式化。保留注释和原始数字精度 |
| CSV、TSV | 固定表头、横向滚动、查找与双栏编辑。支持带引号的分隔符和跨行记录 |
| 代码与补丁 · JS、TS、Python、Rust、Go、Shell、SQL、CSS、HTML、Diff 等 | 只读源码，按需加载语言高亮 |
| 无扩展名或其他后缀 | 在打开面板选「所有文件」，按 UTF-8 纯文本读写 |

所有文本类型共用读写切换、保存保护、标签和窗口。超过 16 MiB 时先询问是否加载全文。较长的非 Markdown 文件会跳过高亮，直接显示原文。不能打开 Office 文档、音视频、非 UTF-8 或包含 NUL 的文件。不会把代码文件注册为 IDE 的替代默认程序。

## 安装

> 支持 macOS 13 及以上版本（Apple Silicon 和 Intel），以及安装了 WebView2 的 Windows x64。当前版本尚未使用正式发行证书签名或通过 Apple 公证。请从[官方发布页](https://github.com/LovelyYuumi/MarkPulse/releases/latest)核对来源。

### 方式一 · 一键安装命令（推荐）

请先退出正在运行的 MarkPulse。下列命令会直接执行仓库 main 分支上的脚本。建议先阅读 [macOS 脚本](scripts/install.sh) 或 [Windows 脚本](scripts/install.ps1)。脚本按同一版本的 `SHA256SUMS` 核对安装包，校验不匹配会停止。校验和不能替代发行者签名。

**macOS** · 打开「终端」，运行以下命令安装最新稳定版。

```bash
curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/MarkPulse/main/scripts/install.sh | bash
```

脚本识别 Apple Silicon 或 Intel，下载并挂载 DMG，校验应用标识与版本，然后复制到 `/Applications`。没有写权限时使用 `~/Applications`。脚本会对暂存的 MarkPulse.app 执行 `xattr -cr -s`，清除包括隔离标记在内的扩展属性，不修改全局 Gatekeeper 设置。完成后在「应用程序」里启动 MarkPulse。

需要指定版本时，把变量传给管道右侧的 Bash。

```bash
curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/MarkPulse/main/scripts/install.sh | VERSION=v0.2.0 bash
```

**Windows x64** · 打开 PowerShell，运行以下命令并按安装向导操作。安装完成后从开始菜单打开 MarkPulse。

```powershell
irm https://raw.githubusercontent.com/LovelyYuumi/MarkPulse/main/scripts/install.ps1 | iex
```

可选的版本与静默模式可以独立使用。下面的示例安装指定版本，向 NSIS 传入 [静默参数 /S](https://nsis.sourceforge.io/Docs/Chapter3.html)。去掉第一行使用最新版，去掉第二行显示安装向导。

```powershell
$env:VERSION = 'v0.2.0'
$env:SILENT = '1'
irm https://raw.githubusercontent.com/LovelyYuumi/MarkPulse/main/scripts/install.ps1 | iex
Remove-Item Env:VERSION, Env:SILENT -ErrorAction SilentlyContinue
```

### 方式二 · 从 GitHub Releases 手动下载安装包

1. 打开 [Releases](https://github.com/LovelyYuumi/MarkPulse/releases)，展开目标版本的 **Assets**。选择下表中的一个安装包，同时下载同版本的 `SHA256SUMS`。不要下载 Source code 压缩包。
2. 在下载目录中计算安装包的 SHA-256，与清单中同名文件的值逐字核对。来源不明或校验失败时请停止。
3. 按对应平台的步骤安装。升级前先退出旧版。

| 设备 | 安装包名称示例 |
| --- | --- |
| Mac · Apple 菜单 → 关于本机 → 芯片为 Apple M 系列 | `MarkPulse-v0.2.0-macos-aarch64.dmg` |
| Mac · 处理器为 Intel | `MarkPulse-v0.2.0-macos-x64.dmg` |
| Windows x64 · 安装向导 | `MarkPulse-v0.2.0-windows-x64-setup.exe` |
| Windows x64 · MSI 安装包 | `MarkPulse-v0.2.0-windows-x64.msi` |

**macOS** · 在终端执行 `shasum -a 256 MarkPulse-v0.2.0-macos-aarch64.dmg`，按实际文件名替换。双击 DMG，将 MarkPulse.app 拖入「应用程序」，推出磁盘映像后再启动。

如果只因未签名或未公证而无法打开，优先按 [Apple 的说明](https://support.apple.com/zh-cn/guide/mac-help/mh40616/mac)在「系统设置 → 隐私与安全性」中确认来源。仅在已验证文件、信任该版本并了解清除隔离标记的影响时，才可对这个应用执行以下命令。装在个人目录时把路径改为 `"$HOME/Applications/MarkPulse.app"`。若系统报告恶意软件或文件损坏，请停止安装。

```bash
xattr -cr /Applications/MarkPulse.app
```

**Windows** · 在 PowerShell 执行 `Get-FileHash .\MarkPulse-v0.2.0-windows-x64-setup.exe -Algorithm SHA256`，按实际文件名替换。双击 EXE 或 MSI，二选一即可。若出现 [SmartScreen](https://learn.microsoft.com/windows/security/operating-system-security/virus-and-threat-protection/microsoft-defender-smartscreen/) 提醒，点击「更多信息」核对文件与发布者。只有在确认为信誉不足提示、来源及校验均可信且设备策略允许时才选择「仍要运行」。若报告威胁或组织策略禁止运行，请停止，不要关闭系统防护。

### 默认打开方式

macOS 在 Finder 中选中一份 Markdown 文件，打开「显示简介 → 打开方式」，选择 MarkPulse 并点击「全部更改」。Windows 在「设置 → 应用 → 默认应用」中搜索 `.md` 并选择 MarkPulse。偶尔查看日志或配置时，用右键「打开方式」即可，无需更改默认程序。

## 卸载与数据位置

先保存文档并退出。macOS 将 `/Applications/MarkPulse.app` 或 `~/Applications/MarkPulse.app` 移到废纸篓。Windows 在「设置 → 应用 → 已安装的应用」找到 MarkPulse，选择「卸载」。

原文档始终保留在你选择的目录。偏好更改写入应用配置目录下的 settings.json，不包含文档正文。更新时临时生成的 `update-session.json` 记录文件路径、窗口及阅读位置，下次启动读取后删除。同目录的 `recent.json` 保存路径、访问时间、固定状态、阅读位置和历史设置。`updates.json` 保存自动检查开关、最近成功检查时间和跳过的版本号。查找词只存于会话内。下表列出配置目录和可能由系统 WebView 创建的数据目录。它们可能不存在。若需彻底清理，请先核对并备份其中的内容，仅移除属于 MarkPulse 的目录，不要删除原文档或同级 `assets/`。

| 系统 | 应用配置 | WebView 数据与缓存 |
| --- | --- | --- |
| macOS | `~/Library/Application Support/io.github.lovelyyuumi.markpulse/` | `~/Library/WebKit/io.github.lovelyyuumi.markpulse/`、`~/Library/Caches/io.github.lovelyyuumi.markpulse/` |
| Windows | `%APPDATA%\io.github.lovelyyuumi.markpulse\` | `%LOCALAPPDATA%\io.github.lovelyyuumi.markpulse\` |

## 本地运行

请准备 Node.js 24、pnpm 12.23.0、稳定版 Rust 和对应平台的 [Tauri 环境](https://v2.tauri.app/start/prerequisites/)。

```sh
git clone https://github.com/LovelyYuumi/MarkPulse.git
cd MarkPulse
pnpm install --frozen-lockfile
pnpm tauri dev
```

打开[示例文档](tests/fixtures/first.md)试读。macOS 使用 `pnpm tauri build --bundles app`，Windows 使用 `pnpm tauri build --bundles nsis,msi`。产物位于 `src-tauri/target/release/bundle/`，本地构建没有正式发行签名。

## 快捷键

| 操作 | macOS | Windows |
| --- | --- | --- |
| 新建标签 / 窗口 | ⌘N / ⇧⌘N | Ctrl+N / Ctrl+Shift+N |
| 打开 | ⌘O | Ctrl+O |
| 阅读 / 源码 | ⌘E | Ctrl+E |
| 保存 / 另存为 | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| 重命名 / 定位文件 | F2 / ⇧⌘R | F2 / Ctrl+Shift+R |
| 导出 HTML / PDF | ⇧⌘E / ⌥⌘P | Ctrl+Shift+E / Ctrl+Alt+P |
| 将标签拆到新窗口 | ⇧⌘D | Ctrl+Shift+D |
| 关闭标签 | ⌘W | Ctrl+W |
| 选择标签 | ⌘1…9 | Ctrl+1…9 |
| 下一页签 / 上一页签 | Ctrl+Tab / Ctrl+Shift+Tab | Ctrl+Tab / Ctrl+Shift+Tab |
| 最近阅读 | ⇧⌘H | Ctrl+Shift+H |
| 全部标签 / 专注阅读 / 返回上篇 | ⇧⌘A / ⇧⌘F / ⌘[ | Ctrl+Shift+A / Ctrl+Shift+F / Ctrl+[ |
| 恢复最近关闭的文件 | ⇧⌘T | Ctrl+Shift+T |
| 切换分屏 | ⌘\ | Ctrl+\ |
| Markdown 大纲 | ⇧⌘O | Ctrl+Shift+O |
| 查找 / 替换 | ⌘F / ⌥⌘F | Ctrl+F / Ctrl+H |
| 查找框内下一处 / 上一处 | Enter / ⇧Enter | Enter / Shift+Enter |
| 命令面板 | ⌘K 或 ⇧⌘P | Ctrl+K 或 Ctrl+Shift+P |
| 快捷键速查 / 设置 | ⌘/ 或 ⌘, | Ctrl+/ 或 Ctrl+, |
| 主题画廊 / 特效开关 | ⇧⌘L / ⌥⌘L | Ctrl+Shift+L / Ctrl+Alt+L |
| 放大 / 缩小 / 重置 | ⌘= / ⌘- / ⌘0 | Ctrl+= / Ctrl+- / Ctrl+0 |
| 全局隐藏与唤出 | ⌥⇧M | Alt+Shift+M |

阅读时按 Space 向下翻页，Shift+Space 向上翻页。可在设置中开启 J / K 滚动。查找替换作用于原文，全部替换可以一次撤销。

## 主题与窗口

![同一篇文档在十套主题中的界面截图轮播](docs/images/themes.gif)

[纸白截图](docs/images/white.png) · [赛博霓虹截图](docs/images/neon.png) · [极光流体截图](docs/images/aurora.png)

纸白、暖纸、静谧深灰、午夜纯黑和北欧冷雾适合长时间读写。赛博霓虹、极光流体、深空星轨、复古终端和落樱光斑提供可选动态背景。

- 打开画廊，悬停或用方向键预览，回车应用，Esc 取消。每组点亮一颗星，再用画廊里的「切换收藏主题」在两组间切换。
- 选择完整、轻度或仅配色。系统启用减少动态效果或窗口失焦时，动态背景停止运行。
- 在设置中选择关闭时隐藏到托盘，或点击唤出组合键重新录制。10 秒内再次按下新组合验证，失败时保留旧键。托盘可显示所有窗口或退出应用。

[性能测试与验证范围](docs/stage4-verification.md) · [架构设计](docs/architecture.zh-CN.md) · [贡献指南](CONTRIBUTING.md)。

[MIT 许可证](LICENSE) · [变更日志](CHANGELOG.md) · [反馈问题](https://github.com/LovelyYuumi/MarkPulse/issues/new/choose)
