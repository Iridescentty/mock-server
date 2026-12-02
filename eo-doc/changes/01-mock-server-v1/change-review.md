---
title: 多协议接口设计与叠加代理联调平台一期完整实现 Change 审查报告
change_id: mock-server-v1
created: 2026-12-02
summary: 不通过（P0 2 条 / P1 5 条 / P2 3 条）：协议与视觉基线扎实且经 SDK 源码实证，但存在冻结 API/跨批路由挂载断裂与 AC-8 Docker 生产构建校验无 TODO 承接 2 项客观阻塞缺口，需回 /eo-change 小幅修订后复审。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 Change 审查报告

> 关联：[change.md](change.md) ｜ 审查日期：2026-12-02（第 1 轮） ｜ change status：confirmed ｜ 基线：`3d2a64f`
> 结论：⚠️ 小幅修订后进入（存在 2 条阻塞 implement 的 P0）

## Finding 清单

| ID | 级别 | 摘要 | 位置 | 状态 | 处置（修订方填） |
|----|------|------|------|------|------------------|
| P0-1 | P0 | §5 冻结管理 API 与跨批文件归属断裂（`preview-wire` 等 4 端点无 TODO 承接，`TODO-6` 缺 `admin/**` 与网关抓包接线） | §5 L107-L122 | fixed | §5 增设「全量路由归属」逐端点绑定至 Batch 1 `TODO-2` 与 Batch 2 `TODO-4`，`capture/**` 前移至 `TODO-2`，`TODO-4` 显式补齐 `admin/**`、`index.ts`、`preview-wire` 与 NDB 抓包接线 |
| P0-2 | P0 | AC-8「Docker 生产构建启动校验」无任何 TODO 认领执行与验证，且 `Dockerfile` 在前后端包未建前的 `TODO-1` 落盘 | §2 AC-8 L74 / §5 TODO-1 L114, TODO-8 L127 | fixed | 独立拆出 `AC-10` 并将 `Dockerfile`、`docker-compose.yml` 编写及 `docker build` + 容器三端口 `/admin-api/health` 启动实测收口至全栈就绪后的 Batch 3 `TODO-7` |
| P1-1 | P1 | 外部契约证据不足：Eolink (`http://172.28.60.113`) 实际拉取 API 路径、鉴权头与离线验证契约在 PRD 与 change.md 均未钉死 | §2 AC-8 L71 / §5 TODO-6 L122 | fixed | 实证补入 `POST <eolinkUrl>/apikit/py-server/apikit-mcp` JSON-RPC 契约（`X-Access-Token/X-Space-ID/X-Project-ID` 头及 `search_apis`/`get_api_details`）与直传 `openapiJson` 离线通道 + 本地桩测试 |
| P1-2 | P1 | 离线 `login.b` 词典 `k` 元组结构 `[0..4, token]` 未在 §5 写明；`NDBCLIAPI.js` 在 Node 运行需 `window.WebSocket` shim 且硬耦合仓外绝对路径 | §2 AC-7 L67 / §3 L85 / §5 TODO-4~5 L120-L121 | fixed | §5 显式钉死 `Array<[0\|1\|2\|3\|4, string, string?]>` 元组格式与核心协议词条，并规定通过 `vm` 注入 `window/localStorage` shim、`NDBCLIAPI_H5_ARCHIVE` 定位及容器无归档时回退仓内同构参考解码器 |
| P1-3 | P1 | Batch 1（MVP）不可独立闭环验证：`index.ts` 与 `capture/**` 推迟至 Batch 2 `TODO-6`，导致 Batch 1 声称的 6 条 AC 中 4 条无法在批末验通 | §5 Batch 1 L112-L116, TODO-6 L122 | fixed | 将 `capture/**`、`admin/**` 与 `index.ts` 前移至 Batch 1 `TODO-2`，使 Batch 1 末即可单命令拉起 `:3000+:3001` 独立闭环验收 HTTP 叠加代理与抓包流 |
| P1-4 | P1 | 粒度超软标（8 TODOs > 7）且单条 AC 过度复合、§2 混入实现期线缆/正则细节，不利于跨模型分工与脏勾重置 | §2 AC-1~AC-9 L31-L79 / §5 TODO-1~8 L112-L127 | fixed | 收敛为理想软标内 **7 条 TODO**（后端 `TODO-1~4`，前端拆分为壳层+HTTP `TODO-5` / NDB+二级页 `TODO-6` / 测试+Docker+证据收口 `TODO-7`）；§2 剥离内部正则/变量名下沉至 §5，并将容器交付拆出 `AC-10` |
| P1-5 | P1 | 遗漏 `PRD.md` §5 冻结的系统配置项「忽略上游 HTTPS 证书错误开关」 | §5 L98, TODO-2/3/8 | fixed | 在 AC-4、§5 `SystemConfig.ignoreTlsErrors`、`TODO-1`、`TODO-2`、`TODO-4`（线上录制）与 `TODO-6`（系统设置）全链路补齐 |
| P2-1 | P2 | `TODO-7` 负责 `3000` 端口 SPA 交付，对应 AC 栏漏标 `AC-1` | §5 TODO-7 L126 | fixed | 拆分后的前端壳层 `TODO-5` 对应 AC 已显式标注 `AC-1` |
| P2-2 | P2 | 补齐 PRD §4.3.2 异常场景+必填校验轻提示及 §7.1 `3002` 畸形二进制帧隔离单测口径 | §2 AC-5/AC-9 / §5 TODO-5/7 | fixed | 在 AC-9 / `TODO-5` 补入异常场景优先返 `400` 轻提示，在 AC-6 / `TODO-4` 补入 `:3002` 畸形帧单会话容错隔离 |
| P2-3 | P2 | 明确多场景删改与「错误模板解绑转 `INLINE_ERROR`」的 REST 承载端点，减少前后端跨模型猜测 | §5 L107-L110 | fixed | §5 明确多场景随 `PUT /admin-api/{http\|ndb}-endpoints/:id` 原子提交，模板解绑通过 `DELETE /admin-api/error-templates/:id?detachToInline=true` 执行 |

## P0 - 必须修订（阻塞 implement）

### [P0-1] §5 冻结管理 API 与跨批文件归属断裂（`preview-wire` 等端点无 TODO 承接，`TODO-6` 遗漏路由挂载与网关接线）
- **类型**：TODO↔AC 映射断裂 / 跨批依赖断链（维度 2 & 维度 3）
- **位置**：`change.md` §5 管理端冻结 REST/SSE 接口（L107-L110）、Batch 1 `TODO-2`（L115）、`TODO-3`（L116）、Batch 2 `TODO-4`（L120）、`TODO-5`（L121）、`TODO-6`（L122）
- **描述**：
  1. §5 L109 冻结了 `POST /admin-api/ndb-endpoints/preview-wire`（直接支撑 AC-9 / `TODO-7` 右侧 NDB 实时线缆透镜），该接口强依赖 Batch 2 `TODO-4` 的 `ndb-codec/**`，故 Batch 1 `TODO-2` 无法实现；但 Batch 2 的 `TODO-4 / TODO-5 / TODO-6` 均未提及该接口，也未将 `packages/server/src/admin/**` 列入文件范围，导致该冻结端点在全表完全悬空。
  2. §5 L109-L110 冻结的 `POST /admin-api/http-endpoints/:id/parse-json`（支撑 AC-9 JSON 反向解析与包壳冲突二选一弹窗）、`POST /admin-api/mock-gen/rows`（支撑 AC-2/AC-9 一键行情造数）与 `GET /admin-api/docs/share-data`（支撑 AC-8/AC-9 只读文档页）同样未在任何 TODO 描述中显式认领。
  3. `TODO-6`（Batch 2，L122）实现了 `eolink-importer.ts`、`recorder.ts`、`capture/**`、`debug-proxy.ts`，但其文件栏遗漏 `packages/server/src/admin/**`（仅存于 `TODO-2`），且抓包总线 `capture/**` 晚于 `http-gateway/**`（`TODO-3`）与 `ndb-gateway/**`（`TODO-5`）实现，却未在 `TODO-6` 文件栏列出网关接入文件或在 `TODO-2` 前置抓包回调抽象。
- **影响**：本项目明确由不同模型分批实施（后端 Batch 1+2 为 `GPT-6.2-Astra`，前端 Batch 3 为 `Claude Opus 5.5`）。一旦冻结 API 在 Batch 2 落空或路由未挂载至 `:3000/admin-api/*`，Batch 3 前端将直接卡死返工。
- **建议**：
  1. 在 `TODO-2` 描述中显式认领 `POST /admin-api/http-endpoints/:id/parse-json`、`POST /admin-api/mock-gen/rows`、`GET /admin-api/docs/share-data` 及抓包事件回调接口定义（或直接将轻量 `packages/server/src/capture/**` 环形缓冲前置至 `TODO-2`）；
  2. 在 `TODO-6` 描述中显式认领 `POST /admin-api/ndb-endpoints/preview-wire` 与 Batch 2 全部新增 `/admin-api/{eolink,record,capture,debug}/*` 路由注册，并在 `TODO-6` 文件栏补入 `packages/server/src/admin/**`（若 `capture/**` 留在 `TODO-6`，同步在 `TODO-3`/`TODO-5` 声明依赖注入 `captureSink` 钩子并在 `index.ts` 装配）。

### [P0-2] AC-8「Docker 生产构建启动校验」悬空无执行与验证落点，且 `Dockerfile` 编写时机倒置
- **类型**：AC 部分条款悬空 / 不可闭环验证（维度 2 & 维度 3）
- **位置**：`change.md` §2 AC-8（L74）、§5 `TODO-1`（L114）、`TODO-6`（L122）、`TODO-8`（L127）
- **描述**：
  1. AC-8 末尾明确要求「`Dockerfile` 与 `docker-compose.yml` 声明三端口与 `/app/data` 卷并通过生产构建启动校验」（宿主机已实测 Docker Daemon 运行中，具备执行条件）。
  2. 但 `Dockerfile` 与 `docker-compose.yml` 被放在 Batch 1 `TODO-1` 创建——此时 `packages/server` 与 `packages/web` 均尚未创建，无法编写/校验真实多阶段构建产物路径，且 `TODO-1` 完成判据仅覆盖 `packages/shared` 单测；Batch 2 `TODO-6` 阶段前端仍未建立；而全流程收口的 Batch 3 `TODO-8` 虽标注了 `对应 AC-8`，其描述、文件栏（不含 `Dockerfile`/`docker-compose.yml`）与完成判据均完全未包含 Docker 生产构建与三端口容器启动校验。
- **影响**：实施阶段极易出现 `TODO-1` 凭空手写的 `Dockerfile` 与 Batch 3 前端 `vite build` 产物路径脱节，且直到归档门验收 AC-8 时才暴露构建失败，造成高成本返工。
- **建议**：将 `Dockerfile` 与 `docker-compose.yml` 的最终联调与验证归口到 Batch 3 末尾（在 `TODO-8` 的描述、文件栏补入 `Dockerfile, docker-compose.yml`，并在完成判据中显式增加「执行 `docker build` 与容器三端口 `/admin-api/health` 启动校验通过」；`TODO-1` 仅保留 `.env.example` 或标注占位骨架由 `TODO-8` 实测收口）。

## P1 - 建议修订（不阻塞）

### [P1-1] 外部契约证据不足：Eolink (`http://172.28.60.113`) 导出 API 契约与离线验收口径缺失
- **类型**：前提证据不足（维度 7）
- **位置**：`change.md` §2 AC-8（L71）、§5 L110 & `TODO-6`（L122）；关联 [docs/PRD.md:385-388](/Users/chenxinghui/ndb/mock-server/docs/PRD.md#L385-L388)、[docs/PRD.md:506](/Users/chenxinghui/ndb/mock-server/docs/PRD.md#L506)
- **描述**：全仓 `PRD.md`、`change.md` 及父工作区 `docs/` 均未记录公司内网 Eolink (`http://172.28.60.113`) 拉取项目/分支 OpenAPI 3.0 Schema 的实际 HTTP Endpoint 路径、Method、鉴权方式（Header 名称或 Query 参数）与返回体包壳结构。同时 `PRD.md:506` 指出该地址仅内网可达，但 `change.md` 未明确 AC-8 在无内网或无有效 Token 环境下以何种方式自动验收。
- **影响**：`TODO-6` 后端实现者只能臆测 Eolink 私有接口路径，导致单测自圆其说而接入真实公司 Eolink 失败。
- **建议**：
  1. 在 `change.md` §5 补充确认后的 Eolink 导出 HTTP 契约（或明确支持在系统设置配置导出 URL 模板与鉴权头名称）；
  2. 为 `POST /admin-api/eolink/preview` 与 `/import` 增加「直传/粘贴标准 OpenAPI 3.0 JSON」离线入口，并在 §3 / `TODO-6` 明确 AC-8 自动化测试使用本地模拟 Eolink HTTP 桩验证按项目/分支/Tag 筛选、`$ref` 10 层防循环与增量合并保留本地数据。

### [P1-2] NDB 离线词典 `k` 元组格式未钉死，且 `NDBCLIAPI.js` 测试运行前提存在环境耦合
- **类型**：前提补证与环境约束缺失（维度 7）
- **位置**：`change.md` §2 AC-7（L67）、§3（L85）、§5 `TODO-4`（L120）、`TODO-5`（L121）；关联 [docs/PRD.md:225](/Users/chenxinghui/ndb/mock-server/docs/PRD.md#L225)
- **描述**：
  1. 读码核验 `ndbcliapi-h5-main/NDBCLIAPI.js`（`xGtsJason`，char offset `25330` & `31719`）证实：词典 `k` **必须是类型元组数组** `Array<[0|1|2|3|4, string, string?]>`（如 `[0, "queryResult"]`，`switch(u[e][0])` 建索引，解压读取 `u[d][1]`），而非扁平 `string[]`；当前仓内与本地工作区均无采集好的真实 `ndbserver` 词典样本，且 `change.md` §5 未注明该元组结构，实现方极易写错为字符串数组导致压缩帧解码乱码。
  2. 读码核验 `NDBCLIAPI.js`（char offset `153789`）证实：`xSocket` 创建连接前硬判 `"undefined"!=typeof window && window.WebSocket || "cpp"==p`，且仅导出 `NDBClientConnect`/`NDBClientTable`（不导出内部 `xGtsJason` / `DecodeCompressed_1`）；在 Node.js 中直接加载无法建连，必须注入 `window = { WebSocket }` shim 并经真实/本地 WS 通道驱动。
  3. §3 L85 直接硬引用仓外 macOS 绝对路径 `/Users/chenxinghui/ndb/NDBCLIAPI/ndbcliapi-h5-main.tar.bz2`，若 `npm test` 硬编码该路径，在 Docker 容器或其他机器执行 `npm test` 将失败。
- **建议**：在 §5 技术备注中明确：① 离线内置词典 `k` 遵循 `[0, "<token>"]` 元组格式（列出基础协议高频词条即可满足自洽离线压缩，或附采集命令）；② `NDBCLIAPI.js` 集成测试通过 `vm` 注入 `window = { WebSocket }` shim，并通过环境变量（如 `NDBCLIAPI_H5_ARCHIVE`）定位归档、缺省时在容器/CI 优雅跳过或改用内建等价校验，保证全仓 `npm test` 可移植。

### [P1-3] Batch 1（MVP）缺乏独立启动入口与抓包基础，无法按「STOP and VALIDATE」批末独立验收
- **类型**：Batch 拆解质量（维度 3，对照 `granularity.md` §4）
- **位置**：`change.md` §5 Batch 1（L112-L116）、`TODO-6`（L122）
- **描述**：Batch 1 标称覆盖 `AC-1, AC-2, AC-3, AC-4, AC-7, AC-8` 共 6 条 AC，但单进程启动入口 `packages/server/src/index.ts` 与抓包环形缓冲 `packages/server/src/capture/**` 均放在 Batch 2 `TODO-6`，前端 SPA 放在 Batch 3 `TODO-7`。Batch 1 结束时，单条启动命令尚未存在，AC-1/AC-4/AC-7/AC-8 全部处于半成品状态，仅能通过单元测试局部验证 AC-2/AC-3。
- **建议**：将最小可运行启动入口 `packages/server/src/index.ts`（先挂载 `:3000` 管理 API + `:3001` HTTP 网关，Batch 2 再接入 `:3002`）与轻量 `packages/server/src/capture/**` 内存环形缓冲前移至 Batch 1（`TODO-2`/`TODO-3`），并在每批标题旁注明该批实际可独立勾选或半验收的 AC 子集，使 Batch 1 真正成为可独立启动和验证 HTTP 叠加代理的 MVP。

### [P1-4] 粒度超软标（8 TODOs > 7），且 AC 过度复合、§2 混入实现期线缆/正则细节
- **类型**：粒度合规 + AC 质量 + 意图口吻（维度 1、维度 4、维度 5）
- **位置**：`change.md` §2 AC-1~AC-9（L31-L79）、§5 `TODO-1`~`TODO-8`（L112-L127）；对照 `granularity.md` §1、`ac-spec.md`、`eo-project/roadmap.md`
- **描述**：
  1. `change.md` 共 135 行（合规 ≤ 700），但 TODO 数为 **8 条**，超出 `granularity.md` §1 理想软标（`3-7` 条，未超硬上限 `10` 条）；且原 [roadmap.md](/Users/chenxinghui/ndb/mock-server/.eo-project/roadmap.md#L19-L25) 规划的 3 个 Phase 被压缩进单一 change，尤其 `TODO-7` 与 `TODO-8` 将完整 React IDE 工作台（10+ 子系统）塞入 2 条超重 TODO。
  2. §2 中 `AC-5 / AC-6 / AC-8 / AC-9` 单条复选框均捆绑 4~5 个彼此独立的子能力（例如 AC-8 同时验收 Eolink、NDB 录制、Token 脱敏迁移、`/docs/share` 试调与 Docker 容器），一旦局部返工将导致整条 AC 勾变脏重跑。
  3. `AC-5`（L54-L56）、`AC-6`（L60, L63）、`AC-9`（L79）在用户验收层直接书写内部状态机元组名 `(clientSnap, upstreamSnap, owner)`、精确 JS 正则字面量 `raw.replace(/\\\\/g, "\\").replace(/__2__/g, '"')`、线缆数组公式与 DOM 属性名，偏离 `ac-spec.md` 用户视角口吻。
- **建议**：若主控坚持一期单 change 一次性交付（不拆 3 个序列 change），建议在裁决时至少：① 将最重的 `TODO-7` 拆分为「工作台壳层+HTTP 编辑器」与「NDB 编辑器+多场景规则」（总计 9 条，仍在硬上限 10 以内，若合并清理则控制在 7~9 条）；② 将 AC-5/AC-6/AC-8/AC-9 的协议公式、内部元组名与正则细节下沉至 §5 技术备注，§2 保留用户可观察行为与边界断言（或拆细 AC 子项以便逐项勾选）。

### [P1-5] 遗漏 `docs/PRD.md` §5 冻结的「忽略上游 HTTPS 证书错误开关」
- **类型**：上游 PRD 覆盖遗漏（维度 5）
- **位置**：`change.md` §5（L98, `TODO-2`/`TODO-3`/`TODO-8`）；对照 [docs/PRD.md:441](/Users/chenxinghui/ndb/mock-server/docs/PRD.md#L441)
- **描述**：`PRD.md` §5 `SystemConfig` 明确要求支持「忽略上游 HTTPS 证书错误开关」（用于公司测试环境 `https://fzquote4j.yjbtest.com` 可能使用自签/内网 CA 证书的透传与录制场景），但 `change.md` §2、§5 与 `TODO-2/3/6/8` 均未提及该开关在配置存储、HTTP 透明代理/录制客户端及系统设置页的实现。
- **建议**：在 `TODO-2`（`system_config` 字段）、`TODO-3`（`:3001` 上游 HTTPS 代理配置）、`TODO-6`（HTTP 线上录制）与 `TODO-8`（系统设置表单）中补齐该开关说明。

## P2 - 可选优化

- **[P2-1] `TODO-7` 对应 AC 栏补标 `AC-1`**（`change.md` L126）：AC-1 首条验收项为「访问 `3000` 端口返回工作台 SPA 页面」，由 `TODO-7` 产出前端构建产物，建议在 `TODO-7` 的对应 AC 列表补上 `AC-1`。
- **[P2-2] 补齐 PRD 两处边界细节显式落点**：① `docs/PRD.md:346` 要求开启必填校验的 HTTP 接口切换为异常默认场景时，前端显示轻量提示说明无参请求仍优先返 `400`（可附注于 `TODO-7`）；② `docs/PRD.md:469` 要求 `:3002` 网关收到畸形二进制/JSON 帧或客户端突然断连时隔离在单会话内不崩主进程（建议在 `TODO-5` 单测显式覆盖）。
- **[P2-3] 明确多场景删改与解绑接口形态**：`change.md` §5 L107-L110 未单列场景 CRUD/解绑转 `INLINE_ERROR` 路由，建议一句话注明「场景增删改与模板解绑通过 `PUT /admin-api/{http|ndb}-endpoints/:id` 全量原子提交（或单列 `/scenes` 子路由）」，减少后端（Batch 1/2）与前端（Batch 3）跨模型协作时的接口对齐成本。

## 前提真实性抽查（维度 7）

| 断言 | 基线 | 证据（file:line / 运行态取证） | 判定 |
|------|------|--------------------------------|------|
| 宿主机为 Node `v25.9.0`、无 `pnpm`（需 `npm`）、原生内置 `node:sqlite` (`DatabaseSync`)，且本机具备 Chrome 与 Docker 运行环境 | `3d2a64f` (HEAD) | 实测 `node -v`=`v25.9.0`、`npm -v`=`11.12.1`、`which pnpm` 未安装、`require('node:sqlite')` 导出 `DatabaseSync`、`docker info` 正常、`/Applications/Google Chrome.app` 存在 | ✅ 成立 |
| NDB `ncloud` 核心线缆契约（10 字节 `[0x98,0xBE]` 头、`rank:"row", compressed:1` 各类型编码、`flgs`、`adjust` 浮点差分 + `factor` `x6` 逐行编码、无 `field/data` 负 `msg_code` 错误包、无 `=` Base64 `b` 填充、`__2__` 逆转义、iOS 缩略图 `arraySize` 校验） | `3d2a64f` (HEAD) | `ndbcliapi-h5-main/NDBCLIAPI.js` char offset `20570/21761` (`xEnDecoder` 64 字符无 `=`)、`130259` (`DecodeCompressed_1` row 分支)、`132947` (`DecodeCompressed_1_adjust`)、`156861` (`[152,190]` 10 字节头)、`162543` (`makeMessageString`)、`176270` (`GChartEngineData`)、`210767` (`onReceive`)、`212298` (`canAdjustByFactor`)；`ndbcliapi-ios-main/src/NDBBaseTable.mm:611,915` | ✅ 成立 |
| 离线 `login.b` 内置标准词典 `k` 可直接落盘供 `xGtsJason` 压缩/解压 | `3d2a64f` (HEAD) | `NDBCLIAPI.js` offset `25330,31719` 要求 `k` 元素为 `[0\|1\|2\|3\|4, str1, str2?]` 元组；仓内与 `/Users/chenxinghui/ndb/` 无已采集 `k` 文件且 `change.md` §5 未写明元组结构（见 P1-2） | ⚠️ 证据不足 |
| Node.js 自动化测试可直接运行 `/Users/chenxinghui/ndb/NDBCLIAPI/ndbcliapi-h5-main.tar.bz2` 内 `NDBCLIAPI.js` | `3d2a64f` (HEAD) | `NDBCLIAPI.js` offset `153789` 硬判 `"undefined"!=typeof window && window.WebSocket`，纯 Node 需注入 `window` shim；归档路径位于仓外绝对路径，Docker/跨机测试不可移植（见 P1-2） | ⚠️ 证据不足 |
| Eolink (`http://172.28.60.113`) 按项目/分支拉取 OpenAPI/Swagger 3.0 外部契约 | `3d2a64f` (HEAD) | 全仓检索 [docs/PRD.md:385-388](/Users/chenxinghui/ndb/mock-server/docs/PRD.md#L385-L388)、`change.md` 及 `/Users/chenxinghui/ndb/docs/` 均无真实导出 API 路径、鉴权头与响应结构定义（见 P1-1） | ⚠️ 证据不足 |

## 已试攻击面清单（对抗审查记录）

1. **SDK 二进制与解码源码逐项反证**：抽查 H5 `NDBCLIAPI.js` 与 iOS `NDBBaseTable.mm` 验证 `xEnDecoder` 无 `=` 填充、`xGtsJason` 10 字节上行头与字典结构、`DecodeCompressed_1` row 路径下 `dd/dm/dq/dy/ts/tm/tms/ti/vx/g<d>.<size>/flgs`、`adjust`/`factor` 复权、0 行表与负 `msg_code` 错误包 → 证实主体协议契约无误，但暴露词典 `k` 元组格式未声明与 `window.WebSocket` 运行时门槛（P1-2）。
2. **冻结契约 ↔ TODO 文件归属交叉核对**：将 §5 L107-L110 全部 30+ 冻结 `/admin-api/*` 接口与 TODO-1~8 的描述及文件栏逐一连线 → 暴露 `preview-wire` / `parse-json` / `mock-gen/rows` / `docs/share-data` 无人显式认领、`TODO-6` 缺失 `admin/**` 路由注册及抓包总线与双网关依赖倒置（P0-1、P1-3）。
3. **跨批 MVP 独立验证与交付门推演**：模拟 Batch 1 / Batch 2 / Batch 3 各自结束时的「STOP and VALIDATE」场景 → 暴露 Batch 1 缺 `index.ts` 与 `capture/**` 无法启动闭环（P1-3），以及 AC-8 Docker 生产构建启动校验在 Batch 1~3 无任何 TODO 承接（P0-2）。
4. **上游 PRD v1.3 / `DESIGN.md` 全量覆盖差集核对**：比对 `PRD.md` §4~§9、`DESIGN.md` 与 `change.md` → 确认 `DESIGN.md` 视觉 Token 全覆，发现 Eolink 外部 API 契约空白（P1-1）及 `SystemConfig` 漏掉「忽略上游 HTTPS 证书错误开关」（P1-5）。
5. **粒度硬软标与跨模型协作面检查**：核对 `wc -l`（135 行）、TODO 数（8 条 > 软标 7）、复合 AC 粒度与用户口吻（P1-4）及 §6 风险信号扫描合规性（已覆盖全部命中信号，无漏判）。
