---
id: mock-server-v1
seq: 1
title: 多协议接口设计与叠加代理联调平台一期完整实现
summary: 落地三端口 HTTP/NDB 双协议 Mock 与透明代理网关及 Daylight IDE 可视化工作台
brief: ~
status: confirmed
type: bootstrap
base_commit: ~
commits: []
issue: ~
pr: ~
created: 2026-12-02
---

# 多协议接口设计与叠加代理联调平台一期完整实现

## §1 解决什么问题

证券行情中心与周边中台研发同时存在 HTTP JSON 接口与厂商 `NDBCLIAPI`（`ncloud` WebSocket 二进制词典帧 + 偏移差分二维表）双轨协议。新需求开发期接口未落库导致上下游无接口可调，而移动端与 H5 全局仅能连接单一 `ip:port`，若切往普通空白 Mock 服务会导致同页面存量真实行情断流；同时手写 NDB 偏移/差分报文与模拟异常场景成本极高。本次从零构建一体化 `mock-server` 一期完整系统，让团队仅替换一次连接地址即可实现「新增接口走可视化表格造数与异常注入 + 存量接口自动透明转发真服」同屏混跑。

已钉决策：
- **需求与协议唯一基线** → 严格遵循仓内已定稿的 [docs/PRD.md](../../../docs/PRD.md)（v1.3）全部一期范围（§8.1 In Scope），明确排除本地 Mock 后台定时随机跳价 `sub` 推送、遗留 NDB HTTP `/quote?query=`、完整关系型 SQL 引擎、多租户登录与回写 Eolink（§8.2 Out of Scope）。
- **视觉与 UI 唯一真相源** → 严格遵循根目录 [DESIGN.md](../../../DESIGN.md)（`Daylight IDE` 岛式三栏骨架、`Paper Slate` 微冷纸白亮色默认 + 分层暗色双模、`Royal Indigo` 纯色实心主色、双编码柔和语义胶囊、`Bricolage Grotesque` + `Instrument Sans` / `Noto Sans SC` + `IBM Plex Mono` 全局数值 `tabular-nums`、`8px` 间距刻度与 `12/8/6px` 嵌套圆角）。
- **单仓工程与运行时选型** → 采用 `npm workspaces` 单仓三包结构（`packages/shared` 共享契约与行情仿真纯函数、`packages/server` Node.js + TypeScript 三端口后端、`packages/web` React + TypeScript + Vite 前端，因宿主机无 `pnpm` 故统一使用 `npm`）；SQLite 采用 Node.js 原生内置 `node:sqlite`（`DatabaseSync` + `PRAGMA journal_mode = WAL`，宿主机 `v25.9.0` 与 Docker `node:24-slim` 零原生 C++ 编译依赖），配合网关内存不可变路由快照保证本地 Mock 处理低延迟（P99 `<= 50ms`）。
- **三端口物理隔离与管理 API 命名空间** → 单进程默认监听 `3000`（`ADMIN_PORT`：托管前端构建产物 SPA、免编辑只读分享路由 `/docs/share`、以及统一挂载于 `/admin-api/*` 的管理/SSE 抓包流/内部试调转发接口）、`3001`（`HTTP_GATEWAY_PORT`：HTTP Mock 与透明代理网关，默认上游 `https://fzquote4j.yjbtest.com`）、`3002`（`NDB_GATEWAY_PORT`：NDB `ncloud` WebSocket Mock 与透明代理网关，默认上游 `ws://180.169.107.57:30110`）。
- **跨模型分批实施与独立审查闭环** → 后端（Batch 1 + Batch 2）由 `GPT-6.2-Astra Extra High` 实施，前端（Batch 3）在后端与共享契约落盘后由 `Claude Opus 5.5 Medium`（额度不足切 `Gemini 4 Carbon Medium`）实施；方案经 `Gemini 4 Neon High` 审查收敛，代码经主控 `eo-review` / `eo-test` 闭环及 PR 阶段 `GPT-6.2-Sol Extra High` 终审通过后合并入 `main`。

## §2 完成后我应该看到什么

- [ ] AC-1 [自动] 以单条启动命令拉起服务后，三端口物理隔离、CORS 预检与自环防护完备生效：
  - 访问 `3000` 端口返回工作台 SPA 页面及 `/admin-api/health` 三端口健康状态；
  - 从带凭证（`credentials: 'include'`）与自定义头 `X-Mock-Scene` 的前端源向 `3001` 发起 `OPTIONS` 预检及业务请求时，准确动态反射请求 `Origin` 与 `Access-Control-Request-Headers` 并返回 `Access-Control-Allow-Credentials: true`，且被 Mock 的 `/admin-api/*` 同名业务路径与 `3000` 管理路由互不干扰；
  - `3002` 端口对普通非 WebSocket HTTP `GET` 返回健康检查与协议说明 JSON，对 WebSocket 连接成功协商 `ncloud` 子协议（同时兼容不带子协议头的调试连接）；
  - 当系统设置把上游代理地址指向本机自身网关端口、或请求携带 `X-Mock-Server-Hop` 自环检测头时，网关立即拦截并返回 HTTP `508 Loop Detected`。

- [ ] AC-2 [自动] 创建 HTTP 接口并切换四种响应包壳与行情造数时，结构转换与多场景对齐准确：
  - `MOUNT_PATH`（默认 `quote4j`：`{"code":0,"message":"SUCCESS","result":...}`）、`COLUMNAR_FIELD_RECORD`（`result: {"field":[...],"record":[[...]]}`）、`PAGED_CONTENT`（`pageNo/pageSize/total/content`，`total` 默认联动行数且支持固定值覆盖）及 `NONE` 四种模式在 `3001` 端口均输出精确 JSON；
  - 调用行情语义造数生成 `1~500` 行数据时，同行价格满足 `LowLimit <= Low <= Open, Last, Close <= High <= HighLimit`，且同时存在主力流入/流出/净流入列时严格满足 `MainNetInflowAmount = MainInflowAmount - MainOutflowAmount`；
  - 修改接口级出参字段树后，其余自定义数据场景自动补齐新增字段空默认值并剔除已删字段；尝试直接删除仍被接口引用的自定义包壳或内置模板时被明确拒绝。

- [ ] AC-3 [自动] 在 `3001` 端口验证四级确定性处理流水线、路由裁决与必填校验边界：
  - 路由匹配仅检索 `mockEnabled == true` 的接口，严格按「精确静态路径+精确方法 > 精确静态路径+`ANY` > 参数模板+精确方法 > 参数模板+`ANY`」及「静态段数量多 > 首个静态段靠左 > 字典序」唯一命中；创建等价归一化路由（如 `/quote/{id}` 与 `/quote/{code}`、尾斜杠或双斜杠变体）在保存时被判重拦截；
  - 开启必填入参校验时，Query / Header（大小写不敏感）/ Path / Body（支持 JSON 与 `x-www-form-urlencoded`）传入数字 `0`、布尔 `false`、空数组 `[]`、空对象 `{}` 均合法放行返回 `200`，而缺失/`null`/空串 `""` 或 `Content-Type: application/json` 下非空畸形请求体立即返回对齐 `quote4j` 格式的 HTTP `400 Bad Request`；
  - 有序 `AND` 条件触发规则支持等于/不等于/包含/为空/不为空/安全正则（长度 `>256` 字符或含灾难性回溯嵌套量词在保存时被拦截），命中后执行目标场景（含自定义头、`${path}`/`${timestamp}`/`${method}` 占位符、延迟毫秒与主动断开 TCP 连接）；切换默认激活场景或关闭 `mockEnabled` 无需重启即刻生效。

- [ ] AC-4 [自动] 未命中启用态 HTTP Mock 时的流式透明代理与抓包录制闭环：
  - `3001` 网关剥离 `Connection / Keep-Alive / Transfer-Encoding / Upgrade` 头并重写 `Host` 流式透传上游（保留原始 `Content-Encoding` 压缩字节流），覆盖移除上游自带 `Access-Control-Allow-*` 头，对 `301/302/307/308` 重定向原样透传不自动跟随；关闭 HTTP 代理总开关时返回 `404` JSON，上游连接失败或超时返回 `502 / 504` JSON；
  - 内存环形抓包缓冲（容量上限 `1000` 条，默认过滤静默心跳包并可开关查看）与 `/admin-api/capture/stream` SSE 实时推送每笔 HTTP/NDB 请求详情、命中分类与前 `256KB` 解压文本预览（二进制或超大响应仅记元数据不缓冲全量内存）；
  - 对透传日志点击「一键基于此请求创建 Mock 接口」或执行「HTTP 线上录制」，自动识别包壳并反推字段树生成新接口草稿。

- [ ] AC-5 [自动] NDB `ncloud` 双向词典编解码、全字段类型线缆编码、复权双结构与 1-based 分页裁剪经真实 SDK 解码零偏差：
  - 上行自动兼容带 10 字节 `[0x98, 0xBE, ...]` base-223 头的 `xGtsJason` 压缩帧与 UTF-8 明文帧（含顶层批量数组），下行输出无 10 字节头的禁布尔字面量压缩帧（遇双引号等压缩失败字符自动降级 UTF-8 明文帧）；
  - 录入人类可读值下发 `info.rank: "row", compressed: 1` 表时，厂商真实 H5 `NDBCLIAPI.js` 准确解出 `t`（含主键 `[name,"t",null,1]`）、`i0`、`i1..i4`、`x2!/x4!/x6`、`dd/de/dm(补01)/dq(补01)`（减 `18980101`，空值 `null`）、`dy`（禁 `!`，输出四位年份）、`ts/tm/tms`（减 `1262275200000`）、`ti`（Unix Epoch 秒数从 `0` 连续前缀差分，兼容跨午夜自动 `+1` 自然日与 `flag` 透传）、`ta`、`vi0/vi2`、`vx2/vx4`（缩放后前缀差分）、`g<d>.<arraySize>`（`arraySize >= 3 + segments + sum(segCapacity)`，输出 `[segments + totalValuesCount, graphType, segments, [segCapacity, v0, v1-v0, ...]]`）及带 `!` 列的 `flgs` 位掩码（无 `!` 列则省略 `flgs`）；
  - 0 行空表保留完整非空 `field` 数组并输出 `data: []` 与 `begin: 1, thisBegin: 1, rows: 0, totalRows: 0`；
  - K 线复权保存时强校验 `field[0]` 为日期/时间列且含 `Open/High/Low/Close` 四列，下发严格升序原始浮点前缀差分的 `table.adjust` 与逐行独立 `[date_l - 18980101, Math.round(factor_l * 1e6)]` 的 `table.factor`（`x6` 无 `!`），使客户端 `canAdjustByFactor()` 返回真值；
  - 单表轻量裁剪支持 OpenAPI 空参数/`"*"` 跳过、引号代码串剥离、SQL 表名前缀与 `Col as Alias` 解析、未定义请求列补空文本列 `[colName,"t"]` 并标抓包告警、`Code` 过滤、以及 1-based `limit count` / `limit begin, count` / `limit -1, count` 尾部截取（勾选「原样返回」时跳过裁剪）。

- [ ] AC-6 [自动] 同一 `3002` `ncloud` 会话下的三种查询形态归一化、双快照状态机、多子表与同连接真假混跑：
  - 完整解析 `req` 增量数组（支持 `resend: 1`、`"delete"` 删键，且同一槽位切换 `type` 或 `openapi` 函数名时对 `param` 及模式专属字段整对象替换）、`sql` 对象数组、`sql` `"__2__"` 转义串（精确逆变换 `raw.replace(/\\\\/g, "\\").replace(/__2__/g, '"')` 后 `JSON.parse`），产出含 `targetKeys`、`normalizedLimit`、`whereAst`、`canonicalWhere`、`canonicalSql` 的 `NormalizedNdbQuery`；
  - 多子表形态顶层输出 `tableName` 索引表并以 `table["<子表名>"] = { "table": {...} }` 内层包装，客户端通过 `getRelTableWithName("Trend")` 与 `"Today"` 准确读取；
  - 单帧多子查询混跑时未命中项并发查上游（单槽超时默认 `5000ms` 填 `msg_code: -2`），按原请求子项顺序组装为单一 `queryResult` 帧并严格回显外层 `gid: {fm, pg, idx}` 与子项 `gid: {name, id, idx}`；
  - 按 `(会话, 外层 gid, 子查询槽位)` 维护 `(clientSnap, upstreamSnap, owner)`：首次切往上游补发完整帧、二次切往上游算相对 `upstreamSnap` 增量 diff；单槽由 `"upstream"` 切回 `"mock"` 时仅发槽位级 `cancel`（不波及同 `gid` 下其他 `"upstream"` 兄弟槽位）、清空该槽 `upstreamSnap` 并静默丢弃上游残留 `queryResult/push` 帧；支持槽位级、元件/批量元件级（`idx: ["0","1"]`）、页面级、窗口级四级 `cancel`；当绑定的上游 NDB 连接意外断开时，网关立即主动关闭对应客户端 WS 连接触发 SDK 重连恢复。

- [ ] AC-7 [自动] NDB 合规错误回包、离线零填充位 `b` 词典兜底登录与实体删除完整性保护：
  - NDB 表级错误回包严禁携带 `field` 或 `data` 键，仅在 `table.info` 下输出负整数 `msg_code` 与非空 `msg`，SDK 回调准确读取 `-48` 与 `"库不存在!"` 而不出现 `-999`；支持延迟返回、静默挂起、主动断连及全局「模拟 NDB 登录鉴权失败（返回 `login status: "0"`）」开关；
  - 当上游 NDB 不可达（默认 `3000ms` 握手超时）或关闭 NDB 透明代理总开关时，自动下发离线兜底 `login` 成功帧，其中 `b` 字段编码前明文 `{"k":[...],"p":[]}` 尾部补 `0~2` 个 ASCII 空格使 UTF-8 字节长为 `3` 的整数倍，产出的无 `=` Base64 在 H5 `xEnDecoder` 与标准解码器下均零报错解析登录；
  - 删除非空分组支持迁移至默认分组或确认级联删除；删除被接口引用的自定义错误模板支持一键将全部引用处转为独立 `INLINE_ERROR` 副本后再删；删除处于 `activeSceneId` 或被条件规则引用的非默认场景时自动回退激活默认正常场景并清理失效规则。

- [ ] AC-8 [自动] Eolink 增量合并导入、NDB 线上录制反解、跨环境脱敏迁移、只读分享试调与容器化交付：
  - Eolink OpenAPI/Swagger 3.0 导入支持按项目/分支/Tag 筛选，维护 `$ref` 路径栈并限制最大展开深度 `10` 层（遇循环引用安全截断）；按「仅更新出入参结构并保留已有 Mock 数据」二次导入时，新增字段补默认值、剔除移除字段，且 100% 保留本地测试数据行、非默认场景、错误模板引用与条件触发规则；
  - NDB 线上录制支持将上游返回的 `rank:"row", compressed:1` 单表/多子表数据包反向解码还原为人类可读值初稿；
  - 查询 `SystemConfig` 对 `AccessToken` 强制掩码脱敏，分组/全量 `.json` 导出与单接口/整组 Markdown 文档导出彻底剥离凭证；目标实例按业务唯一键（HTTP `Method + 归一化Path`、NDB `模式 + 小写目标 + 条件签名`、分组/包壳/错误模板 `类别 + 名称`）执行增量合并与覆盖更新准确无冲突；
  - `/docs/share` 只读文档页与工作台内 HTTP/NDB 在线试调均通过 `3000` 后端 `/admin-api/debug/*` 内部转发本机 `3001/3002` 执行；`Dockerfile` 与 `docker-compose.yml` 声明三端口与 `/app/data` 卷并通过生产构建启动校验。

- [ ] AC-9 [自动] `Daylight IDE` 前端工作台全页面交互、`DESIGN.md` 视觉 Token 合规与三视口零横向溢出：
  - 在无头浏览器访问 `http://127.0.0.1:3000` 可完整执行：顶栏网关地址一键复制、分组筛选与批量启停（异常激活场景橙红醒目提示）、HTTP 三页签（入参必填定义 / 包壳切换+敲 Key 秒建结构+类 Excel 填数与剪贴板粘贴+一键行情造数+右侧 JSON 双向同步及不匹配包壳时的二选一冲突弹窗 / 多场景与条件规则排序）、NDB 三页签（匹配裁剪设置 / 单表与多子表 Tab+规范类型下拉+人类可读表格+`adjust/factor` 复权配置与缺首列日期或 `OHLC` 四列拦截提示 / 多场景与条件规则）、全局错误模板与包壳管理页、Eolink 导入弹窗、底部抓包日志抽屉过滤与一键转录、系统设置、`Cmd/Ctrl+S` 保存及明暗主题切换；访问 `/docs/share` 隐藏所有编辑与系统设置入口并可正常在线试调；
  - 运行态计算样式核验符合 `DESIGN.md`（字体栈为 `Bricolage Grotesque` / `Instrument Sans` / `IBM Plex Mono`，零 `Inter / Roboto / Space Grotesk`，数值列开启 `tabular-nums`，遵循 `Paper Slate` / `Royal Indigo` / 双编码柔和胶囊 CSS 变量，零紫蓝渐变）；
  - 在 `1280px`、`768px`、`375px` 三视口下控制台零异常且 `documentElement.scrollWidth <= documentElement.clientWidth`（零横向滚动条），关键页面亮/暗截图归档于 `eo-doc/changes/01-mock-server-v1/shots/`。

## §3 谁验收、按什么标准

- **自动项（AC-1 ~ AC-9）**：
  1. 执行全仓 `npm run build` 与 `npm test`（覆盖 `@mock-server/shared`、`@mock-server/server`、`@mock-server/web` 单测与集成测试）；
  2. 拉起真实三端口服务，配合本地模拟上游 HTTP/NDB 服务桩与 `/Users/chenxinghui/ndb/NDBCLIAPI/ndbcliapi-h5-main.tar.bz2` 内厂商真实 `NDBCLIAPI.js` 客户端跑通端到端协议断言；
  3. 使用无头浏览器在 `1280px / 768px / 375px` 下跑通前端交互、DOM 计算样式 Token 校验与零横向溢出检查，留存 `shots/*.png` 与 `evidence.md`；
  4. 经主控 `eo-review` + `eo-test` 独立审计通过后发起 PR，再经子线程 `GPT-6.2-Sol Extra High` 代码审查通过后合入 `main`。

## §4 不通过怎么办

- 任一阻塞项（AC-1 ~ AC-9）或审查检出未决 P0/P1 → 禁止归档与合并：后端缺陷派回原后端实现子线程（`GPT-6.2-Astra Extra High`）、前端缺陷派回原前端实现子线程（`Claude Opus 5.5 Medium` / `Gemini 4 Carbon Medium`）按 `/eo-fix` 循环内分支修复并补充同层回归验证，修完交回原审查/测试环节增量核销；若方案本身需实质调整则走 `/eo-change` 回炉。

## §5 技术备注（implementer 视角）

### 单仓结构与共享核心类型（`packages/shared`）

- 工作区：`packages/shared`（`@mock-server/shared`）、`packages/server`（`@mock-server/server`）、`packages/web`（`@mock-server/web`）；测试框架统一使用 Node.js 22+/25 内置 `node:test` + `node:assert/strict`（后端与共享库零额外测试运行器依赖，前端可使用 Vitest 或内置测试 + 无头浏览器 E2E）。
- SQLite 表结构（`./data/mock-server.sqlite`，启动自动建表与幂等灌入内置只读种子模板）：`groups`、`envelope_presets`、`error_templates`、`http_endpoints`、`ndb_endpoints`、`endpoint_scenes`、`system_config`。
- 核心共享契约摘要：
  - `HttpFieldNode`：`{ id, key, type: 'String'|'Number'|'Boolean'|'Null'|'Object'|'Array'|'List', itemType?, description, children? }`
  - `NdbFieldDef`：`{ name, typeCode, isPrimaryKey?, capacity?, description? }`；`NdbSubTableData`：`{ name, fields: NdbFieldDef[], rows: Record<string, unknown>[], cellFlags?: Record<string, number> }`；`NdbAdjustItem`：`{ date: string, factor: number }`
  - `ConditionRule`：`{ id, enabled, order, targetSceneId, delayOverrideMs?, clauses: Array<{ source, key, operator, value }> }`
  - `NormalizedNdbQuery`：`{ mode: 'OPENAPI'|'SQL', target: string, params: Record<string, unknown>, requestedFields: string[] | '*', targetKeys: string[], normalizedLimit: { begin: number, count: number } | null, whereAst: unknown, canonicalWhere: string, canonicalSql: string, hasSub: boolean }`

### 管理端冻结 REST / SSE 接口（`:3000/admin-api/*`）

- 健康与配置：`GET /admin-api/health`、`GET /admin-api/system-config`、`PUT /admin-api/system-config`
- 分组与模板：`GET/POST/PUT/DELETE /admin-api/groups`（`DELETE` 支持 `?strategy=move_default|cascade`）、`POST /admin-api/groups/:id/batch-toggle`、`GET/POST/PUT/DELETE /admin-api/envelopes`、`GET/POST/PUT/DELETE /admin-api/error-templates`（`DELETE` 支持 `?detachToInline=true`）
- HTTP/NDB 接口与多场景：`GET/POST/PUT/DELETE /admin-api/http-endpoints`、`PATCH /admin-api/http-endpoints/:id/toggle`、`PATCH /admin-api/http-endpoints/:id/active-scene`、`POST /admin-api/http-endpoints/:id/parse-json`（支持识别包壳冲突并返回需二选一状态）；`GET/POST/PUT/DELETE /admin-api/ndb-endpoints`、`PATCH /admin-api/ndb-endpoints/:id/toggle`、`PATCH /admin-api/ndb-endpoints/:id/active-scene`、`POST /admin-api/ndb-endpoints/preview-wire`（实时渲染 `rank:"row", compressed:1` 线缆 JSON 供前端透镜展示）
- 造数、导入、录制、抓包、迁移与文档试调：`POST /admin-api/mock-gen/rows`、`POST /admin-api/eolink/preview`、`POST /admin-api/eolink/import`、`POST /admin-api/record/http`、`POST /admin-api/record/ndb`、`GET /admin-api/capture/logs`、`GET /admin-api/capture/stream`（SSE）、`DELETE /admin-api/capture/logs`、`POST /admin-api/capture/:logId/to-mock`、`POST /admin-api/config/export`、`POST /admin-api/config/import-preview`、`POST /admin-api/config/import`、`GET /admin-api/docs/markdown`、`GET /admin-api/docs/share-data`、`POST /admin-api/debug/http`、`POST /admin-api/debug/ndb`

### Batch 1（MVP：单仓基座、SQLite 存储与 HTTP 网关闭环 — 后端 Worker `GPT-6.2-Astra Extra High`）

- [ ] TODO-1 初始化 `npm workspaces` 单仓骨架、Docker 部署配置与 `@mock-server/shared` 共享核心库：定义全部实体与 API DTO、HTTP URI 规范化与路由优先级裁决器、安全正则校验器（长度 `<=256` 且拒绝灾难性回溯嵌套量词）、4 种包壳正反向转换器、多场景字段树对齐器及金融逻辑自洽行情仿真造数器（文件：`package.json`, `tsconfig.base.json`, `.env.example`, `Dockerfile`, `docker-compose.yml`, `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/src/**`, `packages/shared/test/**`；对应 AC-1, AC-2, AC-3, AC-8；完成判据：`packages/shared` 构建与单测全绿，完整验证包壳四模式正反向映射、行情价格与资金流自洽、路由静态段权重裁决及高危正则拦截）
- [ ] TODO-2 实现 `packages/server` 的 `node:sqlite`（WAL 模式）持久化仓储、出厂只读预设包壳与 HTTP/NDB 错误模板种子初始化、删除引用完整性保护（分组迁移或级联、自定义包壳引用禁删、错误模板引用一键转 `INLINE_ERROR` 副本、删除场景回退默认正常场景并清理失效条件规则）、原子内存路由快照引擎，以及 `/admin-api/*` 基础 CRUD、脱敏 `.json` 导入导出与 Markdown 文档生成服务（文件：`packages/server/package.json`, `packages/server/tsconfig.json`, `packages/server/src/db/**`, `packages/server/src/snapshot/**`, `packages/server/src/services/config-sync.ts`, `packages/server/src/services/markdown-doc.ts`, `packages/server/src/admin/**`, `packages/server/test/storage-and-admin.test.ts`；对应 AC-2, AC-7, AC-8；完成判据：SQLite CRUD、引用完整性分支、`AccessToken` 掩码脱敏、唯一键增量/覆盖导入及 Markdown 导出单测全绿）
- [ ] TODO-3 实现 `:3001` HTTP Mock 与透明代理网关：动态反射合规 CORS 头并处理 `OPTIONS` 预检、拦截 `X-Mock-Server-Hop` 与自身端口自环返回 `508`、执行四级确定性处理流水线（启用态路由匹配 → 必填入参非空校验［`0/false/[]/{}` 放行，缺参或畸形 JSON 返 `quote4j` 标准 `400`］ → 有序 `AND` 条件触发规则 → 默认激活场景，支持占位符替换、延迟与断连动作），以及未命中时剥离 hop-by-hop 头流式透传上游、覆盖移除上游 CORS 头、原样透传 `301/302/307/308` 并旁路截取前 `256KB` 解压文本日志（文件：`packages/server/src/http-gateway/**`, `packages/server/test/http-gateway.test.ts`；对应 AC-1, AC-2, AC-3, AC-4；完成判据：配合本地模拟上游 HTTP 服务的网关集成测试全绿）

### Batch 2（NDB `ncloud` 四端协议网关、Eolink 导入与实时抓包录制 — 后端 Worker `GPT-6.2-Astra Extra High`）

- [ ] TODO-4 实现 NDB `ncloud` 双向帧与二维表编解码引擎：内置标准词典 `k`，实现 `xGtsJason` 压缩/解压（上行剥离 10 字节 `[0x98, 0xBE, ...]` base-223 头、下行无头禁布尔字面量及含双引号校验失败自动降级 UTF-8 明文帧）、离线 `login.b` 尾部补 `0~2` 个 ASCII 空格对齐 `3` 字节整数倍的无 `=` Base64 编码、`rank:"row", compressed:1` 全类型正向编码器（`t/i0/i1..i4/x<d>(!)/dd/de/dm(补01)/dq(补01)/dy(禁!)/ts/tm/tms/ti(Unix秒跨午夜连续差分)/ta/vi*/vx<d>/g<d>.<arraySize>`、`flgs` 位掩码、0 行保 `field`、多子表内层 `table` 包装、K 线复权主表前置列校验与 `adjust` 原始浮点差分 + `factor` 逐行独立 `x6` 缩放、无 `field/data` 合规负 `msg_code` 错误包）及线上录制反向解码器（文件：`packages/server/src/ndb-codec/**`, `packages/server/test/ndb-codec.test.ts`；对应 AC-5, AC-6, AC-7, AC-8；完成判据：全类型正反向编解码单测及调用厂商真实 `NDBCLIAPI.js` 解码器核验测试全绿）
- [ ] TODO-5 实现 `:3002` NDB WebSocket Mock 与双快照透明代理网关：支持在线词典同步与 `3000ms` 超时切离线兜底登录、全局模拟登录失败开关、`req` 增量/`sql` 对象/`__2__` 精确逆转义三形态与批量数组帧归一为 `NormalizedNdbQuery`（同槽位切 `type` 或 `openapi` 函数名时整对象替换 `param`）、OpenAPI 与 SQL 细分特征优先级匹配、单表轻量列裁剪（未定义列补空列告警）/`Code` 过滤/1-based `limit`（含 `-1` 尾部截取）、`(clientSnap, upstreamSnap, owner)` 双快照防断层与单槽切回 Mock 的槽位级精准 `cancel` 及残留推送丢弃、四级粒度 `cancel`、单帧多子查询混跑聚合回包与上游意外断连联动主动关闭客户端 WS（文件：`packages/server/src/ndb-gateway/**`, `packages/server/test/ndb-gateway.test.ts`；对应 AC-1, AC-5, AC-6, AC-7；完成判据：配合模拟上游 `ndbserver` 桩与真实 `NDBCLIAPI.js` 客户端的 WebSocket 端到端集成测试全绿）
- [ ] TODO-6 实现 Eolink OpenAPI/Swagger 3.0 增量合并导入器（维护 `$ref` 栈限制 `10` 层防循环、保留本地测试行与场景规则）、HTTP/NDB 线上真实回包单次录制服务、`1000` 条内存环形抓包缓冲 + SSE 实时流 + 透传日志一键转录为 Mock、`:3000` 内部在线试调转发（`/admin-api/debug/http` 与 `/admin-api/debug/ndb`）及单进程三端口统一启动入口与 SPA 静态托管（文件：`packages/server/src/services/eolink-importer.ts`, `packages/server/src/services/recorder.ts`, `packages/server/src/capture/**`, `packages/server/src/services/debug-proxy.ts`, `packages/server/src/index.ts`, `packages/server/test/eolink-capture-e2e.test.ts`；对应 AC-1, AC-4, AC-8；完成判据：`packages/server` 全部单测与三端口端到端集成测试全绿）

### Batch 3（`Daylight IDE` 前端可视化工作台与只读分享页 — 前端 Worker `Claude Opus 5.5 Medium`）

- [ ] TODO-7 严格遵循根目录 `DESIGN.md` 搭建 `packages/web` 前端工程与双主题 Token 样式系统（`Paper Slate` 亮色默认 + 暗色双模 CSS 变量、`Royal Indigo` 纯色实心按钮、双编码柔和胶囊、`Bricolage Grotesque` / `Instrument Sans` / `IBM Plex Mono` + 全局数值 `tabular-nums`、`12/8/6px` 圆角），实现顶部双网关态势与导航岛、左侧分组检索与批量启停树（异常激活场景橙红高亮），以及主工作台双协议三页签编辑器（HTTP 入参表、包壳切换、敲 Key 秒建 `List<Object>/Array/Object`、类 Excel 网格含批量粘贴、行情一键造数、右侧实时 JSON 双向同步及包壳冲突二选一弹窗；NDB 匹配裁剪配置、单表/多子表 Tab 人类可读填数、`adjust/factor` 复权配置与缺 `OHLC` 列前置拦截提示、右侧实时线缆透镜；多场景切换、条件规则排序、`Cmd/Ctrl+S` 保存与在线试调）（文件：`packages/web/package.json`, `packages/web/tsconfig.json`, `packages/web/vite.config.ts`, `packages/web/index.html`, `packages/web/src/styles/**`, `packages/web/src/api/**`, `packages/web/src/state/**`, `packages/web/src/components/shell/**`, `packages/web/src/components/sidebar/**`, `packages/web/src/components/workbench/**`, `packages/web/src/App.tsx`, `packages/web/src/main.tsx`；对应 AC-2, AC-3, AC-5, AC-6, AC-9；完成判据：`packages/web` 类型检查与生产构建通过，主工作台双协议全流程编排与右侧线缆透镜实时联动可用）
- [ ] TODO-8 实现工作台底部可折叠 SSE 实时抓包与一键转录 Dock、全局模板管理页（HTTP/NDB 错误回包模板库含负 `msg_code` 无 `field/data` 表单强校验 + 自定义包壳管理 + 引用降级删除确认弹窗）、Eolink 多项目/多分支增量导入向导、系统设置（上游网关配置、模拟 NDB 登录失败开关、掩码凭证）与跨环境脱敏 JSON 导入导出弹窗、以及 `/docs/share` 独立免编辑只读接口文档视图（含 Markdown 复制/下载与内部转发在线试调），补齐前端测试并在运行态完成 `1280/768/375px` 三视口校验、留存 `shots/*.png` 与生成 `evidence.md`（文件：`packages/web/src/components/capture/**`, `packages/web/src/components/templates/**`, `packages/web/src/components/eolink/**`, `packages/web/src/components/settings/**`, `packages/web/src/components/docs/**`, `packages/web/test/**`, `eo-doc/changes/01-mock-server-v1/shots/**`, `eo-doc/changes/01-mock-server-v1/evidence.md`；对应 AC-4, AC-7, AC-8, AC-9；完成判据：全仓 `npm run build` 与 `npm test` 全绿，三视口零横向溢出、`DESIGN.md` Token 合规且 `evidence.md` 与 `shots/` 完整就绪）

## §6 风险与开放问题

- 风险信号扫描（`granularity.md` §5）：
  - **外部契约命中**（厂商四端 `NDBCLIAPI` `ncloud` 二进制词典帧与偏移差分协议、线上 `quote4j` HTTP 契约、Eolink Swagger 3.0 Schema）→ 已挂载 `/eo-change-review`（`Gemini 4 Neon High` ≤3 轮）、`/eo-review`（主控 ≤3 轮）与 `/eo-test`（主控独立测试审计与补缺）。
  - **AC 数量与跨模块面命中**（共 9 条 AC，横跨 `packages/shared`、`packages/server`、`packages/web` 三包）→ 已挂载 `/eo-change-review` + `/eo-review` + `/eo-test`，并在 PR 合并前增设 `GPT-6.2-Sol Extra High` 代码终审闸门（≤2 轮）。
  - **安全与权限边界命中**（`EOLINK_ACCESS_TOKEN` 凭证存储与导出脱敏、自环代理 `508` 防护、用户自定义正则 ReDoS 防护）→ 已纳入 AC-1 / AC-3 / AC-8 硬性自动校验。
- 开放问题：无。
