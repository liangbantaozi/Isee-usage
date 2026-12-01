# IseeUsage

**IseeUsage** 是一款采用 **Coldy 极寒美学** 风格的 Windows x64 独立便携 AI 额度监控托盘应用，基于 Tauri 2 + React + Rust 构建，让你无需频繁切换多个网页后台即可在系统托盘中快速掌握常用 AI 工具的额度与重置窗口。

## 项目定位与上游基线

- **产品形态**：Windows x64 单文件独立便携 `.exe`，无需安装程序，开箱即用。
- **视觉风格**：Coldy 极寒美学（浅色「冰川雪原」+ 深色「冰岛黑沙滩」+ 低额度篝火微光告警），聚焦精简高效的托盘面板与设置体验。
- **源码仓库**：[liangbantaozi/Isee-usage](https://github.com/liangbantaozi/Isee-usage)
- **上游来源**：
  - Windows 桌面端基线：[nesszer/Win-CodexBar](https://github.com/nesszer/Win-CodexBar)
  - 原始 macOS 项目：[steipete/CodexBar](https://github.com/steipete/CodexBar)
- **固定基线 Commit**：`v0.70.0`（`f0b45ed422513eaf3e58ef0e321e1b02424547be`）

## 当前支持平台（v0.3.4）与后续规划

| 平台 | 当前状态 | 探测与接入方式 | 说明 |
| --- | --- | --- | --- |
| **Google（Antigravity）** | 已实现 | 本地运行时只读探测 | 支持实时剩余额度百分比、模型配额与重置时间展示 |
| **Google（Gemini 桌面端 / 网页版）** | 已实现（支持多账号） | 本地 Gemini 桌面端只读会话 + 多账号 Cookie | 独立于 Antigravity，支持 5 小时窗口、7 天总配额及同卡片内多账号折叠展示 |
| **Codex** | 已实现（支持多账号） | 本地 CLI / 登录凭据 + 多账号管理 | 支持多额度池、重置时间及同卡片内多账号折叠展示 |

**已支持核心特性：**

- **Coldy 飞行帽品牌视觉与独立浮条**：统一面板、托盘与 EXE 飞行帽 Coldy 图标，支持独立浮条窗口稳定挂载显示。
- **同平台多账号折叠展示**：在精简设置中可为同一平台添加多个命名账号（支持 Gemini、Codex、Claude Code、豆包工作），托盘面板合并在同一张平台卡片内部折叠展示各账号独立额度与默认切换。
- **豆包工作官网入口**：提供 `https://www.doubao.com/work` 直达入口与客户端内查看引导。

**后续迭代计划（测试验证后逐步上传更新）：**

- **豆包工作个人版额度读取**：攻克豆包桌面个人版额度读取与外部入口兼容，并无缝接入已就绪的多账号展示。

> 说明：IseeUsage 仅在本地按需读取你已登录客户端的只读状态，不上传任何账号信息、Cookie、Token 或真实额度响应。

## 便携数据目录与零 C 盘写入机制

为满足**零 C 盘污染**与**单目录绿色便携**，IseeUsage 在运行时采用便携目录隔离策略：

- **本地数据目录**：配置、缓存与运行日志默认保存在可执行文件同级的 `.\data\` 目录下，清理时直接删除程序所在文件夹即可，不在系统盘残留配置。
- **WebView2 数据重定向**：启动时自动通过 `WEBVIEW2_USER_DATA_FOLDER` 将 WebView2 用户数据目录定向到程序同级 `.\data\webview2\`，避免在 C 盘 `%LOCALAPPDATA%` 写入浏览器缓存。

## 下载与校验

前往本仓库的 [GitHub Releases](https://github.com/liangbantaozi/Isee-usage/releases) 页面下载对应版本资产：

- 便携程序：`IseeUsage-<version>-windows-x64-portable.exe`
- 校验文件：`IseeUsage-<version>-windows-x64-portable.exe.sha256`

在 Windows PowerShell 中校验 SHA-256：

```powershell
Get-FileHash .\IseeUsage-<version>-windows-x64-portable.exe -Algorithm SHA256
Get-Content .\IseeUsage-<version>-windows-x64-portable.exe.sha256
```

比对输出的哈希值完全一致后即可直接双击运行。

## 构建与发布

### 方式一：GitHub Actions 零 C 盘云端构建（推荐）

仓库已内置 [`.github/workflows/build-portable-release.yml`](.github/workflows/build-portable-release.yml)，在 `windows-latest` Runner 上完成全量测试、Rust Clippy 检查、Tauri Release 编译与便携包打包，完全不占用本地 C 盘空间：

- **自动发布（Tag 触发）**：推送 `v*` 标签（例如 `v0.1.0`），自动构建、上传 Workflow Artifact 并通过 `gh release create` 发布 GitHub Release。
- **手动触发（`workflow_dispatch`）**：在 GitHub Actions 页面手动运行 `Build Portable Release`，支持传入：
  - `version`：自定义便携包版本号（留空时自动读取 `apps/desktop-tauri/src-tauri/tauri.conf.json` 中的 `version`）。
  - `publish_release`：勾选 `true` 时同步创建或更新对应版本的 GitHub Release；保持 `false` 则仅生成可下载的 Workflow Artifact。

### 方式二：Windows 本地构建与打包

前置环境（与 CI 保持一致）：

- Windows x64 + Visual Studio C++ Build Tools（MSVC）
- Rust stable（`x86_64-pc-windows-msvc`）
- Node.js `24.18.0` + `pnpm`（版本由 `apps/desktop-tauri/package.json` 的 `packageManager` 固定）

为避免在 C 盘产生大型 Rust 构建产物，建议先将 `CARGO_TARGET_DIR` 指向非系统盘目录（例如 `D:\cargo-target\iseeusage`）：

```powershell
# 1. 可选：将 Cargo 构建输出重定向到非 C 盘目录
$env:CARGO_TARGET_DIR = "D:\cargo-target\iseeusage"

# 2. 前端依赖安装、测试与构建
pnpm --dir apps/desktop-tauri install --frozen-lockfile
pnpm --dir apps/desktop-tauri test
pnpm --dir apps/desktop-tauri run build

# 3. Rust 后端与 Tauri 壳测试及静态检查
cargo test --manifest-path rust/Cargo.toml
cargo test --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml
cargo clippy --manifest-path rust/Cargo.toml --all-targets -- -D warnings
cargo clippy --manifest-path apps/desktop-tauri/src-tauri/Cargo.toml --all-targets -- -D warnings

# 4. Tauri Release 构建（仅生成独立 exe，不打安装包）
pnpm --dir apps/desktop-tauri run tauri:build

# 5. 生成独立便携包与 SHA-256 校验文件（输出到 release/）
.\scripts\package-portable.ps1 -Version "0.1.0" -OutputDir "release"
```

打包完成后，可在 `release/` 目录获得：

- `IseeUsage-<version>-windows-x64-portable.exe`
- `IseeUsage-<version>-windows-x64-portable.exe.sha256`

## 仓库安全与隐私约定

- `.gitignore` 已显式忽略本机工具链与运行数据（`.toolchain/`、`data/`、`PROGRESS.md`、`release/`、`dist/`、`target/`、`node_modules/`）以及敏感文件（`*.log`、`*.sqlite*`、`*cookies*`、`*credentials*`、`*auth.json`、`*hub_*.json`）。
- 请勿将任何真实账号、Cookie、Token、API Key 或额度响应原文提交到代码仓库或 Issue 中。

## 许可证与上游版权声明

本项目沿用上游的 **MIT License**，完整许可条款见根目录 [LICENSE](./LICENSE)。

- 上游原始版权：`Copyright (c) 2025 Peter Steinberger`（[steipete/CodexBar](https://github.com/steipete/CodexBar)）
- Windows 移植基线贡献：[nesszer/Win-CodexBar](https://github.com/nesszer/Win-CodexBar) 及其贡献者（基线 `v0.70.0` / `f0b45ed422513eaf3e58ef0e321e1b02424547be`）
