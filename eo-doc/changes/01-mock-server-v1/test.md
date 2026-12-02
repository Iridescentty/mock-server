# 多协议接口设计与叠加代理联调平台一期完整实现 测试报告
> 日期：2026-12-03 ｜ 基线：`e42ac70` ｜ 结论：通过（全仓 `68/68` 测试通过，累计 15 项缺陷单全部 `verified`）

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
| F-12 | HTTP 代理转发带分块请求体的 `GET / DELETE` 时丢失分块帧边界导致上游返 `400` | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | verified |
| F-13 | `~180KB` 抓包预览触发 SSE 背压时连接被立即销毁丢事件，且不支持 `Last-Event-ID` 补拉 | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | verified |
| F-14 | Eolink 含普通 `result.content: string` 的 OpenAPI 被误判为 `paged` 且 NDB `features.params` 保存漏检高危正则 | `packages/server/test/adversarial-gaps.test.ts` | `99a4661` | verified |
| F-15 | 前端 `ndbSaveIssue` 未拦截 `features.params` 高危正则且 `DataTab` 自定义包壳粘贴 `quote4j` 需切换 `none` 保留根结构 | `packages/web/test/adversarial-gaps.test.ts` | `4a2c78e` | verified |

## 缺口补缺摘要
1. 两轮独立审计与 PR 首轮终审累计沉淀永久回归测试至 `packages/{shared,server,web}/test/adversarial-gaps.test.ts`，全仓自动化用例达 `68/68`（`@mock-server/shared` `6/6`、`@mock-server/server` `28/28`、`@mock-server/web` `34/34`，零跳过）。
2. 双路径实测 `@mock-server/server`（加载真实厂商 `NDBCLIAPI.js` 归档及 `NDBCLIAPI_H5_ARCHIVE=/nonexistent/archive.tar.bz2` 缺失归档回退路径）各 `28/28` 通过；`docker compose config --quiet` 与生产镜像 `docker build` + 三端口容器运行及 `PUBLIC_HTTP_PORT / PUBLIC_NDB_PORT` 对外地址联动验证全部通过。
