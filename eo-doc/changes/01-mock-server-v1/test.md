# 多协议接口设计与叠加代理联调平台一期完整实现 测试报告
> 日期：2026-12-03 ｜ 基线：`e7a2cda` ｜ 结论：不通过（失败 9 项）

## 未决清单
| 项 | 失败现象 | 位置 | 修复 commit | 状态 |
|----|---------|------|------------|------|
| F-1 | 自定义 `PAGED_CONTENT` 包壳（`mountPath: "data.items"` / `"items"`）调用 `parseEnvelope` 抛 `TypeError: Cannot read properties of undefined (reading 'pageNo')` | `packages/shared/test/adversarial-gaps.test.ts`（`custom paged envelope round-trips...`） | `14066e0` | fixed |
| F-2 | 上游返回 `>256KB` 明文 JSON 或 `gzip` 压缩 JSON 时，`:3001` 透传抓包日志 `preview` 为空串 `""`，未保留前 `256KB` 解压文本预览 | `packages/server/test/adversarial-gaps.test.ts`（`streaming proxy retains first 256KB...`） | `14066e0` | fixed |
| F-3 | `httpUpstreamUrl` / `ndbUpstreamUrl` 指向本机 `:3000/:3001/:3002` 时，`POST /admin-api/record/http` 与 `record/ndb` 未触发防自环拦截 | `packages/server/test/adversarial-gaps.test.ts`（`live recording rejects self-loop...`） | `14066e0` | fixed |
| F-4 | 带点号的 `query` 参数 `quote.code` 与 `header` 参数 `X-Client.Ver` 被误按嵌套路径拆分读取，合法请求误返 `400` | `packages/server/test/adversarial-gaps.test.ts`（`dotted query and header keys...`） | `14066e0` | fixed |
| F-5 | `requestMode: 0` 会话下槽位由真服切本地 Mock 时，网关发往上游的 `cancel` 报文 `sql` 未序列化为 `"__2__"` 转义字符串 | `packages/server/test/adversarial-gaps.test.ts`（`legacy requestMode 0 NDB sessions...`） | `14066e0` | fixed |
| F-6 | 设置 `HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL` 初始化全新 `Store` 时未读取环境变量覆盖默认上游地址 | `packages/server/test/adversarial-gaps.test.ts`（`initial store defaults respect...`） | `14066e0` | fixed |
| F-7 | 新建含多 `CUSTOM_DATA` 场景接口时副场景未按 `schema` 补齐默认字段，且 `GET /admin-api/docs/share-data` 缺少 `envelopes` 与 `errorTemplates` | `packages/server/test/adversarial-gaps.test.ts`（`multi-scene endpoint creation aligns...`） | `14066e0` | fixed |
| F-8 | `POST /admin-api/http-endpoints/parse-json` 传入未知 `envelopeId` 时抛未防护 `TypeError` 而非 `包壳不存在` | `packages/server/test/adversarial-gaps.test.ts`（`admin and gateway reject unknown envelope...`） | `14066e0` | fixed |
| F-9 | `docker-compose.yml` 未透传 `HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL` 环境变量 | `packages/web/test/adversarial-gaps.test.ts`（`docker-compose forwards upstream...`） | `b28df59` | fixed |

修复提交 `14066e0`（后端/共享层）与 `b28df59`（前端/容器编排）已通过共享库 5/5、服务端真实 H5 SDK 21/21 和 Web 30/30（共 56/56 全绿，零跳过）。三包构建与无头浏览器 12 视口矩阵、20 项交互审计全部通过。F-1 至 F-9 待独立复验核销。

## 缺口补缺摘要
1. **存量测试审计结论**：原三包共 `41` 项测试（`server` 14 + `shared` 3 + `web` 24）断言真实、无跳过或硬编码作弊，执行 `npm test` 全部通过，但主要聚焦正向主路径与基础异常，未覆盖自定义挂载路径分页反解析、`>256KB` 大响应旁路流式解压截断、录制接口自环防护、含点号扁平参数名、`requestMode: 0` 上游取消包转义、新建多场景对齐、只读页自定义包壳数据及容器上游环境变量覆盖。
2. **新增永久对抗补缺测试资产**：
   - `packages/shared/test/adversarial-gaps.test.ts`（2 项）：覆盖自定义嵌套/根路径 `PAGED_CONTENT` 往返解析、URL 编码路径参数解码、静态段权重平局裁决及嵌套量词/字符类转义 ReDoS 拦截（1 过 1 败）。
   - `packages/server/test/adversarial-gaps.test.ts`（7 项）：覆盖 `>256KB` 明文与 `gzip` 流式代理预览截断、`record/http` 与 `record/ndb` 自环拦截（对照 `debug/*` 正常放行）、含 `.` 的 `query/header` 参数与 `body` 点号路径共存、`requestMode: 0` 会话上游 `cancel` 转义、`Store` 环境变量默认值、多场景创建对齐与 `share-data` 自定义包壳下发、未知 `envelopeId` / `__proto__` 原型污染 / `/..%2f..%2f` 目录穿越与畸形 URI 编码防护（7 项命中待修缺陷）。
   - `packages/web/test/adversarial-gaps.test.ts`（2 项）：覆盖剪贴板空尾格与复杂单元格解析边界、`docker-compose.yml` 上游环境变量透传契约（1 过 1 败）。
3. **本轮执行命令与关键输出**：
   - `npm run build`：三包 TypeScript 与 Vite 生产构建通过。
   - `npm test --workspace @mock-server/shared`：`5` 项（`4 pass / 1 fail`）。
   - `npm test --workspace @mock-server/server`：`21` 项（`14 pass / 7 fail`）。
   - `npm test --workspace @mock-server/web`：`26` 项（`25 pass / 1 fail`）。
