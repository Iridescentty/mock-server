# 多协议接口设计与叠加代理联调平台一期完整实现 测试报告
> 日期：2026-12-03 ｜ 基线：`f09094c` ｜ 结论：不通过（收敛微点失败 3 项 `F-21 ~ F-23`，前序 20 项已 `verified`）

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
| F-21 | HTTP 代理转发含扩展参数的 `Transfer-Encoding` 时将 `profile=ExactCase` 转为小写 | `packages/server/test/adversarial-gaps.test.ts` | `e07a337` | fixed |
| F-22 | Eolink 增量导入从 `quote4j({ content: [...] })` 演进为 `paged` 时丢失已存 `content` 行且未更新 `envelopeId` | `packages/server/test/adversarial-gaps.test.ts` | `e07a337` | fixed |
| F-23 | `mergeLogs` 在无重叠且同毫秒收到首条在途新 SSE 事件时误丢该事件 | `packages/web/test/adversarial-gaps.test.ts` | `3120aeb` | fixed |

前后端修复提交 `e07a337` 与 `3120aeb` 已通过三包构建与全量 `71/71` 项测试（`shared` 6/6、`server` 30/30、`web` 35/35，均 0 跳过）。实测上游收到大小写及引号内逗号、空格均保留的参数值；分页升级后，多数据场景的原有行及数值分页信息均保留；抓包列表与 SSE 实时、重连回放使用同一单调序号，前端 `mergeLogs` 在同毫秒容量淘汰、无重叠首条新事件与服务端重启跨纪元合并下均精确有序且无误删。`F-21 ~ F-23` 待独立核销。

## 缺口补缺摘要
1. 根据 PR #1 第 3 轮增量终审指出的 3 处对称性/序号微点，已在 `packages/{server,web}/test/adversarial-gaps.test.ts` 补入红灯复现断言（`F-21 ~ F-23`）。
2. 按用户裁决，由原前后端实现线程一次性修透后，经主控全量回归核销直接执行 `eo-archive` 并合并 PR #1 至 `main`。
