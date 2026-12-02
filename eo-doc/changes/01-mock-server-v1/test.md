# 多协议接口设计与叠加代理联调平台一期完整实现 测试报告
> 日期：2026-12-03 ｜ 基线：`0f43dbb` ｜ 结论：不通过（残余组合边界失败 5 项 `F-16 ~ F-20`，前序 15 项已 `verified`）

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
| F-16 | `safeRegex` / `satisfies` 对 `>16,384` 字符合法输入硬性返回 `false` 导致 `^APPROVED:` 等常规正则失配 | `packages/shared/test/adversarial-gaps.test.ts` | `0b4de11` | fixed |
| F-17 | HTTP 代理转发复合 `Transfer-Encoding: gzip, chunked` 请求时丢失编码链导致上游收到空体返 `400` | `packages/server/test/adversarial-gaps.test.ts` | `0b4de11` | fixed |
| F-18 | Eolink 导入器将单字段 `{ content: [...] }` 或带字符串 `size` / 额外业务字段的对象误判为 `paged` | `packages/server/test/adversarial-gaps.test.ts` | `0b4de11` | fixed |
| F-19 | `docker-compose.yml` 未优先读取显式传入的 `PUBLIC_HTTP_PORT / PUBLIC_NDB_PORT` | `packages/web/test/adversarial-gaps.test.ts` | `e1adb15` | fixed |
| F-20 | `mergeLogs` 在容量上限边界被同毫秒已淘汰旧记录挤掉服务端保留记录 | `packages/web/test/adversarial-gaps.test.ts` | `e1adb15` | fixed |

后端修复提交 `0b4de11` 与前端/容器编排修复提交 `e1adb15` 已通过三包构建与全仓 70/70 测试（共享层 6/6、服务端 29/29、Web 35/35，零跳过）。新增实测覆盖同一上游连接上的复合分块编码、导入后网关返回 `size: "XL"` 与 `label: "现货"`、旧分页数据重导入、8,388,608 字节 JSON 请求体条件匹配、Compose 显式公布端口优先级及抓包环形缓冲同毫秒容量边界。F-16 至 F-20 待独立核销。

## 缺口补缺摘要
1. 根据 PR #1 第 2 轮独立代码终审（`GPT-6.2-Sol Extra High`）复现的 3 项残余组合边界 P1 与 2 项 P2，已在 `packages/{shared,server,web}/test/adversarial-gaps.test.ts` 补入精确红灯断言（`F-16 ~ F-20`）。
2. 按用户授权，串行派回原前后端实施子线程收敛修复，经主控全量回归核销后追加 1 轮 `GPT-6.2-Sol Extra High` 增量核销并归档合入 `main`。
