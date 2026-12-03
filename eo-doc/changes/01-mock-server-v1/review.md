---
title: 多协议接口设计与叠加代理联调平台一期完整实现代码审查报告
change_id: mock-server-v1
created: 2026-12-03
summary: 纳入 PR 第 3 轮增量终审指出的 2 项微观演进/参数边界 P1 与 1 项抓包单调序号 P2，按用户裁决一次性修透后主控回归核销直接归档合并。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 代码审查报告

> 关联：[change.md](change.md)（检查表：其 §2）｜ 日期：2026-12-03 ｜ 基线：`f09094c`
> 结论：有保留不通过（P0 0 条，P1 2 条待修，P2 1 条顺手修；前序 24 项已 `verified`）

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
| P1-14 | P1 | HTTP 代理支持 `gzip/deflate, chunked` 复合传输编码转发与非法组合 `400` 拦截 | `packages/server/src/http-gateway/index.ts:120-132`, `packages/server/src/http-gateway/io.ts:29-34,124-135` | implementation | verified |
| P1-15 | P1 | Eolink 导入器严格区分数值分页对象与普通含 `content` 业务对象并支持 `paged → quote4j` 迁移 | `packages/server/src/services/eolink-importer.ts:177-199,272-286,363-387` | implementation | verified |
| P1-16 | P1 | Thompson NFA 正则执行器移除 `16,384` 截断并支持 `8 MiB` 合法请求体线性匹配 | `packages/shared/src/http.ts:82,390-435` | implementation | verified |
| P2-6 | P2 | `docker-compose.yml` 优先尊重显式 `PUBLIC_HTTP_PORT / PUBLIC_NDB_PORT` | `docker-compose.yml:13-14` | implementation | verified |
| P2-7 | P2 | `mergeLogs` 在 `1000` 条缓冲满且有重叠点时剔除同毫秒已淘汰旧记录 | `packages/web/src/state/scenes.ts:147-187` | implementation | verified |
| P1-17 | P1 | HTTP 代理转发 `Transfer-Encoding` 时将分号后的扩展参数值一并转为小写（如 `profile=ExactCase → profile=exactcase`） | `packages/server/src/http-gateway/io.ts:29-34`, `packages/server/src/http-gateway/index.ts:128`（修复提交 `e07a337`） | implementation | fixed |
| P1-18 | P1 | Eolink 增量合并缺少 `quote4j({ content: [...] }) → paged` 反向升级对称迁移，导致已存 `content` 行数据被清空且 `envelopeId` 未切为 `paged` | `packages/server/src/services/eolink-importer.ts:363-393`（修复提交 `e07a337`） | implementation | fixed |
| P2-8 | P2 | `CaptureLog` 缺少服务端单调递增 `seq`，导致前端 `mergeLogs` 在无重叠且同毫秒到达首条新 SSE 事件时误丢新事件 | `packages/shared/src/model.ts:148-164`, `packages/server/src/capture/logs.ts:89-95`, `packages/web/src/state/scenes.ts:147-205`（修复提交 `e07a337`, `3120aeb`） | implementation | fixed |

前后端修复提交 `e07a337` 与 `3120aeb` 已完成 `P1-17`、`P1-18` 与 `P2-8` 闭环修复，待独立复验核销。

## AC 覆盖检查

| AC | 状态 |
|----|------|
| AC-1 | ✅ |
| AC-2 | ✅ |
| AC-3 | ✅ |
| AC-4 | ⚠️（`Transfer-Encoding` 转发需保留分号扩展参数值原始大小写 `P1-17`） |
| AC-5 | ✅ |
| AC-6 | ✅ |
| AC-7 | ✅ |
| AC-8 | ⚠️（Eolink 增量重导入从 `{ content: [...] }` 演进为 `paged` 时需保留原 `content` 行并同步 `envelopeId` `P1-18`） |
| AC-9 | ✅ |
| AC-10 | ✅ |

## P0 - 必须修复（阻塞）

无。

## P1 - 建议修复（阻塞）

### [P1-17] HTTP 代理转发 `Transfer-Encoding` 时不应将分号扩展参数值转为小写
- 位置：`packages/server/src/http-gateway/io.ts:29-34`、`packages/server/src/http-gateway/index.ts:120-132`
- 建议：仅对每个逗号项 `;` 之前的编码名称做 `.trim().toLowerCase()` 用于校验末项 `chunked` 及 `Preview` 解压判定；转发至上游时保留原始 `Transfer-Encoding` 参数大小写（仅 trim 逗号项首尾空白）。

### [P1-18] Eolink 增量导入补齐 `quote4j → paged` 反向升级对称保数迁移
- 位置：`packages/server/src/services/eolink-importer.ts:363-394`
- 建议：当 `existing.envelopeId === "quote4j"`（根 `Object` 含数组型 `content` 子字段）增量合并至 `item.envelopeId === "paged"` 时，提取各 `CUSTOM_DATA` 场景中 `scene.data.content` 作为新列表行（若含数值 `pageNo/pageSize/total` 同步拷入 `scene.page`），将 `existing.envelopeId` 切为 `"paged"` 并以原 `content` 子字段作为 `priorSchema` 参与 `compare`。

## P2 - 可选优化

### [P2-8] 为 `CaptureLog` 附带单调递增 `seq` 消除 `mergeLogs` 同毫秒无重叠歧义
- 位置：`packages/shared/src/model.ts:148-164`、`packages/server/src/capture/logs.ts:89-95`、`packages/web/src/state/scenes.ts:147-187`
- 建议：在 `CaptureLog` 增加可选 `seq?: number`（由 `Captures.record` 写入 `++this.recorded`）；`mergeLogs` 在两端具备 `seq` 时直接按 `b.seq - a.seq` 全序去重截断，无 `seq` 时对 `firstOverlapIdx < 0 && current.length < limit && t === headTs` 保留在途新事件。
