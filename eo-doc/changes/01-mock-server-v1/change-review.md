---
title: 多协议接口设计与叠加代理联调平台一期完整实现 Change 审查报告
change_id: mock-server-v1
created: 2026-12-02
summary: 不通过（第 2 轮复审：第 1 轮全部 10 项已核销；本轮修订新引入 P0 1 条 / P1 1 条 / P2 1 条）：§5 L60 新补的 NDB xGtsJason 词典 k 类型码 1/2/3 映射与 NDBCLIAPI.js 源码相反（实测崩溃），需小幅修订后进入第 3 轮快速核销。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 Change 审查报告

> 关联：[change.md](change.md) ｜ 审查日期：2026-12-02（第 2 轮复审） ｜ change status：confirmed ｜ 基线：`eca25ec`
> 结论：⚠️ 小幅修订后进入（第 1 轮 10 项全部 `verified`；本轮修订新引入 1 条阻塞 implement 的 P0）

## Finding 清单

| ID | 级别 | 摘要 | 位置 | 状态 | 处置（修订方填） |
|----|------|------|------|------|------------------|
| P0-1 | P0 | §5 冻结管理 API 与跨批文件归属断裂（`preview-wire` 等 4 端点无 TODO 承接，`TODO-6` 缺 `admin/**` 与网关抓包接线） | §5 L67-L69, TODO-2/4 | verified | §5 增设「全量路由归属」逐端点绑定至 Batch 1 `TODO-2` 与 Batch 2 `TODO-4`，`capture/**` 前移至 `TODO-2`，`TODO-4` 显式补齐 `admin/**`、`index.ts`、`preview-wire` 与 NDB 抓包接线 |
| P0-2 | P0 | AC-8「Docker 生产构建启动校验」无任何 TODO 认领执行与验证，且 `Dockerfile` 在前后端包未建前的 `TODO-1` 落盘 | §2 AC-10 / §5 TODO-1, TODO-7 | verified | 独立拆出 `AC-10` 并将 `Dockerfile`、`docker-compose.yml` 编写及 `docker build` + 容器三端口 `/admin-api/health` 启动实测收口至全栈就绪后的 Batch 3 `TODO-7` |
| P1-1 | P1 | 外部契约证据不足：Eolink (`http://172.28.60.113`) 实际拉取 API 路径、鉴权头与离线验证契约在 PRD 与 change.md 均未钉死 | §5 L61-L63 / TODO-4 | verified | 实证补入 `POST <eolinkUrl>/apikit/py-server/apikit-mcp` JSON-RPC 契约（`X-Access-Token/X-Space-ID/X-Project-ID` 头及 `search_apis`/`get_api_details`）与直传 `openapiJson` 离线通道 + 本地桩测试 |
| P1-2 | P1 | 离线 `login.b` 词典 `k` 元组结构 `[0..4, token]` 未在 §5 写明；`NDBCLIAPI.js` 在 Node 运行需 `window.WebSocket` shim 且硬耦合仓外绝对路径 | §5 L59-L60 / TODO-3 | verified | §5 已补齐元组数组结构、`vm` 注入 `window/localStorage` shim、`NDBCLIAPI_H5_ARCHIVE` 环境变量及容器内参考解码器回退（注：本轮新写入的 `1/2/3` 语义错位另立为阻塞项 `P0-3`） |
| P1-3 | P1 | Batch 1（MVP）不可独立闭环验证：`index.ts` 与 `capture/**` 推迟至 Batch 2 `TODO-6`，导致 Batch 1 声称的 6 条 AC 中 4 条无法在批末验通 | §5 Batch 1 TODO-2 | verified | 将 `capture/**`、`admin/**` 与 `index.ts` 前移至 Batch 1 `TODO-2`，使 Batch 1 末即可单命令拉起 `:3000+:3001` 独立闭环验收 HTTP 叠加代理与抓包流 |
| P1-4 | P1 | 粒度超软标（8 TODOs > 7）且单条 AC 过度复合、§2 混入实现期线缆/正则细节，不利于跨模型分工与脏勾重置 | §2 AC-1~AC-10 / §5 TODO-1~7 | verified | 收敛为理想软标内 **7 条 TODO**（93 行），§2 剥离内部正则/元组名下沉至 §5，并将容器交付拆出 `AC-10` |
| P1-5 | P1 | 遗漏 `PRD.md` §5 冻结的系统配置项「忽略上游 HTTPS 证书错误开关」 | §2 AC-4 / §5 L65, TODO-1/2/4/6 | verified | 在 AC-4、§5 `SystemConfig.ignoreTlsErrors`、`TODO-1`、`TODO-2`、`TODO-4`（线上录制）与 `TODO-6`（系统设置）全链路补齐 |
| P2-1 | P2 | `TODO-7` 负责 `3000` 端口 SPA 交付，对应 AC 栏漏标 `AC-1` | §5 TODO-5 | verified | 拆分后的前端壳层 `TODO-5` 对应 AC 已显式标注 `AC-1` |
| P2-2 | P2 | 补齐 PRD §4.3.2 异常场景+必填校验轻提示及 §7.1 `3002` 畸形二进制帧隔离单测口径 | §2 AC-6/AC-9 / §5 TODO-4/5 | verified | 在 AC-9 / `TODO-5` 补入异常场景优先返 `400` 轻提示，在 AC-6 / `TODO-4` 补入 `:3002` 畸形帧单会话容错隔离 |
| P2-3 | P2 | 明确多场景删改与「错误模板解绑转 `INLINE_ERROR`」的 REST 承载端点，减少前后端跨模型猜测 | §5 L66 | verified | §5 明确多场景随 `PUT /admin-api/{http\|ndb}-endpoints/:id` 原子提交，模板解绑通过 `DELETE /admin-api/error-templates/:id?detachToInline=true` 执行 |
| **P0-3** | **P0** | **本轮新增**：§5 L60 定义的 `xGtsJason` 词典 `k` 类型码 `1/2/3/4` 语义与 `NDBCLIAPI.js` 源码相反（实测抛 `TypeError` 崩溃），且离线样例遗漏激活 H5 压缩门控的 `[0, "key"]` | §5 L60 | fixed | 已修正 §5 L60 为 `0=精确词条[0,str]`（离线词典非 `0` 下标含 `[0,"key"]` 激活 `u.s.key` 门控）、`1=前缀[1,prefix]`、`2=后缀[2,suffix]`、`3=前后缀[3,prefix,suffix]`、`4=保留类型u.a` |
| **P1-6** | **P1** | **本轮新增**：跨模型交接缺口——后端 `TODO-2` 未显式声明 `:3000` 托管 `packages/web/dist` 静态产物与 `/docs/share` SPA fallback 契约 | §5 L68, TODO-2 / TODO-5~7 | fixed | 已在 §5 L68 与 `TODO-2` 显式钉死 `:3000` 托管 `packages/web/dist`（支持 `WEB_DIST_DIR` 覆盖）及非 `/admin-api/*` 路径（含 `/docs/share`）的 SPA `index.html` fallback |
| **P2-4** | **P2** | **本轮新增**：`NDBCLIAPI.js` 的 `xWebSocket` 直接调用全局 `new WebSocket(e, t)`，§5 L59 `vm` shim 建议显式同时暴露顶层 `WebSocket` | §5 L59 | fixed | 已在 §5 L59 明确同时在 `vm` 沙箱顶层全局与 `window` 对象上暴露 `WebSocket` 及 `location.href` |

## P0 - 必须修订（阻塞 implement）

### [P0-3] §5 L60 写入的 `xGtsJason` 词典 `k` 类型码 `1/2/3/4` 映射与 `NDBCLIAPI.js` 源码相反（实测崩溃）
- **类型**：前提不成立（维度 7，本轮修订引入，附源码与运行态直接证据）
- **位置**：[change.md:60](/Users/chenxinghui/ndb/mock-server/eo-doc/changes/01-mock-server-v1/change.md#L60)
- **描述**：
  1. 本轮修订为修复 `P1-2` 在 §5 L60 写明：
     > `1` 为前后缀包裹 `[1, prefix, suffix]`；`2/3` 为前/后缀拼接；`4` 为纯值词条
  2. 实读 `ndbcliapi-h5-main/NDBCLIAPI.js` 的 `xGtsJason` 源码（char offset `25321..31789`，`lib/NDBCLIAPI.js` 与 `src/lib/NDBCLIAPI.js` 三份完全一致）证实真实映射为：
     - `case 0` → `u.s[u[e][1]] = e`：**精确词条 `[0, str]`**（压缩码 `14`/`9`，对象键 `2`/`4`）；
     - `case 1` → `u.h.push(e)`：**前缀拼接 `[1, prefix]`**（压缩码 `16`/`11`，解压 `u[d][1] + g`）；
     - `case 2` → `u.t.push(e)`：**后缀拼接 `[2, suffix]`**（压缩码 `17`/`12`，解压 `g + u[d][1]`）；
     - `case 3` → `u.ht.push(e)`：**前后缀包裹 `[3, prefix, suffix]`**（压缩码 `15`/`10`，解压 `u[d][1] + g + u[d][2]`）；
     - `case 4` → `u.a.push(e)`：收集至 `u.a` 数组（H5 压缩查找函数 `b()` 未消费，并非「纯值词条」）。
  3. 实测在 Node 中直接以 §5 L60 映射（`[1, "pre_", "_suf"], [2, "md."], [3, ".SH"]`）驱动从 `NDBCLIAPI.js` 提取的真实 `xGtsJason.compress_json`，直接抛出 **`TypeError: Cannot read properties of undefined (reading 'length')`**（因为 `case 3` 读 `u[e][2].length`）；改用真实映射（`1=前缀, 2=后缀, 3=前后缀`）则压缩与解压 100% 一致。
  4. 另查 `NDBCLIAPI.js` `b(e)`（char offset `~28606`）存在精确词表门控 `if (u.s && u.s.key && null != u.s[e])`：若离线内置词典 `k` 不在**非 `0` 下标**包含 `[0, "key"]`（§5 L60 示例清单未含该词条），`u.s.key` 为 `undefined`/`0`（falsy），H5 客户端上行压缩会静默跳过整个 `u.s` 精确词表（实测同报文从 5 字节退化为 18 字节）。
- **影响**：后端 `TODO-3`（`GPT-6.2-Astra`）若按 §5 L60 编写 `ndb-codec` 的 `xGtsJason`，一旦在**在线透明代理模式**下消费真实上游 `ws://180.169.107.57:30110` 下发且包含 `type 1/2/3` 词条的词典 `k`，服务端压缩下行 Mock 帧将因对 2 元组 `[1, prefix]` 读取 `u[e][2]` 崩溃，或将 `type 2/3` 编码为错误操作码导致四端 SDK 解码乱码，直接阻断 AC-5 / AC-6 / AC-7。
- **建议**：直接更正 `change.md` §5 L60 为：
  > `0` 为精确词条 `[0, str]`（离线内置词典须在非 `0` 下标包含 `[0, "key"]` 以满足 H5 `u.s.key` 精确压缩门控）；`1` 为前缀拼接 `[1, prefix]`（线缆码 `16/11`）；`2` 为后缀拼接 `[2, suffix]`（线缆码 `17/12`）；`3` 为前后缀包裹 `[3, prefix, suffix]`（线缆码 `15/10`）；`4` 为保留类型 `u.a`（H5 压缩未消费）。

## P1 - 建议修订（不阻塞）

### [P1-6] 后端 `TODO-2` 未显式声明 `:3000` 静态 SPA 托管路径与 `/docs/share` history fallback 契约
- **类型**：跨模型协作接缝缺口（维度 2 & 维度 3）
- **位置**：[change.md:68](/Users/chenxinghui/ndb/mock-server/eo-doc/changes/01-mock-server-v1/change.md#L68)、[change.md:74](/Users/chenxinghui/ndb/mock-server/eo-doc/changes/01-mock-server-v1/change.md#L74)（`TODO-2`）、[change.md:83-85](/Users/chenxinghui/ndb/mock-server/eo-doc/changes/01-mock-server-v1/change.md#L83-L85)（`TODO-5~7`）
- **描述**：§1 L26 与 AC-1 / AC-9 / AC-10 要求 `:3000` 单进程同时托管前端 SPA、`/docs/share` 只读文档路由及 `/admin-api/*`。但 `TODO-2` 与 `TODO-4`（后端 `GPT-6.2-Astra`）仅明确了 `/admin-api/*` 路由，未写明 `:3000` 静态产物查找路径及对非 `/admin-api/*` 路由（含 `/docs/share`）的 `index.html` fallback；而 Batch 3 `TODO-5 ~ TODO-7`（前端 `Claude Opus 5.5`）的文件栏均不包含 `packages/server/**`。跨模型交接时容易出现静态目录约定不一致或直接访问 `/docs/share` 返回 `404`。
- **建议**：在 `change.md` §5 L68 或 `TODO-2` 补一句：「`:3000` 同步托管前端静态构建产物（默认解析 `packages/web/dist`，支持 `WEB_DIST_DIR` 环境变量覆盖），产物存在时对非 `/admin-api/*` 的 `GET` 请求（含 `/docs/share`）提供 SPA `index.html` fallback，未构建时优雅返回占位提示而不影响 `/admin-api/*`」。

## P2 - 可选优化

- **[P2-4] 补全 `NDBCLIAPI.js` Node `vm` 沙箱顶层 `WebSocket` 注入提示**（[change.md:59](/Users/chenxinghui/ndb/mock-server/eo-doc/changes/01-mock-server-v1/change.md#L59)）：源码核验 `ndbcliapi-h5-main/NDBCLIAPI.js` char offset `37448`（`xWebSocket` 构造函数）直接执行全局 `new WebSocket(e, t)`，而 `xSocket`（offset `153844`）检查 `window.WebSocket`；在 `vm.createContext` 中需同时把 `WebSocket` 注入沙箱顶层全局与 `window.WebSocket`（另建议补 `location.href`），避免仅挂在 `window` 下时触发 `ReferenceError: WebSocket is not defined`。

## 前提真实性抽查（维度 7）

| 断言 | 基线 | 证据（file:line / 运行态取证） | 判定 |
|------|------|--------------------------------|------|
| §5 L60 `xGtsJason` 词典 `k` 元组类型：`1` 为前后缀包裹 `[1, prefix, suffix]`、`2/3` 为前/后缀拼接、`4` 为纯值词条 | `eca25ec` (HEAD) | `ndbcliapi-h5-main/NDBCLIAPI.js` char offset `25321..31789`（`switch(u[e][0])`：`1→u.h` 前缀、`2→u.t` 后缀、`3→u.ht` 前后缀、`4→u.a`）；Node 实测按 §5 L60 映射抛 `TypeError: Cannot read properties of undefined (reading 'length')`，按真实映射 `1/2/3` 往返一致；且 offset `~28606` 存在 `u.s.key` 门控 | ❌ 不成立（见 P0-3） |
| §5 L59 Node `vm` 注入 `window / location / localStorage / WebSocket` 可加载并导出 `NDBCLIAPI.js` 客户端 | `eca25ec` (HEAD) | 实测 `node -e` 解压 `/Users/chenxinghui/ndb/NDBCLIAPI/ndbcliapi-h5-main.tar.bz2` 内 `NDBCLIAPI.js` 在 `vm.createContext` 中零报错加载，导出 `NDBClientConnect`、`NDBClientTable`、`NDB_CLIENT_STATUS` 等全部符号；`xWebSocket.safeFnction()` 固定返 `"Web"` 走 `new WebSocket(e, t)`（见 P2-4 补充项） | ✅ 成立 |
| §5 L62 Eolink `apikit-mcp` 远端契约与离线 `openapiJson` 双通道 | `eca25ec` (HEAD) | 远端地址 `http://172.28.60.113/apikit/py-server/apikit-mcp` 属公司内网受鉴权服务，本只读审查环境不发起内网探测；但 §5 L62-L63 已完整钉死 JSON-RPC 端点/头/工具参数，并提供直传 `openapiJson` 离线通道与本地 `apikit-mcp` 桩测试，不再阻塞实现与 AC-8 验收 | ✅ 契约完备（离线可验） |
| 粒度硬软标与 Batch 1 MVP 闭环 | `eca25ec` (HEAD) | `wc -l change.md` = `93` 行（≤ 700 硬上限）；TODO 总数 = `7` 条（理想软标 `3-7` 内）；`capture/**`、`admin/**`、`index.ts` 已前移至 Batch 1 `TODO-2`，全部 30+ `/admin-api/*` 路由已显式归属至 `TODO-2` 与 `TODO-4` | ✅ 成立 |

## 已试攻击面清单（对抗审查记录）

1. **第 1 轮 10 项 Finding 逐条核销**：对照 `git diff 3d2a64f..eca25ec` 逐项验证 `P0-1 ~ P0-2`、`P1-1 ~ P1-5`、`P2-1 ~ P2-3` 的改点与 AC/TODO 覆盖关系 → 确认 10 项原有缺口均已落实关闭（全部 `verified`）。
2. **本轮新写入协议规范可执行反证（维度 7 核心攻击）**：将 §5 L60 新补的 `xGtsJason` `0..4` 元组定义对照 `NDBCLIAPI.js` 全部 3 份归档文件逐行反证，并在 Node 中实跑真实 `xGtsJason.compress_json / decompress_json` → 成功击穿 §5 L60 `1/2/3` 类型码错位导致崩溃的缺陷，并捕获 `u.s.key` 精确词表门控（`P0-3`）。
3. **Node `vm` 运行 `NDBCLIAPI.js` 实测攻击**：实测以最小浏览器 shim 在 Node `vm` 加载 `NDBCLIAPI.js` 并检查 `xWebSocket`、`xSocket`、`safeFnction` 全局依赖 → 确认 `NDBClientConnect`/`NDBClientTable` 可正常加载，暴露 `xWebSocket` 需顶层 `WebSocket` 全局变量（`P2-4`）。
4. **跨模型文件边界与 `:3000` 全栈集成推演**：交叉核对 `TODO-1~4`（后端 `GPT-6.2-Astra`）与 `TODO-5~7`（前端 `Claude Opus 5.5`）文件集和职责边界 → 确认 `admin-api/*` 路由归属已闭合，但发现 `:3000` 静态托管 `packages/web/dist` 及 `/docs/share` SPA fallback 契约未在后端 `TODO-2` 显式声明（`P1-6`）。
5. **双向 AC↔TODO 映射与粒度复核**：构建 `AC-1~AC-10` 与 `TODO-1~TODO-7` 双向覆盖矩阵，核对每条 AC 的异常路径与完成判据、93 行 / 7 TODO 粒度及 §6 风险信号扫描 → 除上述 `P0-3 / P1-6 / P2-4` 外无其他阻塞项。
