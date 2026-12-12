# MarkPulse 0.1.0 · 验证记录

## 文件与导出

- Rust 测试在临时目录验证文件名、同名拒绝、重命名后的保存和去重、跨窗口归属、外部修改、删除与换行保护。界面测试使用模拟 IPC，覆盖 F2 选区、重命名失败、脏标签、定位文件的命令与导出快照。
- 在 Apple Silicon 的原生 WebView 内导出包含中英文、YAML、行内与块级公式、Mermaid、代码块、图片和 85 段附加文字的样本。测试使用固定的本地图片和临时输出路径，跳过保存对话框。HTML 含内嵌 PNG、SVG 和 20 份 WOFF2 字体，不含脚本、远程图片或本机路径。A4 PDF 共 5 页，文字提取核对到元数据、85 段正文和末尾标记。
- CI 在 Apple Silicon 和 Windows 上使用独立测试程序调用应用的原生打印实现，检查输出签名与最小长度。Intel Mac 构建在 Apple Silicon 上交叉编译，挂载磁盘映像并核对架构。Windows 安装与卸载测试在临时托管机器执行，覆盖两种安装器及文本关联。

## 性能采样

下面是本地 Apple Silicon 上的一组读写样本。使用发布优化和打包的前端资源，窗口尺寸为 1050 × 760。基准程序每次启动新进程，通过测试命令读取临时文件，使用实际 Svelte、CodeMirror 和系统 WebView。30 次约 50 KB Markdown 的 Rust 入口至首个标题出现后下一帧，中位数 318 ms，P95 为 361 ms，1 次超过 500 ms，最长为 1,019 ms。

| 中英文样本 | 阅读滚动帧率 | 编辑至下一帧 P95 | 单次分屏预览更新 |
| --- | ---: | ---: | ---: |
| 5,000 行 | 60 fps | 17 ms | 123 ms |
| 10,000 行 | 60 fps | 17 ms | 174 ms |

每个长文样本包含标题、列表、普通段落及代码围栏。滚动采集 100 帧，源码视图连续插入 40 次并核对内容，再切换分屏输入标记，等待右侧出现标记。预览延迟包含 85 ms 防抖。长文分屏或大纲更新在 65,536 个 UTF-16 代码单元以上尝试使用 Worker，共用一次解析，丢弃旧版本结果。Worker 不可用时回退到主线程。

测量不包含进程创建、系统文件路由、单实例插件和全局快捷键初始化。processMs 包括启动与退出。渲染帧时间无法覆盖显示器实际响应、物理按键和输入法。托管机器的计时仅用于诊断。实体设备上从双击到正文可读的冷启动、空闲功耗、长时间特效帧率与峰值内存仍需专项测量。

### 复现

在根目录安装依赖后运行以下命令。基准测试会短暂打开多个独立测试窗口。Windows 可在可执行文件路径后添加 .exe。

```sh
pnpm build
cargo build --manifest-path src-tauri/Cargo.toml --locked --release --features tauri/custom-protocol --example reader_bench
node scripts/benchmark.mjs src-tauri/target/release/examples/reader_bench 30
cargo run --manifest-path src-tauri/Cargo.toml --locked --example pdf_smoke
```

## 发版边界

每份安装包都要小于 20,000,000 字节。发布工作流只接受与版本标签指向同一提交的成功 main 构建，并在上传前重新校验所有安装包。签名和公证未配置。未来启用时应使用受保护的 GitHub 环境管理证书与凭据，在生成校验和前完成平台签名和公证。

实际 Finder、资源管理器的选中文件效果、系统默认程序切换、第三方软件抢占快捷键以及实体 Intel Mac 上的使用体验仍需人工复核。不要将模拟 IPC 或 CI 编译当成交互验证。
