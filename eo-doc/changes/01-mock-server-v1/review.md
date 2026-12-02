---
title: 多协议接口设计与叠加代理联调平台一期完整实现代码审查报告
change_id: mock-server-v1
created: 2026-12-03
summary: 第 2 轮增量复审通过（累计 11 项 Finding 全部核销 verified，无新引入问题）。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 代码审查报告

> 关联：[change.md](change.md)（检查表：其 §2）｜ 日期：2026-12-03 ｜ 基线：`378d746`
> 结论：通过

## 对抗审查与增量复验攻击面记录

1. **第 1 轮全量对抗审读（基线 `e7a2cda`）**：覆盖自定义挂载路径分页包壳反解析、`>256KB` 大响应明文/压缩流旁路预览截断、网关与录制端点防自环、含点号扁平参数名 vs `body` 点号深层路径、高危 ReDoS 正则、NDB `requestMode: 0` 会话上游取消包转义、多子表保留键与原型污染防护、跨场景字段对齐、`/docs/share` 自定义包壳与异常表展示、`DESIGN.md` Token 及全仓零溯源注释纪律。
2. **第 2 轮增量修复对抗核验（`9413c2d..378d746`，修复提交 `14066e0` + `b28df59`）**：
   - 逐行核验 `Preview` 流式解压器（含额外注入跨分片损坏 `gzip` 字节流探针，确认原始流零阻塞原样透传且异常不泄漏）；
   - 核验 `parseEnvelope` 嵌套与顶层自定义分页包壳往返、`record/{http,ndb}` 自环 `508` 拦截与 `debug/{http,ndb}` 内部转发隔离、`requestMode: 0` 会话 `encodeLegacySql` 取消帧序列化；
   - 核验 `ShareData` + `SharePage.tsx`（`docs.ts`）自定义包壳示例、HTTP/NDB 异常场景与条件规则表、NDB 四端 `table.query(...)` 调用示例在 `1280px / 768px / 375px` 亮/暗双模截图中的实际排版与零横向溢出；
   - 核验全仓源码与测试注释零流程溯源标注，确认修复 diff 未引入新 P0/P1/P2 缺陷。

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

无未决项（`P0-1` 已于 `14066e0` 修复并复验通过）。

## P1 - 建议修复（阻塞）

无未决项（`P1-1 ~ P1-7` 已于 `14066e0` 与 `b28df59` 修复并复验通过）。

## P2 - 可选优化

无未决项（`P2-1 ~ P2-3` 已于 `14066e0` 与 `b28df59` 一并修复并复验通过）。
