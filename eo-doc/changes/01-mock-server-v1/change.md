---
id: mock-server-v1
seq: 1
title: 多协议接口设计与叠加代理联调平台一期完整实现
summary: 落地三端口 HTTP/NDB 双协议 Mock 与透明代理网关及 Daylight IDE 可视化工作台
brief: PR 第 3 轮增量终审反馈的传输编码参数大小写保留、分页对称升级迁移与抓包单调序号合并已全部修复合龙。启动后访问 :3000 进入工作台、:3000/docs/share 查看只读接口手册，显式公布端口与映射端口按优先级联动生效。验收可运行 npm test 核验全仓 71 项测试并对照 evidence.md 查看三视口实测截图。
status: archived
type: bootstrap
base_commit: b0d8570
commits: ["0780ecc..c981877"]
issue: ~
pr: https://github.com/Iridescentty/mock-server/pull/1
created: 2026-12-02
---

# 多协议接口设计与叠加代理联调平台一期完整实现

## §1 解决什么问题

证券行情中心与周边中台研发同时存在 HTTP JSON 接口与厂商 `NDBCLIAPI`（`ncloud` WebSocket 二进制词典帧 + 偏移差分二维表）双轨协议。新需求开发期接口未落库导致上下游无接口可调，而移动端与 H5 全局仅能连接单一 `ip:port`，若切往普通空白 Mock 服务会导致同页面存量真实行情断流；同时手写 NDB 偏移/差分报文与模拟异常场景成本极高。本次从零构建一体化 `mock-server` 一期完整系统，让团队仅替换一次连接地址即可实现「新增接口走可视化表格造数与异常注入 + 存量接口自动透明转发真服」同屏混跑。

已钉决策：
- **需求与协议唯一基线** → 严格遵循仓内已定稿的 [docs/PRD.md](../../../docs/PRD.md)（v1.3）全部一期范围（§8.1 In Scope），明确排除本地 Mock 后台定时随机跳价 `sub` 推送、遗留 NDB HTTP `/quote?query=`、完整关系型 SQL 引擎、多租户登录与回写 Eolink（§8.2 Out of Scope）。
- **视觉与 UI 唯一真相源** → 严格遵循根目录 [DESIGN.md](../../../DESIGN.md)（`Daylight IDE` 岛式三栏骨架、`Paper Slate` 微冷纸白亮色默认 + 分层暗色双模、`Royal Indigo` 纯色实心主色、双编码柔和语义胶囊、`Bricolage Grotesque` + `Instrument Sans` / `Noto Sans SC` + `IBM Plex Mono` 全局数值 `tabular-nums`、`8px` 间距刻度与 `12/8/6px` 嵌套圆角）。
- **单仓工程与运行时选型** → 采用 `npm workspaces` 单仓三包结构（`packages/shared`、`packages/server`、`packages/web`，统一使用宿主机内置 `npm`）；SQLite 采用 Node.js 原生内置 `node:sqlite`（`DatabaseSync` + `PRAGMA journal_mode = WAL`，宿主机 `v25.9.0` 与 Docker `node:24-slim` 零原生编译依赖），配合内存不可变路由快照保证低延迟。
- **三端口物理隔离与管理 API 命名空间** → 单进程默认监听 `3000`（`ADMIN_PORT`：托管前端 SPA、免编辑只读分享路由 `/docs/share` 及 `/admin-api/*`）、`3001`（`HTTP_GATEWAY_PORT`：HTTP Mock 与透明代理网关，默认上游 `https://fzquote4j.yjbtest.com`）、`3002`（`NDB_GATEWAY_PORT`：NDB `ncloud` WebSocket 网关，默认上游 `ws://180.169.107.57:30110`）。
- **跨模型分批实施与独立审查闭环** → 后端（Batch 1 + Batch 2，共 `TODO-1 ~ TODO-4`）由 `GPT-6.2-Astra Extra High` 实施，前端与容器联调收口（Batch 3，共 `TODO-5 ~ TODO-7`）由 `Claude Opus 5.5 Medium`（额度不足切 `Gemini 4 Carbon Medium`）实施；方案经 `Gemini 4 Neon High` 审查收敛，代码经主控 `eo-review` / `eo-test` 闭环及 PR 阶段 `GPT-6.2-Sol Extra High` 终审通过后合入 `main`。

## §2 完成后我应该看到什么

- [x] AC-1 [自动] 单条启动命令拉起服务后，`3000` 端口正常返回工作台页面与 `/admin-api/health` 三端口健康状态；带凭证与自定义头的跨域前端向 `3001` 发起 `OPTIONS` 预检及业务请求时获得动态反射的合规 CORS 响应，且被 Mock 的 `/admin-api/*` 同名业务路径与 `3000` 管理端互不干扰；`3002` 对普通 HTTP `GET` 返回健康与接入说明 JSON，对 WebSocket 连接成功完成 `ncloud` 子协议（及无子协议头）握手；当上游地址被设为本机网关端口或请求带自环头时立即返回 HTTP `508 Loop Detected`。
- [x] AC-2 [自动] 新建 HTTP 接口并分别选用 `quote4j` 标准包壳、列式 `field+record` 包壳、分页 `content` 包壳（支持总条数自动联动与手动固定值覆盖）及无包壳时，请求 `3001` 均返回对应精确 JSON；执行行情语义造数（`1~500` 行）产出的同行价格满足涨跌停与高低价金融自洽、主力资金满足净流入等于流入减流出；修改接口级出参字段树后其余自定义数据场景自动补齐新增字段空默认值并剔除已删字段。
- [x] AC-3 [自动] 请求 `3001` 端口时严格遵循四级处理流水线：仅匹配启用态接口并按静态/参数模板权重唯一命中（重复创建等价归一化路由在保存时被拦截）；开启必填入参校验后，传入数字 `0`、布尔 `false`、空数组 `[]`、空对象 `{}` 均合法放行返回 `200`，而缺失/`null`/空串 `""` 或畸形 JSON 请求体立即返回对齐 `quote4j` 格式的 `400 Bad Request`；大小写不敏感的请求头与参数条件规则按序命中目标场景（含占位符替换、延迟与主动断连动作），超长或存在回溯风险的高危正则在保存时被拦截；切换默认激活场景或启停开关无需重启即时生效。
- [x] AC-4 [自动] 未命中启用态 HTTP Mock 的请求自动流式透传至上游目标（支持开启「忽略上游 HTTPS 证书错误」访问自签证书环境，保留压缩流、移除上游冲突 CORS 头、原样透传 `301/302/307/308` 重定向；关闭代理总开关返 `404`、上游超时或拒绝连接返 `502/504`）；实时抓包日志（上限 `1000` 条，默认过滤静默心跳包）通过 SSE 推送请求摘要、命中分类与解压文本预览，从透传日志一键转录或执行 HTTP 线上录制可直接生成含完整字段树的本地 Mock 接口。
- [x] AC-5 [自动] 在 NDB 单表接口录入全类型人类可读数据（文本主键、整数与手数量纲、定点小数、年月日季日期、秒/分/毫秒时间戳、含跨午夜夜盘的交易时段、文本/整型/定点数组、缩略图）及带复权因子的日 K 表 `md.quote/day` 后，客户端连接 `3002` 查询可零报错完成双向词典压缩帧交互，解码得到的各列数值、涨跌标志位及前后复权可用状态与录入数据完全一致（主表缺首列日期或 `Open/High/Low/Close` 任一列时保存复权被拦截）；单表按请求列裁剪（未定义列补空文本列并标抓包告警）、OpenAPI 空参数跳过、按代码过滤、1-based 正向与 `-1` 尾部 `limit` 截取及保留列定义的 0 行空表均准确无越界。
- [x] AC-6 [自动] 同一 `3002` 客户端连接支持增量请求、结构化查询、转义查询串及批量请求帧：多子表接口可按子表名准确读取 `Trend` 与 `Today` 等关联子表；单帧含本地 Mock 与真服透传混合子查询时按原序聚合为一帧返回并准确回显各级标识（上游单槽超时返回 `-2` 错误表）；同一页面多槽位中单个槽位在「真服透传 ↔ 本地 Mock」间来回切换时无增量断层、不误伤同连接其他真服订阅且不出现真服残留推送覆盖本地数据；四级取消订阅正常释放状态；上游连接意外断开时网关立即主动关闭对应客户端连接触发重连，且单个客户端发来畸形二进制/JSON 帧仅隔离在当前会话内处理而不影响主进程。
- [x] AC-7 [自动] 将 NDB 接口切换为错误回包场景（如 `-48 库不存在!`）时，客户端准确收到负错误码与错误文案而不触发 `-999` 解析异常，同时支持延迟、静默挂起、主动断连及全局「模拟 NDB 登录鉴权失败」开关；当上游 NDB 不可达或关闭代理开关时，`3002` 在握手超时内自动下发离线兜底登录成功响应，H5 与移动端解码器均零脏字符登录成功并正常查询本地 Mock；删除非空分组、被引用包壳、被引用自定义错误模板（支持一键解绑转内联副本）及非默认场景（自动回退默认正常场景）时引用完整性保护全部生效。
- [x] AC-8 [自动] 支持通过公司 Eolink 服务（按项目/分支/Tag 检索）或直接上传标准 OpenAPI 3.0 JSON 执行导入（安全截断深层与循环 `$ref`），同路由二次选择「保留已有 Mock 数据增量导入」时新增字段补默认值且完整保留本地测试行、自定义场景与条件规则；NDB 线上录制可将真实单表/多子表回包反向还原为人类可读表格初稿；查询系统配置时 `AccessToken` 强制掩码返回，导出 `.json` 配置与 `.md` 文档彻底剥离敏感凭证，跨实例按业务唯一键增量/覆盖导入无冲突。
- [x] AC-9 [自动] 在浏览器打开 `:3000` 工作台与 `/docs/share` 只读文档页可走通全流程交互（顶栏地址复制、分组筛选与批量启停、异常激活场景醒目高亮、HTTP 与 NDB 各自三页签编辑与右侧实时 JSON/线缆双向同步、包壳冲突二选一弹窗、开启必填校验切异常场景时的优先 `400` 轻提示、错误模板与包壳管理、Eolink 导入向导、底部可折叠抓包台、系统设置、`Cmd/Ctrl+S` 保存、明暗主题切换，以及只读页隐藏编辑入口并经 `:3000` 内部转发试调）；运行态计算样式符合 `DESIGN.md`（指定字体栈、数值列 `tabular-nums`、具名色板变量、零紫蓝渐变），在 `1280px / 768px / 375px` 三视口下零报错且零横向滚动条，截图归档于 `shots/`。
- [x] AC-10 [自动] 仓库根多阶段 `Dockerfile` 与 `docker-compose.yml` 声明 `3000 / 3001 / 3002` 端口与 `/app/data` 持久化卷，实测执行 `docker build` 构建镜像并拉起容器后，容器内三端口与 `/admin-api/health` 正常响应且挂载卷持久化生效。

## §3 谁验收、按什么标准

- **自动项（AC-1 ~ AC-10）**：
  1. 全仓 `npm run build` 与 `npm test` 全部通过（覆盖 `@mock-server/shared`、`@mock-server/server`、`@mock-server/web`）；
  2. 拉起真实三端口服务，配合本地模拟上游 HTTP（含自签 HTTPS）/ NDB 服务桩、模拟 Eolink `apikit-mcp` 服务桩及厂商 `NDBCLIAPI.js` 客户端核验 `AC-1 ~ AC-8`；
  3. 通过无头浏览器在 `1280px / 768px / 375px` 与亮/暗主题下核验 `AC-9` 并采集 `shots/*.png`、生成 `evidence.md`；
  4. 执行 `docker build` 与临时容器三端口健康探测核验 `AC-10`；
  5. 经主控 `eo-review` + `eo-test` 闭环及 PR 阶段 `GPT-6.2-Sol Extra High` 终审通过后合并入 `main`。

## §4 不通过怎么办

- 任一阻塞项（AC-1 ~ AC-10）或审查检出未决 P0/P1 → 禁止归档与合并：后端问题派回原后端实现子线程（`GPT-6.2-Astra Extra High`）、前端与容器收口问题派回原前端实现子线程（`Claude Opus 5.5 Medium` / `Gemini 4 Carbon Medium`）按 `/eo-fix` 循环内分支修复并补齐同层回归测试，修完回原审查/测试节点增量核销；方案本身需实质变更则走 `/eo-change` 回炉。

## §5 技术备注（implementer 视角）

### 关键外部与协议实现细则（供各 Batch 对齐）

1. **单仓与测试可移植性**：`packages/shared`、`packages/server`、`packages/web` 均采用 `node:test` + `node:assert/strict`（前端可配合轻量 DOM 断言与无头浏览器脚本）。针对厂商 H5 SDK 端到端测试：通过 Node `vm` 同时在沙箱顶层全局与 `window` 对象上暴露 `WebSocket`（并补齐 `location: { protocol: 'http:', href: 'http://127.0.0.1:3000/' }` 与内存 `localStorage` shim）加载 `NDBCLIAPI.js`；归档路径优先读取环境变量 `NDBCLIAPI_H5_ARCHIVE`（开发机默认探测 `../NDBCLIAPI/ndbcliapi-h5-main.tar.bz2`），当在 Docker 容器或跨机环境未挂载该仓外归档时，自动回退至仓内同构 `xGtsJason + DecodeCompressed_1` 参考解码器断言，确保 `npm test` 在任意环境零外部耦合全绿。
2. **NDB 离线 `login.b` 标准词典 `k` 元组规范**：`NDBCLIAPI.js` 的 `xGtsJason` 要求 `k` 为类型元组数组 `Array<[0 | 1 | 2 | 3 | 4, string, string?]>`，严格遵循源码映射：`0` 为精确词条 `[0, str]`（**注意：离线内置词典须在非 `0` 下标包含 `[0, "key"]` 以激活 H5 `u.s.key` 精确词表压缩门控**，同时收录 `[0, "lang"]`, `[0, "gid"]`, `[0, "type"]`, `[0, "queryResult"]`, `[0, "result"]`, `[0, "table"]`, `[0, "field"]`, `[0, "data"]`, `[0, "info"]`, `[0, "flgs"]`, `[0, "adjust"]`, `[0, "factor"]`, `[0, "rank"]`, `[0, "row"]`, `[0, "compressed"]`, `[0, "mode"]`, `[0, "update"]`, `[0, "refresh"]`, `[0, "begin"]`, `[0, "thisBegin"]`, `[0, "rows"]`, `[0, "totalRows"]`, `[0, "msg"]`, `[0, "msg_code"]` 等高频词条）；`1` 为前缀拼接 `[1, prefix]`（线缆码 `16/11`）；`2` 为后缀拼接 `[2, suffix]`（线缆码 `17/12`）；`3` 为前后缀包裹 `[3, prefix, suffix]`（线缆码 `15/10`）；`4` 为保留类型 `u.a`（H5 压缩未消费）。`b` 明文对象固定为 `{"k": [...], "p": []}`，Base64 编码前在 JSON 字符串尾部补 `0 ~ 2` 个 ASCII 空格使其 UTF-8 字节长度模 `3` 为 `0`，产出天然无 `=` 的 Base64。线缆编码、四级 `cancel`、双快照 `(clientSnap, upstreamSnap, owner)`、`"__2__"` 精确逆转义 `raw.replace(/\\\\/g, "\\").replace(/__2__/g, '"')` 与复权双结构公式全部以 `docs/PRD.md` §4.2 为准。
3. **Eolink 远端拉取与离线双通道契约**：
   - 远端模式对接公司 Eolink `apikit-mcp` Streamable HTTP JSON-RPC 端点：`POST <eolinkUrl>/apikit/py-server/apikit-mcp`（默认 `http://172.28.60.113/apikit/py-server/apikit-mcp`），携带请求头 `Content-Type: application/json`、`Accept: application/json, text/event-stream`、`X-Access-Token: <token>`、`X-Space-ID: <spaceId>`、`X-Project-ID: <projectId>`（兼容返回 JSON 或 `event: message\ndata: {...}` SSE 帧及 `Mcp-Session-Id` 会话头），依次调用 `initialize` → `tools/call` `search_apis({ project_id, branch_name, keyword })` 获取接口清单 → `tools/call` `get_api_details({ project_id, api_id })` 获取单接口完整 Swagger/OpenAPI 3.0 JSON；
   - 离线/直传模式：`POST /admin-api/eolink/preview` 与 `/import` 同时支持直接传入 `{ openapiJson, branchName, mergeStrategy }`，自动化测试通过本地模拟 `apikit-mcp` HTTP 桩 + 直传含循环 `$ref` 的 OpenAPI 3.0 样本双重验证。
4. **`SystemConfig` 与管理端冻结 REST/SSE 契约（`:3000/admin-api/*`）**：
   - `SystemConfig` 包含：`httpProxyEnabled`、`httpUpstreamUrl`（默认 `https://fzquote4j.yjbtest.com`）、`ignoreTlsErrors`（忽略上游 HTTPS 证书错误开关，默认 `true`，作用于 `:3001` 透明代理与 HTTP 线上录制）、`httpTimeoutMs`（`15000`）、`ndbProxyEnabled`、`ndbUpstreamUrl`（`ws://180.169.107.57:30110`）、`ndbHandshakeTimeoutMs`（`3000`）、`ndbQueryTimeoutMs`（`5000`）、`simulateNdbLoginFail`（默认 `false`）、`eolinkUrl`、`eolinkAccessToken`（查询接口强制掩码返回）、`eolinkSpaceId`、`eolinkProjects`。
   - 多场景增删改与内联副本解绑统一随接口详情 `PUT /admin-api/{http|ndb}-endpoints/:id` 原子提交（请求体含完整 `scenes: EndpointScene[]`、`activeSceneId`、`conditionRules`；后端在事务内自动校验默认正常场景不可删、被删激活场景回退默认场景并清理失效规则）；批量解绑删除全局错误模板通过 `DELETE /admin-api/error-templates/:id?detachToInline=true` 执行。
   - 全量路由与静态 SPA 托管归属：
     - **Batch 1 `TODO-2` 落地**：`:3000` 同时托管前端静态构建产物（默认解析 `packages/web/dist`，支持 `WEB_DIST_DIR` 环境变量覆盖；产物存在时对非 `/admin-api/*` 的 `GET` 请求含 `/docs/share` 提供 SPA `index.html` fallback，未构建时优雅返回占位提示而不影响 `/admin-api/*`），并挂载 `GET /admin-api/health`、`GET/PUT /admin-api/system-config`、`GET/POST/PUT/DELETE /admin-api/groups`（含 `?strategy=move_default|cascade`）与 `POST /admin-api/groups/:id/batch-toggle`、`GET/POST/PUT/DELETE /admin-api/envelopes`、`GET/POST/PUT/DELETE /admin-api/error-templates`、`GET/POST/PUT/DELETE /admin-api/http-endpoints`、`PATCH /admin-api/http-endpoints/:id/{toggle,active-scene}`、`POST /admin-api/http-endpoints/parse-json`、`POST /admin-api/mock-gen/rows`、`GET /admin-api/capture/logs`、`GET /admin-api/capture/stream`（SSE）、`DELETE /admin-api/capture/logs`、`POST /admin-api/capture/:logId/to-mock`（HTTP 部分；Batch 2 扩展 NDB 转录）、`POST /admin-api/config/{export,import-preview,import}`、`GET /admin-api/docs/{markdown,share-data}`。
     - **Batch 2 `TODO-4` 扩展挂载**：`GET/POST/PUT/DELETE /admin-api/ndb-endpoints`、`PATCH /admin-api/ndb-endpoints/:id/{toggle,active-scene}`、`POST /admin-api/ndb-endpoints/preview-wire`、`POST /admin-api/eolink/{preview,import}`、`POST /admin-api/record/{http,ndb}`、`POST /admin-api/debug/{http,ndb}` 及 `capture/:logId/to-mock` 的 NDB 分支。

### Batch 1（MVP：可独立启动的共享核心、SQLite 存储、抓包流与 HTTP 叠加代理网关 — 后端 `GPT-6.2-Astra Extra High`）

- [x] TODO-1 初始化 `npm workspaces` 单仓配置与 `@mock-server/shared` 共享核心库：定义全部实体（含 `SystemConfig.ignoreTlsErrors`）与 `/admin-api/*` 请求响应 DTO、HTTP URI 规范化与路由静态段权重裁决器、安全正则校验器（长度 `<=256` 且拒绝灾难性回溯嵌套量词）、4 种包壳正反向转换器、JSON 粘贴包壳冲突检测器、多场景字段树对齐器及金融逻辑自洽行情仿真造数器（文件：`package.json`, `tsconfig.base.json`, `.env.example`, `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/**`, `packages/shared/test/**`；对应 AC-2, AC-3；完成判据：`packages/shared` 构建与单测全绿，覆盖包壳四模式映射、行情价格/资金流自洽、路由裁决及高危正则拦截）
- [x] TODO-2 实现可独立启动验证的 HTTP 闭环服务端基座：完成 `node:sqlite`（WAL 模式）仓储与内置只读种子模板、引用完整性保护、原子内存路由快照、`1000` 条内存环形抓包缓冲与 SSE 推送流、`:3001` HTTP Mock 与透明代理网关（动态反射 CORS、`508` 防自环、`ignoreTlsErrors` 自签证书透传支持、四级判定流水线、非空边界 `400`、流式透传移除冲突 CORS 头、原样透传重定向与 `256KB` 旁路解压日志）、`:3000` 下前端静态产物托管（`packages/web/dist` / `WEB_DIST_DIR` + `/docs/share` 等非 `/admin-api/*` 路径 SPA `index.html` fallback）与 Batch 1 归属的全部 `/admin-api/*` 路由（含 `parse-json`、`mock-gen/rows`、`docs/share-data`、脱敏导入导出、Markdown 导出）及单进程启动入口 `index.ts`（文件：`packages/server/package.json`, `packages/server/tsconfig.json`, `packages/server/src/db/**`, `packages/server/src/snapshot/**`, `packages/server/src/capture/**`, `packages/server/src/http-gateway/**`, `packages/server/src/services/config-sync.ts`, `packages/server/src/services/markdown-doc.ts`, `packages/server/src/admin/**`, `packages/server/src/index.ts`, `packages/server/test/storage-and-admin.test.ts`, `packages/server/test/http-gateway.test.ts`；对应 AC-1, AC-2, AC-3, AC-4, AC-7, AC-8；完成判据：可单命令拉起 `:3000` + `:3001` 跑通静态 SPA fallback、HTTP Mock、四级流水线、自签 HTTPS/HTTP 流式代理、SSE 抓包转录、引用完整性与脱敏导入导出集成测试全绿）

### Batch 2（NDB `ncloud` 四端协议网关、Eolink `apikit-mcp` 导入与录制试调 — 后端 `GPT-6.2-Astra Extra High`）

- [x] TODO-3 实现 NDB `ncloud` 双向帧与二维表正反向编解码引擎：内置符合 `Array<[0|1|2|3|4, string, string?]>` 元组规范的标准词典 `k`，实现 `xGtsJason` 压缩/解压与含双引号自动降级 UTF-8 明文帧、离线 `login.b` 尾部补空格 3 字节对齐的无 `=` Base64、`rank:"row", compressed:1` 全类型正向编码器（`t/i0/i1..i4/x<d>(!)/dd/de/dm(补01)/dq(补01)/dy(禁!)/ts/tm/tms/ti(Unix秒跨午夜连续差分)/ta/vi*/vx<d>/g<d>.<arraySize>`、`flgs` 掩码、0 行保 `field`、多子表内层 `table` 包装、K 线复权主表前置列校验与 `adjust` 原始浮点差分 + `factor` 逐行独立 `x6` 缩放、无 `field/data` 合规负 `msg_code` 错误包）及线上录制反向解码器（文件：`packages/server/src/ndb-codec/**`, `packages/server/test/ndb-codec.test.ts`；对应 AC-5, AC-6, AC-7, AC-8；完成判据：全类型正反向编解码单测及通过可移植 `window` shim / 回退参考解码器驱动的 `NDBCLIAPI.js` 解码核验测试全绿）
- [x] TODO-4 实现 `:3002` NDB WebSocket Mock 与双快照透明代理网关（在线词典同步与 `3000ms` 超时切离线兜底、全局模拟登录失败开关、畸形二进制/JSON 帧单会话容错隔离、三形态与批量帧归一为 `NormalizedNdbQuery`、同槽切函数整对象替换 `param`、细分特征优先级匹配、单表裁剪/1-based `limit`、双快照防断层与单槽切回 Mock 的槽位级精准 `cancel` 及残留推送丢弃、四级 `cancel`、单帧多子查询混跑聚合、上游断连联动关客户端 WS），实现 Eolink `apikit-mcp` + 直传 OpenAPI 3.0 增量合并导入器（`$ref` 10 层防循环、保留本地数据与规则）、HTTP/NDB 线上录制（遵循 `ignoreTlsErrors`）与 `:3000` 内部试调转发，并在 `admin/**` 与 `index.ts` 完成 Batch 2 全部路由（含 `preview-wire`）及 NDB 抓包转录接线（文件：`packages/server/src/ndb-gateway/**`, `packages/server/src/services/eolink-importer.ts`, `packages/server/src/services/recorder.ts`, `packages/server/src/services/debug-proxy.ts`, `packages/server/src/capture/**`, `packages/server/src/admin/**`, `packages/server/src/index.ts`, `packages/server/test/ndb-gateway.test.ts`, `packages/server/test/eolink-capture-e2e.test.ts`；对应 AC-1, AC-4, AC-5, AC-6, AC-7, AC-8；完成判据：`packages/server` 三端口全量单测与端到端集成测试全绿）

### Batch 3（`Daylight IDE` 前端工作台、只读分享页与 Docker 生产验证 — 前端 `Claude Opus 5.5 Medium`）

- [x] TODO-5 按根目录 `DESIGN.md` 搭建 `packages/web` 工程与双主题 Token 体系（`Paper Slate` 亮色默认 + 暗色双模 CSS 变量、`Royal Indigo` 纯色实心按钮、双编码柔和胶囊、`Bricolage Grotesque` / `Instrument Sans` / `IBM Plex Mono` + 全局数值 `tabular-nums`、`12/8/6px` 圆角），实现顶部双网关态势导航岛、左侧分组检索与批量启停路由树（异常激活场景橙红醒目提示），以及 HTTP 接口三页签编辑器（入参必填定义；包壳切换、敲 Key 秒建 `List<Object>/Array/Object`、类 Excel 网格含剪贴板批量粘贴、行情一键造数、右侧实时 JSON 双向同步与包壳冲突二选一弹窗；多场景切换［含开启必填校验切异常场景时优先返 `400` 的轻量提示］、条件规则排序、`Cmd/Ctrl+S` 保存与在线试调）（文件：`packages/web/package.json`, `packages/web/tsconfig.json`, `packages/web/vite.config.ts`, `packages/web/index.html`, `packages/web/src/styles/**`, `packages/web/src/api/**`, `packages/web/src/state/**`, `packages/web/src/components/shell/**`, `packages/web/src/components/sidebar/**`, `packages/web/src/components/http-editor/**`, `packages/web/src/components/common/**`, `packages/web/src/App.tsx`, `packages/web/src/main.tsx`；对应 AC-1, AC-2, AC-3, AC-9；完成判据：`packages/web` 类型检查与构建通过，壳层与 HTTP 三页签全交互闭环可用）
- [x] TODO-6 实现 NDB 接口三页签编辑器（匹配规则与裁剪设置；单表/多子表 Tab、规范类型下拉、人类可读二维表、`adjust/factor` 复权配置与缺首列日期或 `OHLC` 四列前置拦截提示、对接 `preview-wire` 的右侧实时线缆透镜；NDB 多场景与条件规则），以及底部可折叠 SSE 实时抓包与一键转录 Dock、全局错误模板与包壳管理页（含负 `msg_code` 无 `field/data` 强校验与引用降级转内联副本弹窗）、Eolink 多项目/多分支与直传 JSON 增量导入向导、系统设置（含 `ignoreTlsErrors`、模拟 NDB 登录失败开关、掩码凭证）与脱敏 JSON 导入导出弹窗、`/docs/share` 免编辑只读接口文档页（文件：`packages/web/src/components/ndb-editor/**`, `packages/web/src/components/capture/**`, `packages/web/src/components/templates/**`, `packages/web/src/components/eolink/**`, `packages/web/src/components/settings/**`, `packages/web/src/components/docs/**`, `packages/web/src/App.tsx`；对应 AC-4, AC-5, AC-6, AC-7, AC-8, AC-9；完成判据：NDB 编辑器及全部二级功能视图编译与联调闭环通过）
- [x] TODO-7 补齐前端单元/组件测试，编写并收口多阶段生产构建 `Dockerfile` 与 `docker-compose.yml`（暴露 `3000/3001/3002` 并挂载 `/app/data`），实测执行 `docker build` 与容器三端口 `/admin-api/health` 启动校验；同时在运行态无头浏览器完成 `:3000` 与 `/docs/share` 在 `1280px / 768px / 375px` 亮/暗双模下的全交互、计算样式 Token 审计与零横向滚动验证，归档 `shots/*.png` 并产出 `evidence.md`（文件：`Dockerfile`, `docker-compose.yml`, `packages/web/test/**`, `eo-doc/changes/01-mock-server-v1/shots/**`, `eo-doc/changes/01-mock-server-v1/evidence.md`；对应 AC-9, AC-10；完成判据：全仓 `npm run build`、`npm test`、`docker build` 与容器健康检查全绿，三视口零横向溢出且 `evidence.md` 与 `shots/` 完整就绪）

## §6 风险与开放问题

- 风险信号扫描（`granularity.md` §5）：
  - **外部契约命中**（厂商四端 `NDBCLIAPI` `ncloud` 二进制词典帧与偏移差分协议、线上 `quote4j` HTTP 契约、Eolink `apikit-mcp` / OpenAPI 3.0 契约）→ 已挂载 `/eo-change-review`（`Gemini 4 Neon High` ≤3 轮）、`/eo-review`（主控 ≤3 轮）与 `/eo-test`（主控独立测试审计与补缺）。
  - **AC 数量与跨模块面命中**（共 10 条原子 AC，横跨 `packages/shared`、`packages/server`、`packages/web` 三包）→ 已挂载 `/eo-change-review` + `/eo-review` + `/eo-test`，并在 PR 合并前增设 `GPT-6.2-Sol Extra High` 代码终审闸门（≤2 轮）。
  - **安全与权限边界命中**（`EOLINK_ACCESS_TOKEN` 凭证掩码与导出脱敏、自环代理 `508` 防护、`ignoreTlsErrors` 作用域隔离、用户自定义正则 ReDoS 防护）→ 已纳入 AC-1 / AC-3 / AC-4 / AC-8 硬性自动校验。
- 开放问题：无。
