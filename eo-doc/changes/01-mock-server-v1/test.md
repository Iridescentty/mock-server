# 多协议接口设计与叠加代理联调平台一期完整实现 测试报告
> 日期：2026-12-03 ｜ 基线：`127f46b` ｜ 结论：不通过（失败 6 项，前序 9 项已 verified）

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
| F-10 | `safeRegex` 未拦截组外相邻重叠重复量词（`a+a+$`、`.*.*x`、`\w+\d+!`） | `packages/shared/test/adversarial-gaps.test.ts` | `99a4661` | fixed |
| F-11 | NDB 已订阅槽位收到 `resend: 1` 后发往上游的请求退化为空差分且丢失 `resend: 1` | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | fixed |
| F-12 | HTTP 代理转发带分块请求体的 `GET / DELETE` 时丢失分块帧边界导致上游返 `400` | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | fixed |
| F-13 | `~180KB` 抓包预览触发 SSE 背压时连接被立即销毁丢事件，且不支持 `Last-Event-ID` 补拉 | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | fixed |
| F-14 | Eolink 含普通 `result.content: string` 的 OpenAPI 被误判为 `paged` 且 NDB `features.params` 保存漏检高危正则 | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | fixed |
| F-15 | 前端 `ndbSaveIssue` 未拦截 `features.params` 中的高危正则（另需补 `DataTab` 自定义包壳粘贴 `quote4j` 切换 `none` 回归测试） | `packages/web/test/adversarial-gaps.test.ts` | | open |

后端与共享层修复提交 `99a4661` 已通过三包构建。共享层 6/6，服务端真实 H5 SDK 与缺失归档回退各 28/28，均无跳过。SSE 用例将夹具由 2,400 行增至 4,000 行（182,931 字节），保留原断言，已验证大帧完整送达、重连按顺序补拉、慢客户端限额和订阅隔离。F-10 至 F-14 待独立核销，前端 F-15 仍待修复。

## 缺口补缺摘要
1. 根据 PR #1 第 1 轮独立代码终审（`GPT-6.2-Sol Extra High`）发现的深层协议与流控边界，扩充 `packages/{shared,server,web}/test/adversarial-gaps.test.ts` 共新增 `5` 个永久集成/单测用例（全仓测试总数增至 `61` 项），全部精准红灯复现（`F-10 ~ F-15`）。
2. 待原前后端实施子线程按 `/eo-fix` 循环内分支修复后，在主控执行第 3 轮（终轮）`eo-review` + `eo-test` 核销与全栈回归，随后推送并发起 `GPT-6.2-Sol Extra High` 第 2 轮 PR 终审。
