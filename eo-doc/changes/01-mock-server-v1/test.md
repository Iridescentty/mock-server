# 多协议接口设计与叠加代理联调平台一期完整实现 测试报告
> 日期：2026-12-03 ｜ 基线：`079cb0c` ｜ 结论：通过（全仓 `71/71` 测试通过，累计 23 项缺陷单全部 `verified`）

## 未决清单
| 项 | 失败现象 | 位置 | 修复 commit | 状态 |
|----|---------|------|------------|------|
| F-1 | 自定义 `PAGED_CONTENT` 包壳调用 `parseEnvelope` 抛 `TypeError` | `packages/shared/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-2 | 上游返回 `>256KB` 明文或 `gzip` JSON 时抓包 `preview` 为空串 `""` | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-3 | `record/http` 与 `record/ndb` 指向本机网关端口未触发防自环拦截 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-4 | 带点号的 `query / header` 参数被误按嵌套路径拆分读取 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-5 | `requestMode: 0` 会话下槽位切换时发往上游的 `cancel` 未序列化为转义字符串 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-6 | 全新 `Store` 未读取 `HTTP_UPSTREAM_URL / NDB_UPSTREAM_URL / EOLINK_URL` 环境变量 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-7 | 新建多 `CUSTOM_DATA` 场景副场景未对齐且 `share-data` 缺少自定义包壳 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-8 | `parse-json` 传入未知 `envelopeId` 抛未防护 `TypeError` | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-9 | `docker-compose.yml` 未透传上游覆盖环境变量 | `packages/web/test/adversarial-gaps.test.ts` | `b28df59` | verified |
| F-10 | `safeRegex` 未拦截组外相邻重叠重复量词（`a+a+$`、`.*.*x`、`\w+\d+!`） | `packages/shared/test/adversarial-gaps.test.ts` | `99a4661` | verified |
| F-11 | NDB 已订阅槽位收到 `resend: 1` 后发往上游的请求退化为空差分且丢失 `resend: 1` | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | verified |
| F-12 | HTTP 代理转发带单一 `chunked` 请求体的 `GET / DELETE` 时丢失分块帧边界 | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | verified |
| F-13 | `~180KB` 抓包预览触发 SSE 背压时连接被立即销毁丢事件，且不支持 `Last-Event-ID` 补拉 | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | verified |
| F-14 | Eolink 含普通 `result.content: string` 的 OpenAPI 被误判为 `paged` 且 NDB `features.params` 保存漏检高危正则 | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | verified |
| F-15 | 前端 `ndbSaveIssue` 未拦截 `features.params` 高危正则且 `DataTab` 自定义包壳粘贴 `quote4j` 需切换 `none` 保留根结构 | `packages/web/test/adversarial-gaps.test.ts` | `4a2c78e` | verified |
| F-16 | `safeRegex` / `satisfies` 对 `>16,384` 字符合法输入硬性返回 `false` | `packages/shared/test/adversarial-gaps.test.ts` | `0b4de11` | verified |
| F-17 | HTTP 代理转发复合 `Transfer-Encoding: gzip, chunked` 请求时丢失编码链 | `packages/server/test/adversarial-gaps.test.ts` | `0b4de11` | verified |
| F-18 | Eolink 导入器将单字段 `{ content: [...] }` 或带字符串 `size` / 额外业务字段的对象误判为 `paged` | `packages/server/test/adversarial-gaps.test.ts` | `0b4de11` | verified |
| F-19 | `docker-compose.yml` 未优先读取显式传入的 `PUBLIC_HTTP_PORT / PUBLIC_NDB_PORT` | `packages/web/test/adversarial-gaps.test.ts` | `e1adb15` | verified |
| F-20 | `mergeLogs` 在有重叠点容量上限边界被同毫秒已淘汰旧记录挤掉服务端保留记录 | `packages/web/test/adversarial-gaps.test.ts` | `e1adb15` | verified |
| F-21 | HTTP 代理转发含扩展参数的 `Transfer-Encoding` 时将 `profile=ExactCase` 转为小写 | `packages/server/test/adversarial-gaps.test.ts` | `e07a337` | verified |
| F-22 | Eolink 增量导入从 `quote4j({ content: [...] })` 演进为 `paged` 时丢失已存 `content` 行且未更新 `envelopeId` | `packages/server/test/adversarial-gaps.test.ts` | `e07a337` | verified |
| F-23 | `mergeLogs` 在无重叠且同毫秒收到首条在途新 SSE 事件时误丢该事件 | `packages/web/test/adversarial-gaps.test.ts` | `3120aeb` | verified |

## 缺口补缺摘要
1. 多轮独立审计与 PR 终审累计沉淀永久回归测试至 `packages/{shared,server,web}/test/`，全仓自动化用例达 `71/71`（`@mock-server/shared` `6/6`、`@mock-server/server` `30/30`、`@mock-server/web` `35/35`，零跳过）。
2. 双路径实测 `@mock-server/server`（加载真实厂商 `NDBCLIAPI.js` 归档及缺失归档回退路径）各 `30/30` 通过；`docker compose config`、生产容器三端口持久化与 `git diff --check main..HEAD` 全部通过。
