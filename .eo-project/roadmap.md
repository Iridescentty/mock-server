---
type: roadmap
project: "mock-server"
status: "active"
phase: "Phase 0：PRD 定稿与 UI 视觉设计（进行中）"
summary: "面向证券行情与周边业务研发的一体化多协议（HTTP + NDB ncloud WebSocket）接口设计与叠加代理联调平台"
created: "2026-12-02"
updated: "2026-12-02"
---

# mock-server

## 目标

构建一套面向证券行情与中台业务研发的一体化多协议 Mock 网关与可视化接口设计工作台，同时原生承载 **HTTP 接口**（`3001` 端口）与 **NDB `ncloud` WebSocket 接口**（`3002` 端口），在未命中本地启用态 Mock 时自动透明转发线上测试网关（`https://fzquote4j.yjbtest.com` 与 `ws://180.169.107.57:30110`），让前后端与四端客户端替换一次连接地址即可实现「存量接口走真实行情 + 新增接口走本地表格造数与异常注入」同屏混跑。

## 阶段概览

| 阶段 | 目标 | 交付物 | 状态 |
|------|------|--------|------|
| Phase 0：需求与视觉定型 | 收敛多协议契约并钉死前端工作台视觉系统 | `docs/PRD.md`（v1.3 已定稿）、`DESIGN.md` 与高保真页面方案 | 进行中 |
| Phase 1：工作台与 HTTP 闭环 | 打开 `3000` 工作台即可完成 HTTP 包壳表格造数、异常切换与 `3001` 叠加代理联调 | 三端口工程骨架、SQLite + 内存快照、HTTP 表格/JSON 双模编辑器与透明代理网关 | 待开始 |
| Phase 2：NDB 四端协议闭环 | 在工作台用人类可读表格配置单表/多子表/复权并驱动四端 `NDBCLIAPI` 混跑真服 `30110` | `ncloud` 词典编解码器、`(clientSnap, upstreamSnap, owner)` 双快照网关、NDB 可视编辑器 | 待开始 |
| Phase 3：生态提效与容器交付 | 打通 Eolink 增量导入、实时抓包一键录制、行情仿真造数与跨环境迁移部署 | Eolink 导入器、SSE 抓包流面板、脱敏导入导出、只读分享文档页与 Docker 镜像 | 待开始 |

## 备注

- 完整产品需求与协议线缆契约见仓库内 [docs/PRD.md](../docs/PRD.md)。
- 按 `eo-project-init` 方法论，待 `/eo-design` 视觉方向对比拍板落定 `DESIGN.md` 后，可随时按需拆解 `.eo-project/phases/` 阶段任务卡。
