---
title: 多协议接口设计与叠加代理联调平台一期完整实现代码审查报告
change_id: mock-server-v1
created: 2026-12-03
summary: 第 1 轮对抗审查不通过（P0 1 条、P1 7 条、P2 3 条），全部属于业务实现边界缺陷，需分派原前后端实施子线程按 /eo-fix 循环内分支修复。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 代码审查报告

> 关联：[change.md](change.md)（检查表：其 §2）｜ 日期：2026-12-03 ｜ 基线：`e7a2cda`
> 结论：不通过（P0 1 条，P1 7 条，P2 3 条）

## 对抗审查攻击面记录

本轮对 `b0d8570..e7a2cda` 全量交付文件（`packages/shared`、`packages/server`、`packages/web`、`Dockerfile`、`docker-compose.yml`）逐行审读并主动构造对抗输入测试：
1. **包壳与反解析对抗**：构造非 `"result.content"` 挂载路径（嵌套 `"data.items"` 与顶层 `"items"`）的自定义 `PAGED_CONTENT` 包壳、传入不存在的 `envelopeId`、传入 `__proto__.polluted` 原型污染挂载路径；
2. **大报文流式透传与旁路解压对抗**：构造 `>256KB`（`~360KB`）明文 JSON 与压缩后 `<50KB` 但解压后 `>256KB` 的 `gzip` 响应流，验证流式透传完整性与 `256KB` 旁路预览截取；
3. **自环与路径穿越安全对抗**：将 `httpUpstreamUrl` / `ndbUpstreamUrl` 分别指向本机 `:3000 / :3001 / :3002` 并探测网关与 `record/http`、`record/ndb` 录制端点；探测 `:3000` 静态托管 `/..%2f..%2fpackage.json` 越界读取与 `:3001` 畸形百分号编码 `/%E0%A4%A`；
4. **路由/参数/正则边界对抗**：测试带点号 `.` 的扁平 `query / header / path` 参数名 vs `body` 点号深层路径、嵌套量词与分支重叠 ReDoS 正则（`([a-z]+)+`、`([a\]]+)+`、`257` 字符超长串）；
5. **NDB 协议会话模式对抗**：在 `requestMode: 0`（非增量 `"__2__"` 转义字符串会话）下执行单槽位「真服 → 本地 Mock」切换与主动 `cancel`，核验发往上游的取消包编码格式；核验多子表保留键冲突（`info` / `__proto__`）；
6. **跨场景与跨视图一致性对抗**：核验新建多 `CUSTOM_DATA` 场景接口保存与前端实时改表时的跨场景字段对齐，核验 `/docs/share` 只读页对自定义包壳、挂载异常场景表与 NDB 调用示例的渲染，核验 `DESIGN.md` Token、字体、圆角与注释纪律（全仓源码与测试注释零溯源标注验证通过）。

## Finding 清单

<!-- 核销：fixed 项按修复 commit 复验 → verified / 回 open；
     waived = 用户当场裁决不修（附原话要点，不阻塞归档）。
     根因枚举：implementation / test-asset / requirement（实为需求问题 → 建议回炉） -->

| ID | 级别 | 摘要 | 位置 | 根因 | 状态 |
|----|------|------|------|------|------|
| P0-1 | P0 | 自定义 `PAGED_CONTENT` 包壳反解析硬编码读取 `result` 抛 `TypeError`，且 `parse-json` 未校验未知 `envelopeId` | `packages/shared/src/data.ts:104-112`, `packages/server/src/admin/index.ts:136-142` | implementation | fixed |
| P1-1 | P1 | 超过 `256KB` 的文本/压缩响应在抓包日志中 `preview` 被清空为空串 `""`，而非截取前 `256KB` 解压文本预览 | `packages/server/src/http-gateway/io.ts:77-106`, `packages/server/src/ndb-gateway/index.ts:80` | implementation | fixed |
| P1-2 | P1 | `POST /admin-api/record/http` 与 `record/ndb` 缺少本机网关端口自环防护与 `X-Mock-Server-Hop` 头 | `packages/server/src/admin/integrations.ts:16-39`, `packages/server/src/services/recorder.ts:14-156` | implementation | fixed |
| P1-3 | P1 | HTTP 网关对 `query / header / path` 参数误调点号拆分 `atPath`，导致带 `.` 的参数名或请求头恒判定缺失 | `packages/server/src/http-gateway/index.ts:181-191` | implementation | fixed |
| P1-4 | P1 | NDB 网关在 `requestMode != 1` 会话下向真服补发 `cancel` 时发送裸数组而非 `"__2__"` 转义字符串 | `packages/server/src/ndb-gateway/index.ts:84-95` | implementation | fixed |
| P1-5 | P1 | `HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL` 环境变量未接入初始默认配置与 `docker-compose.yml` | `packages/server/src/db/state.ts:115-134`, `docker-compose.yml:11-15`, `.env.example:1-8` | implementation | open |
| P1-6 | P1 | `/docs/share` 只读文档页未加载自定义包壳且漏渲染接口异常场景/触发规则表与 NDB `table.query` 示例 | `packages/shared/src/admin.ts:99-104`, `packages/server/src/services/markdown-doc.ts:119-124`, `packages/web/src/components/docs/SharePage.tsx:3,21-29,149-302` | implementation | open |
| P1-7 | P1 | HTTP 出参字段树变更在新建多场景保存及前端 `DataTab` 编辑时未同步对齐同一接口下其余 `CUSTOM_DATA` 场景 | `packages/server/src/db/state.ts:237-242`, `packages/web/src/components/http-editor/DataTab.tsx:79-134` | implementation | open |
| P2-1 | P2 | `@mock-server/shared` 未导出 Eolink 预览/导入接口的外层 `{ items }` 响应 DTO | `packages/shared/src/admin.ts:72-88` | implementation | fixed |
| P2-2 | P2 | `.gitignore` 仅忽略 `data/*.db*`，未覆盖默认 `./data/mock-server.sqlite` 所在的 `data/` 目录 | `.gitignore:7-9` | implementation | fixed |
| P2-3 | P2 | 错误表单从延迟动作切回立即返回或断连/挂起时未顺手归零残留 `delayMs` | `packages/web/src/components/common/SceneRules.tsx:57-71,81-108` | implementation | open |

上述 `fixed` 项对应修复提交 `14066e0`，待复审核销。该提交也完成了 P1-5 的服务端环境变量读取、P1-6 的分享数据契约、P1-7 的新建多场景保存对齐。这三项的 Compose 或工作台部分及 P2-3 仍待前端处理。

## AC 覆盖检查

| AC | 状态 |
|----|------|
| AC-1 | ⚠️（网关 `:3001/:3002` 自环已防，但 `record/http` 与 `record/ndb` 漏防本机自环 `P1-2`） |
| AC-2 | ❌（自定义 `PAGED_CONTENT` 反解析崩溃 `P0-1`，新建/前端多场景字段对齐缺口 `P1-7`） |
| AC-3 | ⚠️（四级流水线与非空边界已覆盖，但带 `.` 的 `query/header/path` 参数名误判缺失 `P1-3`） |
| AC-4 | ⚠️（流式透传与 TLS/重定向已覆盖，但 `>256KB` 响应 `preview` 被清空为空串 `P1-1`） |
| AC-5 | ✅ |
| AC-6 | ⚠️（双快照与四级 `cancel` 主路径已覆盖，但 `requestMode: 0` 会话上游 `cancel` 未转义 `P1-4`） |
| AC-7 | ✅ |
| AC-8 | ✅ |
| AC-9 | ⚠️（工作台与样式 Token 全绿，但 `/docs/share` 缺自定义包壳与异常场景表 `P1-6`、前端多场景实时对齐缺口 `P1-7`） |
| AC-10 | ⚠️（多阶段镜像与挂载卷已验证，但缺少上游地址环境变量覆盖接线 `P1-5`） |

## P0 - 必须修复（阻塞）

### [P0-1] 自定义 `PAGED_CONTENT` 包壳反解析硬编码读取 `result` 抛 `TypeError`，且 `parse-json` 未校验未知 `envelopeId`
- 位置：`packages/shared/src/data.ts:104-112`、`packages/server/src/admin/index.ts:136-142`
- 描述：`wrap()` 按 `e.mountPath.split(".")` 取父节点写入 `pageNo/pageSize/total`，但 `parseEnvelope()` 在 `PAGED_CONTENT` 分支硬编码执行 `const meta = atPath(value, "result"); page = { pageNo: meta.pageNo, ... }`。当用户新建挂载路径非 `"result.content"` 的自定义分页包壳（如 `mountPath: "data.items"` 或顶层 `"items"`）并执行 JSON 反解析时，`meta` 为 `undefined`，直接抛出 `TypeError`。此外 `admin/index.ts:138` 使用非空断言 `state.envelopes.find(...)!`，当传入不存在的 `envelopeId` 时同样抛出未捕获属性读取异常而非业务错误提示。
- 影响：自定义分页包壳无法完成 JSON 反解析闭环，直接破坏 `AC-2` 与 `PRD.md` §4.1.2 / §4.1.3。
- 建议：`parseEnvelope` 按 `e.mountPath.split(".").slice(0, -1)` 定位分页元数据父节点（单段 `mountPath` 时取根对象 `value`），安全读取 `pageNo / pageSize / total`；`admin/index.ts` 在调用 `parseEnvelope` 前使用 `requireValue(envelope, "包壳不存在")` 校验包壳存在性。

## P1 - 建议修复（阻塞）

### [P1-1] 超过 `256KB` 的文本/压缩响应在抓包日志中 `preview` 被清空为空串 `""`
- 位置：`packages/server/src/http-gateway/io.ts:77-106`、`packages/server/src/ndb-gateway/index.ts:80`、`packages/server/src/admin/index.ts:166`、`packages/server/src/admin/integrations.ts:48`
- 描述：`io.ts` 的 `Preview.add()` 在累计字节超过 `previewLimit`（`256KB`）时执行 `this.chunks = []` 清空全部缓冲，且 `gunzipSync(raw, { maxOutputLength: previewLimit })` 在解压输出超出上限时抛异常返回 `""`；`ndb-gateway/index.ts:80` 在 `Buffer.byteLength(raw) > previewLimit` 时同样置 `""`。
- 影响：真实大列表行情接口一旦响应超过 `256KB`（无论明文还是 gzip/br/deflate），抓包台预览完全空白，违背 `PRD.md` §4.4.1 / §4.6.1 与 `AC-4`「不缓冲全量流的同时截取前 `256KB` 解压文本预览」要求。
- 建议：在 `Preview` 中对文本类响应采用流式增量解压（`createGunzip / createBrotliDecompress / createInflate`）或受限流式收集器，收集满 `256KB` UTF-8 解压文本后立即停止向旁路解压器喂入后续块（绝不全量缓冲响应流），产出非空的前 `256KB` 安全 UTF-8 预览文本；NDB 抓包预览同样按 `256KB` 安全截断，并在 `to-mock` 遇到超大已截断预览无法 `JSON.parse` 时给出明确提示（引导使用线上录制）。

### [P1-2] `POST /admin-api/record/http` 与 `record/ndb` 缺少本机网关端口自环防护
- 位置：`packages/server/src/admin/integrations.ts:16-39`、`packages/server/src/services/recorder.ts:14-156`
- 描述：`record/http` 与 `record/ndb` 面向 `cfg.httpUpstreamUrl` / `cfg.ndbUpstreamUrl` 抓取真实线上回包，但未执行 `localTarget(url, Object.values(ports))` 自环拦截，且 `record/http` 未携带 `x-mock-server-hop: 1` 头。
- 影响：当上游地址被误配为本机 `:3000 / :3001 / :3002` 时，线上录制会静默录制本机 Mock 或请求本机管理端接口，违背 `AC-1` 与 `PRD.md` §7.2 防自环要求（注：`debug/http` 与 `debug/ndb` 系有意发往本机 `:3001/:3002` 的内部试调，不应误拦）。
- 建议：在 `record/http` 与 `record/ndb` 分支校验目标 URL 不得命中 `localTarget(..., Object.values(ports))`（命中时抛出包含「循环代理 / 本机自环 (508)」的明确错误），并在 `record/http` 请求头附加 `"x-mock-server-hop": "1"`。

### [P1-3] HTTP 网关对 `query / header / path` 参数误调点号拆分 `atPath`
- 位置：`packages/server/src/http-gateway/index.ts:181-191`
- 描述：`read()` 对所有参数来源统一调用 `atPath(..., key)`，将 `query`、`header`、`path` 中合法包含 `.` 的扁平参数名（如 `?quote.code=600519.SH` 或 `X-Client.Ver`）错误按点号拆分为嵌套对象路径读取，恒返回 `undefined`。
- 影响：含点号的 Query / Header / Path 必填入参恒被误拦为 `400`，对应条件规则也无法命中，影响 `AC-3`。
- 建议：仅 `source === "body"` 时使用 `atPath(parsed, key)` 做点号路径寻址；`query / header / path` 直接使用 `Object.hasOwn(target, normalizedKey)` 读取扁平键值。

### [P1-4] NDB 网关在 `requestMode != 1` 会话下向真服补发 `cancel` 时未按会话模式转义 `sql`
- 位置：`packages/server/src/ndb-gateway/index.ts:84-95`
- 描述：`drop()` 向真服发送取消订阅指令时固定发送 `{ gid: slot.gid, sql: [{ type: "cancel", gid: slot.client.gid }] }`，未遵循当前会话协商的 `increment` 标志（`!increment` 即 `requestMode != 1` 时上游要求 `sql` 为 `"__2__"` 转义字符串）。
- 影响：在非增量 `sql` 字符串会话下，单槽位从真服切往本地 Mock 或客户端发起取消订阅时，上游无法解析数组型 `sql` 导致订阅泄漏或断连，影响 `AC-6`。
- 建议：抽取统一的上下行查询帧序列化辅助函数，当 `!increment` 时将 `cancel` 数组同样序列化为 `JSON.stringify(...).replace(/"/g, "__2__").replace(/\\/g, "\\\\")` 字符串。

### [P1-5] 上游地址环境变量（`HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL`）未接入默认配置与 `docker-compose.yml`
- 位置：`packages/server/src/db/state.ts:115-134`、`docker-compose.yml:11-15`、`.env.example:1-8`
- 描述：`PRD.md` §7.4 要求本地与 Docker 部署支持通过环境变量覆盖端口、上游地址与默认 Eolink 参数，但 `defaults()` 未读取 `HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL`，`docker-compose.yml` 与 `.env.example` 亦未声明透传。
- 影响：容器首次挂载空卷启动时无法直接通过环境变量注入企业内网 HTTP/NDB/Eolink 上游地址，影响 `AC-10`。
- 建议：在 `state.ts` 的 `defaults()` 中读取非空 `process.env.HTTP_UPSTREAM_URL / NDB_UPSTREAM_URL / EOLINK_URL`（为空或未设时回退默认值），并在 `docker-compose.yml` 与 `.env.example` 同步声明。

### [P1-6] `/docs/share` 只读文档页未加载自定义包壳且漏渲染异常场景表与 NDB 调用示例
- 位置：`packages/shared/src/admin.ts:99-104`、`packages/server/src/services/markdown-doc.ts:119-124`、`packages/web/src/components/docs/SharePage.tsx:3,21-29,149-302`
- 描述：① `ShareData` 未返回 `envelopes` 与 `errorTemplates`，`SharePage.tsx` 仅查询静态内置 `envelopes`，导致使用自定义包壳的 HTTP 接口在 `/docs/share` 上展示未包壳裸数据；② 相比 `PRD.md` §4.7.2 与 `markdown-doc.ts`，`SharePage.tsx` 未展示接口挂载的异常场景与触发规则汇总表以及 NDB `table.query(...)` 调用示例与匹配特征。
- 影响：在线只读分享页与实际网关响应及导出的 Markdown 文档不一致，影响 `AC-9`。
- 建议：在 `ShareData` 与 `documentation()` 返回体补齐 `envelopes` 与 `errorTemplates`；`SharePage.tsx` 使用服务端返回的完整 `envelopes` 包装示例，并补齐 NDB `table.query(...)` 调用代码块/匹配条件及 HTTP/NDB 异常场景与条件规则表。

### [P1-7] HTTP 出参字段树变更在新建多场景保存及前端 `DataTab` 编辑时未同步对齐全部 `CUSTOM_DATA` 场景
- 位置：`packages/server/src/db/state.ts:237-242`、`packages/web/src/components/http-editor/DataTab.tsx:79-134`
- 描述：① 后端 `validate()` 仅在 `prev && prev.schema !== e.schema` 时对 `CUSTOM_DATA` 场景调用 `align()`，新建接口（`!prev`）若携带多个自定义数据场景且显式提供 `schema` 时副场景未对齐；② 前端 `DataTab.tsx` 在秒建字段、删除字段、切换根类型或粘贴 JSON 反解析更新 `schema` 时仅更新当前单个场景，保存前切换场景下拉框会出现结构失步。
- 影响：多数据场景联调编辑体验断裂，新建接口挂载分页/列式包壳与多场景时可能直接保存报错，影响 `AC-2` 与 `AC-9`。
- 建议：后端在 `!prev`（当存在多个 `CUSTOM_DATA` 场景或显式传入 `schema` 且根为结构化对象/对象列表时）及 `schema` 变更时统一对齐自定义数据场景；前端提取纯函数在 `DataTab` 变更接口级 `schema` 时即时用 `align` 同步该接口下所有 `CUSTOM_DATA` 场景。

## P2 - 可选优化

### [P2-1] `@mock-server/shared` 补充导出 Eolink 预览与导入外层响应类型
- 位置：`packages/shared/src/admin.ts:72-88` ｜ 补充 `EolinkPreviewResponse` / `EolinkImportResponse`（`{ items: ... }`）供前后端直接复用，消除 `client.ts` 手写内联包装类型。

### [P2-2] `.gitignore` 收敛忽略 `data/` 运行时目录
- 位置：`.gitignore:7-9` ｜ 默认数据库路径为 `./data/mock-server.sqlite`，将 `data/*.db*` 调整为 `data/`（与 `.dockerignore` 对齐）避免本地运行残留未跟踪 `.sqlite` 文件。

### [P2-3] 错误编辑表单切换非延迟动作时归零 `delayMs`
- 位置：`packages/web/src/components/common/SceneRules.tsx:57-71,81-108` ｜ 当用户将故障 `action` 从 `"delay"` 切回 `"return"` 或切为 `"disconnect" / "hang"` 时同步清除 `delayMs: 0`，避免隐藏的旧延迟继续生效。
