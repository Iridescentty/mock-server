---
title: 多协议接口设计与叠加代理联调平台一期完整实现代码审查报告
change_id: mock-server-v1
created: 2026-12-03
summary: 合并纳入 PR 终审第 1 轮（GPT-6.2-Sol Extra High）6 项 P1 与 2 项 P2 深度协议/流控边界问题，回退 implementing 分派原实施线程完成第 2 轮闭环修复。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 代码审查报告

> 关联：[change.md](change.md)（检查表：其 §2）｜ 日期：2026-12-03 ｜ 基线：`127f46b`
> 结论：有保留不通过（P0 0 条，P1 6 条待修，P2 2 条顺手修；前序 11 项已 `verified`）

## Finding 清单

<!-- 核销：fixed 项按修复 commit 复验 → verified / 回 open；
     waived = 用户当场裁决不修（附原话要点，不阻塞归档）。
     根因枚举：implementation / test-asset / requirement（实为需求问题 → 建议回炉） -->

| ID | 级别 | 摘要 | 位置 | 根因 | 状态 |
|----|------|------|------|------|------|
| P0-1 | P0 | 自定义 `PAGED_CONTENT` 包壳反解析硬编码读取 `result` 抛 `TypeError`，且 `parse-json` 未校验未知 `envelopeId` | `packages/shared/src/data.ts:110-120`, `packages/server/src/admin/index.ts:136-142` | implementation | verified |
| P1-1 | P1 | 超过 `256KB` 的文本/压缩响应在抓包日志中 `preview` 被清空为空串 `""`，而非截取前 `256KB` 解压文本预览 | `packages/server/src/http-gateway/io.ts:78-194`, `packages/server/src/ndb-gateway/index.ts:82` | implementation | verified |
| P1-2 | P1 | `POST /admin-api/record/http` 与 `record/ndb` 缺少本机网关端口自环防护与 `X-Mock-Server-Hop` 头 | `packages/server/src/admin/integrations.ts:17-37`, `packages/server/src/services/recorder.ts:18-36` | implementation | verified |
| P1-3 | P1 | HTTP 网关对 `query / header / path` 参数误调点号拆分 `atPath`，导致带 `.` 的参数名或请求头恒判定缺失 | `packages/server/src/http-gateway/index.ts:190-200` | implementation | verified |
| P1-4 | P1 | NDB 网关在 `requestMode != 1` 会话下向真服补发 `cancel` 时发送裸数组而非 `"__2__"` 转义字符串 | `packages/server/src/ndb-gateway/index.ts:86-96` | implementation | verified |
| P1-5 | P1 | `HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL` 环境变量未接入初始默认配置与 `docker-compose.yml` | `packages/server/src/db/state.ts:115-138`, `docker-compose.yml:11-17`, `.env.example:6-8` | implementation | verified |
| P1-6 | P1 | `/docs/share` 只读文档页未加载自定义包壳且漏渲染接口异常场景/触发规则表与 NDB `table.query` 示例 | `packages/shared/src/admin.ts:105-112`, `packages/server/src/services/markdown-doc.ts:119-126`, `packages/web/src/components/docs/SharePage.tsx:148-355` | implementation | verified |
| P1-7 | P1 | HTTP 出参字段树变更在新建多场景保存及前端 `DataTab` 编辑时未同步对齐同一接口下其余 `CUSTOM_DATA` 场景 | `packages/server/src/db/state.ts:242-254`, `packages/web/src/components/http-editor/DataTab.tsx:80-137` | implementation | verified |
| P2-1 | P2 | `@mock-server/shared` 未导出 Eolink 预览/导入接口的外层 `{ items }` 响应 DTO | `packages/shared/src/admin.ts:89-94`, `packages/web/src/api/client.ts:124-129` | implementation | verified |
| P2-2 | P2 | `.gitignore` 仅忽略 `data/*.db*`，未覆盖默认 `./data/mock-server.sqlite` 所在的 `data/` 目录 | `.gitignore:7` | implementation | verified |
| P2-3 | P2 | 错误表单从延迟动作切回立即返回或断连/挂起时未顺手归零残留 `delayMs` | `packages/web/src/state/scenes.ts:156-162`, `packages/web/src/components/common/SceneRules.tsx:44` | implementation | verified |
| P1-8 | P1 | NDB 全量重发（`resend: 1`）被降成仅含槽位 `gid` 的空差分帧且丢失 `resend` 标记 | `packages/server/src/ndb-gateway/index.ts:269,355,383` | implementation | fixed |
| P1-9 | P1 | HTTP 代理剥离入站 `Transfer-Encoding` 后未恢复分块边界，导致带分块请求体的 `GET / DELETE` 在上游报 `400` | `packages/server/src/http-gateway/index.ts:119-165` | implementation | fixed |
| P1-10 | P1 | `16KB~256KB` 正常抓包预览触发 `res.write()` 背压返回 `false` 时立即 `res.destroy()` 断流丢包，且重连无 `Last-Event-ID` 补拉 | `packages/server/src/capture/logs.ts:16-36`, `packages/web/src/components/capture/CaptureDock.tsx:35-58` | implementation | open |
| P1-11 | P1 | Eolink 导入器将普通 `result.content: string` 业务字段误判为分页包壳 `paged`，导致导入报 `400` 失败 | `packages/server/src/services/eolink-importer.ts:243-246` | implementation | fixed |
| P1-12 | P1 | 自定义包壳下粘贴含 `quote4j` 外壳的 JSON 时冲突弹窗第二按钮切换为 `quote4j` 剥壳，缺少 PRD 规定的「切换为『无包壳』保留完整根结构」选项 | `packages/web/src/components/http-editor/DataTab.tsx:144,373` | implementation | open |
| P1-13 | P1 | 正则安全校验未覆盖组外相邻重叠量词且执行无确定线性上界，同时保存时漏检 NDB `features.params` 正则 | `packages/shared/src/http.ts:66-104`, `packages/server/src/db/state.ts:202-228`, `packages/web/src/state/ndb.ts:120-135` | implementation | open |
| P2-4 | P2 | Markdown 导出固定写 `127.0.0.1` 且 Compose 映射自定义宿主机端口时工作台/分享页/文档未共用对外联调地址 | `packages/server/src/admin/index.ts:185-190`, `docker-compose.yml:7-17`, `packages/web/src/state/store.tsx:147-153` | implementation | open |
| P2-5 | P2 | `git diff --check` 检出三处文件末尾多余空行 | `CLAUDE.md:63`, `packages/web/src/state/ndb.ts:136`, `packages/web/src/state/scenes.ts:183` | implementation | open |

后端与共享层修复提交 `99a4661` 已修复 P1-8、P1-9 和 P1-11。P1-10 的服务端背压与补拉、P1-13 的共享正则执行器与后端校验、P2-4 的健康接口与分享地址、P2-5 的根目录空行均通过局部复验。其余前端及容器改动由原前端实施线程接续，相关条目保持 open。

## AC 覆盖检查

| AC | 状态 |
|----|------|
| AC-1 | ✅ |
| AC-2 | ⚠️（自定义包壳冲突弹窗需补齐切换「无包壳」保留根结构 `P1-12`） |
| AC-3 | ⚠️（正则引擎需补齐相邻重叠量词静态校验与确定性执行上界 `P1-13`） |
| AC-4 | ⚠️（HTTP 代理需保留分块请求体传输边界 `P1-9`，SSE 抓包需按 `drain` 管理背压并支持 `Last-Event-ID` 补拉 `P1-10`） |
| AC-5 | ✅ |
| AC-6 | ⚠️（NDB `resend: 1` 需在纯透传与混合帧下向真服发完整查询项并保留 `resend` 标记 `P1-8`，`features.params` 正则需保存校验 `P1-13`） |
| AC-7 | ✅ |
| AC-8 | ⚠️（Eolink 普通 `result.content` 非数组字段不应误判为 `paged` 包壳 `P1-11`） |
| AC-9 | ⚠️（`CaptureDock` 重连补拉 `P1-10`、`DataTab` 冲突切换无包壳 `P1-12`、`ndbSaveIssue` 校验 `features.params` `P1-13`） |
| AC-10 | ✅ |

## P0 - 必须修复（阻塞）

无。

## P1 - 建议修复（阻塞）

### [P1-8] NDB 全量重发（`resend: 1`）被降成仅含槽位 `gid` 的空差分帧且丢失 `resend` 标记
- 位置：`packages/server/src/ndb-gateway/index.ts:269,355,383`
- 描述：已建立上游订阅的槽位收到客户端 `resend: 1` 重发包时，`diffItem(slot.upstream, item)` 仍与旧 `slot.upstream` 求差分得到仅含 `{ gid }` 的空补丁，且发往上游的外层报文丢弃了 `resend: 1`。
- 建议：当 `packet.resend` 为真时，对仍归属上游的槽位跳过差分直接发送完整 `item`（涵盖纯透传与混合帧两种路径），并在上游 `req` 帧同步附带 `resend: 1`。

### [P1-9] HTTP 代理剥离入站 `Transfer-Encoding` 后破坏带分块请求体的 `GET / DELETE` 消息边界
- 位置：`packages/server/src/http-gateway/index.ts:119-165`
- 描述：`cleanHeaders` 剥离 `transfer-encoding` 后，Node `http.request` 对无 `Content-Length` 的 `GET / DELETE` 默认不加分块头，流式转发请求体字节会导致上游 HTTP 解析器报 `400`。
- 建议：当入站请求包含 `Transfer-Encoding: chunked` 且无 `Content-Length` 时，向上游请求显式设置 `"transfer-encoding": "chunked"` 以保留流式分块帧边界。

### [P1-10] `16KB~256KB` 抓包预览触发 SSE 背压时立即 `res.destroy()` 断流丢事件，且缺少重连补拉
- 位置：`packages/server/src/capture/logs.ts:16-36`、`packages/server/src/admin/index.ts:143-145`、`packages/web/src/components/capture/CaptureDock.tsx:35-58`
- 描述：`ServerResponse.write()` 超过默认 `16KB` 水位线即返回 `false` 提示等待 `drain`，但 `logs.ts` 直接调用 `res.destroy()` 中断 SSE 连接导致 `16KB~256KB` 合法大预览抓包丢失。
- 建议：服务端为每个 SSE 订阅维护有界待发队列并监听 `drain` 冲刷（仅在超出有界积压上限时断开慢连接），每帧附带 `id: <log.id>` 并在 `subscribe` 支持 `Last-Event-ID`（及 `?afterId=`）补发断线期间遗漏日志；前端 `CaptureDock` 在 `onopen` 重连时合并补齐日志。

### [P1-11] Eolink 导入器将普通 `result.content` 非数组字段误判为分页包壳 `paged`
- 位置：`packages/server/src/services/eolink-importer.ts:243-246`
- 描述：只要 `result` 下存在名为 `content` 的属性（如 `result.content: string` 公告正文），即被设为 `envelopeId = "paged"`，导入时因非数组触发 `wrap` 抛 `400`。
- 建议：仅当 `content` 字段类型为数组（`List<Object> / Array<String> / Array<Number>`）且 `result` 同级存在分页元数据字段（如 `pageNo / pageSize / total / totalElements / totalPages / page / size`）时才识别为 `"paged"`，否则保留 `"quote4j"` 与完整对象字段树。

### [P1-12] 自定义包壳冲突弹窗缺少固定「切换为『无包壳』」保留完整根结构选项
- 位置：`packages/web/src/components/http-editor/DataTab.tsx:144,360-385`
- 描述：在自定义挂载路径包壳下粘贴带 `quote4j` 外壳的 JSON 时，第二个按钮按 `detectEnvelope` 切换为 `quote4j` 并剥壳，无法按 `PRD.md` §4.1.3 切换为 `无包壳` 保留完整根结构。
- 建议：将包壳冲突弹窗的第二个主操作对齐 `PRD.md` §4.1.3 固定切换为 `none`（`无包壳`）按完整根结构反解析（若 `detected` 为其他非 `none` 且非当前包壳的内置包壳，可额外提供辅助按钮或统一以 `无包壳` 作为标准第二选项），并补充自定义包壳粘贴 `quote4j` JSON 的回归测试。

### [P1-13] 正则校验未拦截组外相邻重叠量词且缺少确定执行上界，同时漏检 NDB `features.params`
- 位置：`packages/shared/src/http.ts:66-136`、`packages/server/src/db/state.ts:202-228`、`packages/web/src/state/ndb.ts:120-135`
- 描述：① `safeRegex` 仅跟踪括号组内量词，组外相邻/可选桥接的重叠重复项（如 `a+a+$`、`.*.*x`、`\w+\d+!`）仍可触发回溯；② `state.ts` 与前端 `ndbSaveIssue` 未对 `NdbEndpoint.features.params` 中的 `regex` 条件执行保存期校验。
- 建议：① 在 `safeRegex` 中静态拦截相邻或仅隔可空项的重叠重复量词，并使用确定性线性状态集 NFA 执行器（Thompson NFA lockstep 模拟，具备严格 $O(M \cdot N)$ 执行上界，零回溯风险）评估正则匹配；② 在 `state.ts` 与 `ndbSaveIssue` 中统一对 `features.params` 执行 `safeRegex` 校验。

## P2 - 可选优化

### [P2-4] 统一 Markdown 导出、工作台与分享页的可配置对外联调地址
- 位置：`packages/shared/src/admin.ts`、`packages/server/src/admin/index.ts:112,185-190`、`docker-compose.yml:7-17`、`packages/web/src/state/store.tsx:147-153`、`packages/web/src/components/docs/SharePage.tsx:53-59`
- 建议：支持 `PUBLIC_HOST` / `PUBLIC_HTTP_PORT` / `PUBLIC_NDB_PORT`（及 `PUBLIC_HTTP_URL` / `PUBLIC_NDB_URL`）并在 `docs/markdown` 与 `docs/share-data` 从请求 `Host` 头推断默认主机名（回退 `127.0.0.1`），在 `health` 暴露对外端口/地址，`docker-compose.yml` 自动将宿主机映射端口传入 `PUBLIC_HTTP_PORT` / `PUBLIC_NDB_PORT`。

### [P2-5] 清理文件末尾多余空行以通过 `git diff --check`
- 位置：`CLAUDE.md:63`、`packages/web/src/state/ndb.ts:136`、`packages/web/src/state/scenes.ts:183`
