<p align="center"><img src="public/logo-mark.png" width="128" alt="Folio logo" /></p>
<h1 align="center">Folio</h1>
<p align="center">面向个人摄影工作室的只读、多系列视觉档案库（Synology DSM 7 / Node.js v26）。</p>
<p align="center"><a href="docs/README.en.md">English</a></p>

## 这是什么

Folio 是一个运行在 Synology DSM 7 用户态 Node.js v26 上的只读摄影与影片档案 Web 应用，采用“主体（Subject）→ 专辑/影片（Shoot / Film）→ 帧图（Frame）”三层结构组织个人摄影工作室的本地媒体库。仓库本身不包含任何真实媒体文件；开发与自动化测试均使用本地隔离的合成数据。

## 功能

- **只读与安全隔离**：严格只读访问 `MEDIA_ROOT`，所有媒体读取均做 `realpath` 前缀校验以阻断软链与路径穿越。
- **双层访问控制**：支持本地 PIN 会话锁（默认 `0000`，支持 HttpOnly Cookie 与 Bearer Token），并自动识别 Cloudflare Access 请求头（`Cf-Access-Jwt-Assertion` / `Cf-Access-Authenticated-User-Email`）在侧栏展示用户头像与身份。
- **多系列可扩展**：通过 `SeriesAdapter`（内置 `StudioSeriesAdapter` 与正则驱动的 `GenericSeriesAdapter`）与 `DATA_DIR/series.json` 覆盖配置扩展新系列，无需改动扫描器或前端代码。
- **持久化索引与缩略图缓存**：索引持久化到 `DATA_DIR/index.json`（启动热加载、缺失或 schema 升级时异步扫描、支持手动刷新）；按需生成 JPEG 缩略图缓存（并发上限 2，`ffmpeg` → `convert` → 原图降级）。
- **流式影片与暗房看图**：原生 MP4 Range 播放，WMV/AVI 在具备 `libx264`/`aac` 时按需转码（不支持时返回 415 但保留原文件下载）；全屏暗房 Lightbox 支持缩放、拖拽、触控滑动、幻灯片、胶片条与原图下载。
- **Basalt 桌面与移动体验**：基于 `@nocoo/basalt` 构建 L0–L3 哑光浮岛壳层、响应式侧栏抽屉、视口按需动态加载与明暗主题切换。

## 使用

项目交付分离的纯 DSM 7 桌面入口套件壳与用户态运行时包：

- **构建用户态运行时包**（日常更新仅需部署此包）：

```sh
bun run build:runtime
```

将生成的 `dist-spk/folio-runtime-0.3.0.tar.gz` 解压至目标目录并直接用 Node.js v26 启动（无 `node_modules` 或原生扩展依赖）：

```sh
PORT=8868 HOST=0.0.0.0 MEDIA_ROOT=/volume1/archive DATA_DIR=/absolute/user/data node server/index.mjs
```

- **构建 DSM 7 桌面入口 SPK 壳**（仅在应用名称或入口 URL 变更时重建）：

```sh
bun run build:spk
```

## 开发

运行前提：Bun `1.5.0`、Node.js `v26`、`ffmpeg`（用于派生图标与本地样例影片）。

```sh
bun install --frozen-lockfile
git config core.hooksPath .githooks
bun run build
bun run dev:local
```

`bun run dev:local` 会在 `.local/dev-fixture` 下生成隔离的个人摄影工作室演示数据（本地缓存免费摄影图集）并监听 `127.0.0.1:7074`（配合本机 Caddy 域名 `https://folio.dev.hexly.ai`，默认 PIN `0000`）。切勿将本地开发或测试指向真实 NAS 目录。

## 测试

```sh
bun run check
bun run test:unit:coverage && bun run check:coverage
bun run test:integration
bun run test:browser
bun run test:package
```

- `test:unit:coverage`：运行领域层、ViewModel 与组件单测（L1）。
- `test:integration`：运行真实 HTTP、PIN、热/冷扫描、缩略图与 Range 流集成测试（L3）。
- `test:browser`：构建并运行 Playwright 多视口端到端验证（L4，需要 Chromium）。
- `test:package`：验证 SPK 确定性结构与独立用户态 runtime 包启动冒烟（P1）。

## 技术栈

- **前端**：React 19、TypeScript 5.9、Vite 7、`@nocoo/basalt` `3.10.0`（MVVM 分层架构）。
- **后端**：零外部运行时依赖的原生 Node.js v26 ESM HTTP 服务与领域扫描器。
- **工具链与验证**：Bun 1.5+（包管理、格式化、静态检查、类型检查、单测与 LCOV）、Playwright、GitHub Actions（`nocoo/base-ci`）。

## 文档

- [English README](docs/README.en.md)
- [产品说明](PRODUCT.md)
- [设计规范](DESIGN.md)
- [项目手册（AGENTS.md）](AGENTS.md)
- [事故复盘](Retrospective.md)

## 许可证

本仓库尚未添加许可证文件（所有权利保留）。
