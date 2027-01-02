<p align="center"><img src="public/logo-mark.png" width="128" alt="Folio logo" /></p>
<h1 align="center">Folio</h1>
<p align="center">面向个人 NAS 的只读多域 SQLite 媒体与知识档案库（Synology DSM 7 / Node.js v26）。</p>
<p align="center"><a href="docs/README.en.md">English</a></p>

## 这是什么

Folio 是一个运行在 Synology DSM 7 用户态 Node.js v26 上的只读个人媒体与知识档案 Web 应用及 CLI 工具，基于内置 `node:sqlite` 统一索引 **Cinema**（影视）、**Moments**（照片时间轴）、**Galleries**（图库与人物）、**Books**（电子书）、**Courses**（视频课程）与 **Radio**（音频电台）六大模块。仓库不包含任何真实媒体文件；开发与测试均使用本地隔离的合成数据。

## 功能

- **六大内容域与收敛侧栏**：侧栏按 `Media`（Cinema / Moments / Galleries）、`Knowledge`（Books / Courses / Radio）与 `Personal`（Favorites / Bookmarks / Settings）三组组织，多子库模块内置页内切换条。
- **模块级 PIN 隐私保护**：单一 PIN + 可配置保护范围（`pinScopes`，支持按模块或单库勾选）。公开模块免解锁直达，受保护模块在主区域内联解锁，且服务端对搜索、收藏、缩略图、媒体流与设置写接口实施严格隔离。
- **按域归类的 Favorites & Bookmarks（支持笔记）**：红心 Favorites 与书签 Bookmarks（支持短笔记）覆盖全部内容域及单集/单课/单期，按 6 大模块分页筛选。
- **全局搜索（`⌘K` / `/`）**：跨六大内容域（含单集、单课、单期、电子书、模特别名与文件名）即时检索，未解锁模块自动过滤。
- **SQLite 单库与零原生依赖**：依托 Node.js v26 原生 `node:sqlite`（WAL 模式），所有实体、收藏、进度、设置与 30 天 PIN 会话均存储在 `DATA_DIR/folio.db`，Web 与 CLI 并发安全。
- **只读媒体与 NAS Bot CLI**：严格只读访问 `MEDIA_ROOT` 并强制 `realpath` 前缀校验；内置 `bin/folio.mjs`（支持 `--json`），配套 [skills/folio/SKILL.md](skills/folio/SKILL.md)。

## 使用

项目交付分离的纯 DSM 7 桌面入口套件壳与用户态运行时包：

- **构建用户态运行时包**（含服务端、前端与 `bin/folio.mjs` CLI）：

```sh
bun run build:runtime
```

将生成的 `dist-spk/folio-runtime-0.8.3.tar.gz` 解压至目标目录并直接用 Node.js v26 启动（无 `node_modules` 或原生扩展依赖）：

```sh
PORT=8868 HOST=0.0.0.0 MEDIA_ROOT=/volume1/archive DATA_DIR=/absolute/user/data node server/index.mjs
```

> **从旧版 JSON 升级说明**：本版本完全切换至 SQLite（`DATA_DIR/folio.db`），不读取旧版 `index.json` / `settings.json` / `series.json` 及浏览器旧 `localStorage` 收藏。首次部署前请先用 `folio config set pin <PIN>`、`folio config set mediaRoot <路径>` 与 `folio series` 配置好 PIN 与系列映射，再执行 `folio scan` 重建索引。

- **使用 `folio` CLI（供 SSH 运维或 NAS Bot 调用）**：

```sh
node bin/folio.mjs status --data-dir /absolute/user/data --json
node bin/folio.mjs scan --data-dir /absolute/user/data --json
node bin/folio.mjs models merge "clara" "clara lin" --dry-run --data-dir /absolute/user/data --json
node bin/folio.mjs search "Clara" --data-dir /absolute/user/data --json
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

`bun run dev:local` 会在 `.local/dev-fixture` 下生成多系列合成演示数据（含跨系列人物与 50+/页分页场景）并监听 `127.0.0.1:7074`（配合本机 Caddy 域名 `https://folio.dev.hexly.ai`，默认 PIN `0000`）。切勿将本地开发或测试指向真实 NAS 目录。

## 测试

```sh
bun run check
bun run test:unit:coverage && bun run check:coverage
bun run test:integration
bun run test:browser
bun run test:package
```

- `test:unit:coverage`：运行 SQLite 领域层、ViewModel 与组件单测（L1）。
- `test:integration`：运行 HTTP API、CLI、PIN 会话、冷/热扫描、缩略图与 Range 流集成测试（L3）。
- `test:browser`：构建并运行 Playwright 多视口端到端验证（L4，需要 Chromium）。
- `test:package`：验证 SPK 确定性结构与独立用户态 runtime 包（含 CLI）启动冒烟（P1）。

## 技术栈

- **前端**：React 19、TypeScript 5.9、Vite 8、`@nocoo/basalt` `3.10.0`（MVVM 分层架构）。
- **后端与 CLI**：零外部运行时依赖的原生 Node.js v26 ESM + `node:sqlite`（WAL）。
- **工具链与验证**：Bun 1.5+（依赖、格式化、Lint、类型检查、单测与 LCOV）、Playwright、GitHub Actions（`nocoo/base-ci`）。

## 文档

- [English README](docs/README.en.md)
- [NAS Bot CLI Skill](skills/folio/SKILL.md) · [CLI 参考手册](skills/folio/references/cli-reference.md)
- [产品说明](PRODUCT.md)
- [设计规范](DESIGN.md)
- [Synology DS918+ 硬件与实测性能档案](docs/synology-ds918-platform-profile.md)
- [项目手册（AGENTS.md）](AGENTS.md)
- [事故复盘](Retrospective.md)

## 许可证

本仓库尚未添加许可证文件（所有权利保留）。
