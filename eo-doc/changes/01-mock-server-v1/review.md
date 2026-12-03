---
title: 多协议接口设计与叠加代理联调平台一期完整实现代码审查报告
change_id: mock-server-v1
created: 2026-12-03
summary: 完成终轮代码复审与全量回归核销，累计 27 项发现（1 P0 + 18 P1 + 8 P2）全部核销为 verified，AC-1 至 AC-10 全部满足，审查通过。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 代码审查报告

> 关联：[change.md](change.md)（检查表：其 §2）｜ 日期：2026-12-03 ｜ 基线：`079cb0c`
> 结论：通过（P0 0 条，P1 0 条未决；累计 27 项发现全部 `verified`）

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
| P1-14 | P1 | HTTP 代理支持 `gzip/deflate, chunked` 复合传输编码转发与非法组合 `400` 拦截 | `packages/server/src/http-gateway/index.ts:120-136`, `packages/server/src/http-gateway/io.ts:29-61,151-162` | implementation | verified |
| P1-15 | P1 | Eolink 导入器严格区分数值分页对象与普通含 `content` 业务对象并支持 `paged → quote4j` 迁移 | `packages/server/src/services/eolink-importer.ts:177-199,272-286,363-387` | implementation | verified |
| P1-16 | P1 | Thompson NFA 正则执行器移除 `16,384` 截断并支持 `8 MiB` 合法请求体线性匹配 | `packages/shared/src/http.ts:82,390-435` | implementation | verified |
| P2-6 | P2 | `docker-compose.yml` 优先尊重显式 `PUBLIC_HTTP_PORT / PUBLIC_NDB_PORT` | `docker-compose.yml:13-14` | implementation | verified |
| P2-7 | P2 | `mergeLogs` 在 `1000` 条缓冲满且有重叠点时剔除同毫秒已淘汰旧记录 | `packages/web/src/state/scenes.ts:147-205` | implementation | verified |
| P1-17 | P1 | HTTP 代理仅按编码名小写校验，转发时原样保留扩展参数大小写及引号内逗号与空格 | `packages/server/src/http-gateway/io.ts:29-61`, `packages/server/src/http-gateway/index.ts:120-136` | implementation | verified |
| P1-18 | P1 | Eolink 增量合并补齐 `quote4j({ content: [...] }) ↔ paged` 双向无损保数迁移并同步内置包壳变更 | `packages/server/src/services/eolink-importer.ts:363-425` | implementation | verified |
| P2-8 | P2 | `CaptureLog` 输出服务端单调递增 `seq` 且前端 `mergeLogs` 接入 `seq` 全序合并消除同毫秒无重叠歧义 | `packages/shared/src/model.ts:151`, `packages/server/src/capture/logs.ts:88-94`, `packages/web/src/state/scenes.ts:147-205` | implementation | verified |

## AC 覆盖检查

| AC | 状态 |
|----|------|
| AC-1 | ✅ |
| AC-2 | ✅ |
| AC-3 | ✅ |
| AC-4 | ✅ |
| AC-5 | ✅ |
| AC-6 | ✅ |
| AC-7 | ✅ |
| AC-8 | ✅ |
| AC-9 | ✅ |
| AC-10 | ✅ |

## P0 - 必须修复（阻塞）

无。

## P1 - 建议修复（阻塞）

无（累计 18 项 P1 已全部修复并经逐项复验核销）。

## P2 - 可选优化

无（累计 8 项 P2 已全部顺手修复并核销）。
