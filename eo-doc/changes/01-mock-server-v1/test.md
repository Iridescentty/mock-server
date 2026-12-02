# 多协议接口设计与叠加代理联调平台一期完整实现 测试报告
> 日期：2026-12-03 ｜ 基线：`378d746` ｜ 结论：通过

## 未决清单
| 项 | 失败现象 | 位置 | 修复 commit | 状态 |
|----|---------|------|------------|------|
| F-1 | 自定义 `PAGED_CONTENT` 包壳（`mountPath: "data.items"` / `"items"`）调用 `parseEnvelope` 抛 `TypeError` | `packages/shared/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-2 | 上游返回 `>256KB` 明文 JSON 或 `gzip` 压缩 JSON 时，`:3001` 透传抓包日志 `preview` 为空串 `""` | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-3 | `httpUpstreamUrl` / `ndbUpstreamUrl` 指向本机 `:3000/:3001/:3002` 时，`POST /admin-api/record/http` 与 `record/ndb` 未触发防自环拦截 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-4 | 带点号的 `query` 参数 `quote.code` 与 `header` 参数 `X-Client.Ver` 被误按嵌套路径拆分读取 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-5 | `requestMode: 0` 会话下槽位由真服切本地 Mock 时，网关发往上游的 `cancel` 报文 `sql` 未序列化为 `"__2__"` 转义字符串 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-6 | 设置 `HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL` 初始化全新 `Store` 时未读取环境变量覆盖默认上游地址 | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-7 | 新建含多 `CUSTOM_DATA` 场景接口时副场景未按 `schema` 补齐默认字段，且 `GET /admin-api/docs/share-data` 缺少 `envelopes` 与 `errorTemplates` | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-8 | `POST /admin-api/http-endpoints/parse-json` 传入未知 `envelopeId` 时抛未防护 `TypeError` 而非 `包壳不存在` | `packages/server/test/adversarial-gaps.test.ts` | `14066e0` | verified |
| F-9 | `docker-compose.yml` 未透传 `HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL` 环境变量 | `packages/web/test/adversarial-gaps.test.ts` | `b28df59` | verified |

## 缺口补缺摘要
1. **永久测试资产全景（共 `56` 项，100% 通过，零跳过）**：
   - `@mock-server/shared`（`5/5` 通过）：`core.test.ts`（3 项）+ `adversarial-gaps.test.ts`（2 项，覆盖自定义嵌套/根路径分页包壳往返、URI 编码路径参数解码、静态段权重平局裁决与嵌套量词/字符类转义 ReDoS 拦截）。
   - `@mock-server/server`（`21/21` 通过，真实 `NDBCLIAPI.js` 归档与无归档可移植回退解码器双路径均 `21/21` 通过）：`http-gateway.test.ts`、`storage-and-admin.test.ts`、`ndb-codec.test.ts`、`ndb-gateway.test.ts`、`eolink-capture-e2e.test.ts`、`sdk-e2e.test.ts`（14 项）+ `adversarial-gaps.test.ts`（7 项，覆盖 `>256KB` 明文/gzip 流式代理预览截断、`record/*` 自环 `508` 拦截与 `debug/*` 隔离、含 `.` 的 `query/header` 参数与 `body` 点号路径共存、`requestMode: 0` 会话上游 `cancel` 转义、`Store` 环境变量默认值、多场景创建对齐与 `share-data` 自定义包壳下发、未知 `envelopeId` / `__proto__` 原型污染 / `/..%2f..%2f` 目录穿越与畸形 URI 编码防护）。
   - `@mock-server/web`（`30/30` 通过）：`client.test.ts`、`state.test.ts`、`table.test.ts`、`docs.test.ts`、`adversarial-gaps.test.ts`（覆盖剪贴板边界、多场景 `schema` 实时对齐、`FaultEditor` 动作切换清理、`/docs/share` 自定义包壳与异常场景汇总、构建产物 `DESIGN.md` Token 审计与 `docker-compose.yml` 环境变量透传）。
2. **一次性探针与复验命令输出**：
   - `npm test`：`server` 21/21、`shared` 5/5、`web` 30/30 全部通过；
   - `NDBCLIAPI_H5_ARCHIVE=/nonexistent/archive.tar.bz2 npm test --workspace @mock-server/server`：21/21 全部通过；
   - 跨分片损坏 `gzip` 响应流探针：原始字节流完整透传至下游客户端（`not-valid-gzip-data-second-chunk`），旁路解压器安全降级 `preview: ""` 零异常泄漏；
   - `docker compose config --quiet`：退出码 `0`。
