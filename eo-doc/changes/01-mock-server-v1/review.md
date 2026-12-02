---
title: 多协议接口设计与叠加代理联调平台一期完整实现代码审查报告
change_id: mock-server-v1
created: 2026-12-03
summary: 纳入 PR 终审第 2 轮（GPT-6.2-Sol Extra High）检出的 3 项残余组合边界 P1 与 2 项非阻塞 P2，按用户裁决回退 implementing 派回原实现线程完成收敛修复后再追加 1 轮终审核销。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 代码审查报告

> 关联：[change.md](change.md)（检查表：其 §2）｜ 日期：2026-12-03 ｜ 基线：`0f43dbb`
> 结论：有保留不通过（P0 0 条，P1 3 条残余组合边界待修，P2 2 条顺手修；前序 19 项已 `verified`）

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
| P1-8 | P1 | NDB 全量重发（`resend: 1`）被降成仅含槽位 `gid` 的空差分帧且丢失 `resend` 标记 | `packages/server/src/ndb-gateway/index.ts:270,357,391` | implementation | verified |
| P1-9 | P1 | HTTP 代理剥离入站 `Transfer-Encoding` 后未恢复单一 `chunked` 分块边界 | `packages/server/src/http-gateway/index.ts:119-131` | implementation | verified |
| P1-10 | P1 | `16KB~256KB` 正常抓包预览触发 `res.write()` 背压返回 `false` 时立即 `res.destroy()` 断流丢包，且重连无 `Last-Event-ID` 补拉 | `packages/server/src/capture/logs.ts:16-95`, `packages/web/src/components/capture/CaptureDock.tsx:36-62` | implementation | verified |
| P1-11 | P1 | Eolink 导入器将普通 `result.content: string/object` 业务字段误判为分页包壳 `paged` | `packages/server/src/services/eolink-importer.ts:243-262` | implementation | verified |
| P1-12 | P1 | 自定义包壳下粘贴含 `quote4j` 外壳的 JSON 时冲突弹窗第二按钮切换为 `quote4j` 剥壳，缺少固定切换「无包壳」选项 | `packages/web/src/components/http-editor/DataTab.tsx:141-151,361-363` | implementation | verified |
| P1-13 | P1 | 正则安全校验未覆盖组外相邻重叠量词且漏检 NDB `features.params` 正则 | `packages/shared/src/http.ts:68-334`, `packages/server/src/db/state.ts:235-237`, `packages/web/src/state/ndb.ts:133` | implementation | verified |
| P2-4 | P2 | Markdown 导出固定写 `127.0.0.1` 且工作台/分享页/文档未共用对外联调地址 | `packages/server/src/admin/index.ts:36-78`, `packages/web/src/state/scenes.ts:205-237` | implementation | verified |
| P2-5 | P2 | `git diff --check` 检出三处文件末尾多余空行 | `CLAUDE.md`, `packages/web/src/state/ndb.ts`, `packages/web/src/state/scenes.ts` | implementation | verified |
| P1-14 | P1 | HTTP 代理仅精确匹配单一 `"chunked"`，合法复合 `Transfer-Encoding: gzip, chunked` 仍丢失上游消息边界导致 `400` | `packages/server/src/http-gateway/index.ts:120-125`（修复提交 `0b4de11`） | implementation | fixed |
| P1-15 | P1 | Eolink 导入器对仅含 `{ content: [...] }` 的单字段对象或含字符串 `size` / 额外业务字段的对象仍误判为 `paged` 丢业务字段 | `packages/server/src/services/eolink-importer.ts:246-265`（修复提交 `0b4de11`） | implementation | fixed |
| P1-16 | P1 | Thompson NFA 正则执行器对超过 `16,384` 字符输入硬性返回 `false`，导致大请求体合法字段上 `^APPROVED:` 等常规正则静默失配 | `packages/shared/src/http.ts:82,392`（修复提交 `0b4de11`） | implementation | fixed |
| P2-6 | P2 | `docker-compose.yml` 中 `PUBLIC_HTTP_PORT / PUBLIC_NDB_PORT` 直接读取 `HTTP/NDB_GATEWAY_PORT`，忽略用户显式传入的 `PUBLIC_*_PORT` | `docker-compose.yml:13-14`（修复提交 `e1adb15`） | implementation | fixed |
| P2-7 | P2 | `mergeLogs` 在 `1000` 条缓冲满时若客户端残留的已淘汰旧记录与服务端保留记录同毫秒，排序会挤掉服务端保留记录 | `packages/web/src/state/scenes.ts:147-186`（修复提交 `e1adb15`） | implementation | fixed |

## AC 覆盖检查

| AC | 状态 |
|----|------|
| AC-1 | ✅ |
| AC-2 | ✅ |
| AC-3 | ⚠️（超过 `16KB` 的合法输入字段上正则条件规则需正常匹配而非硬性返 `false` `P1-16`） |
| AC-4 | ⚠️（复合 `Transfer-Encoding: gzip, chunked` 请求流式代理需保留完整编码链 `P1-14`） |
| AC-5 | ✅ |
| AC-6 | ✅ |
| AC-7 | ✅ |
| AC-8 | ⚠️（Eolink 导入仅在 `result` 具备数值分页元数据且不含非分页业务字段时识别为 `paged` `P1-15`） |
| AC-9 | ✅ |
| AC-10 | ✅ |

## P0 - 必须修复（阻塞）

无。

## P1 - 建议修复（阻塞）

### [P1-14] HTTP 代理对复合 `Transfer-Encoding: gzip, chunked` 丢失上游分块边界
- 位置：`packages/server/src/http-gateway/index.ts:120-125`、`packages/server/src/http-gateway/io.ts:112-142`
- 描述：RFC 9112 §6.1 允许 `Transfer-Encoding` 为逗号分隔编码列表（末项为 `chunked`，如 `gzip, chunked`）。当前仅判断 `=== "chunked"`，导致 `gzip, chunked` 请求转发至上游时既无 `Content-Length` 也无 `Transfer-Encoding`，上游收到空体返回 `400`。
- 建议：当 `req.headers["content-length"] === undefined` 且 `transfer-encoding` 按逗号拆分去空白小写后末项为 `"chunked"` 时，向上游保留规范化后的完整 `transfer-encoding` 列表（如 `"gzip, chunked"`）；同时 `Preview` 若遇到非 `identity` 的前置 `transfer-encoding` 压缩项不应按明文 UTF-8 误解字节流。

### [P1-15] Eolink 导入器对单属性 `{ content: [...] }` 或含非分页业务字段的对象误判为 `paged`
- 位置：`packages/server/src/services/eolink-importer.ts:246-265`
- 描述：`children.length === 1 || children.some((f) => pageKeys.includes(f.key))` 将仅含 `content` 数组的对象以及带字符串 `size`（如尺码）或带其他业务字段（如 `label`）的对象误判为 `paged` 包壳，导入后覆盖成 `pageNo/pageSize/total` 并丢弃原业务字段。
- 建议：仅当 `content` 为数组类型、`children.length > 1`、至少存在一个 `Number` 类型的核心分页计数/页码字段（`pageNo / pageSize / total / totalElements / totalPages / page / size`），且 `result` 下其余同级字段全部属于受认可的分页元数据字段（数值型分页字段或布尔型 `first / last / empty / hasNext / hasPrevious`）时才判为 `paged`，否则保留 `quote4j` 与完整对象字段树。

### [P1-16] 正则执行器对 `>16,384` 字符输入硬性返回 `false` 导致合法大字段失配
- 位置：`packages/shared/src/http.ts:82,391-435`
- 描述：`safeRegex` 已采用无回溯线性状态集 Thompson NFA（状态数 `<=1024`），但 `maxRegexInput = 16 * 1024` 硬性截断使 `16,385` 字符以上的合法请求字段（网关请求体上限为 `8MB`）即使匹配 `^APPROVED:` 也静默返回 `false`。
- 建议：将 `maxRegexInput` 提升至与网关请求体一致的 `8 * 1024 * 1024`（并在首锚定/无后续活跃状态且无法再从起点进入时支持提前终止），确保合法大字段与 `64KB+` 文本均准确线性匹配。

## P2 - 可选优化

### [P2-6] `docker-compose.yml` 尊重显式设置的 `PUBLIC_HTTP_PORT` 与 `PUBLIC_NDB_PORT`
- 位置：`docker-compose.yml:13-14`
- 建议：改为 `PUBLIC_HTTP_PORT: ${PUBLIC_HTTP_PORT:-${HTTP_GATEWAY_PORT:-3001}}` 与 `PUBLIC_NDB_PORT: ${PUBLIC_NDB_PORT:-${NDB_GATEWAY_PORT:-3002}}`。

### [P2-7] `mergeLogs` 在 `1000` 条容量边界优先保留服务端快照记录
- 位置：`packages/web/src/state/scenes.ts:147-158`
- 建议：当 `incoming` 来自服务端最新快照时，仅保留 `current` 中位于 `incoming` 首条记录之前的在途新实时事件；当 `incoming.length >= limit` 时剔除 `current` 尾部已被服务端环形缓冲淘汰的同毫秒旧记录，避免挤掉 `incoming` 中的有效记录。
