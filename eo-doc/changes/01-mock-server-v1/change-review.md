---
title: 多协议接口设计与叠加代理联调平台一期完整实现 Change 审查报告
change_id: mock-server-v1
created: 2026-12-02
summary: 通过（第 3 轮终审：第 2 轮遗留 P0-3 / P1-6 / P2-4 全部核销为 verified，历史累计 13 项全部闭环，本轮微调未引入新问题，可进入 implement）。
---

# 多协议接口设计与叠加代理联调平台一期完整实现 Change 审查报告

> 关联：[change.md](change.md) ｜ 审查日期：2026-12-02（第 3 轮终审） ｜ change status：confirmed ｜ 基线：`edb3b05`
> 结论：✅ 可进入 implement（累计 13 项 Finding 全部 `verified`，本轮新增 P0/P1/P2 均为 0）

## Finding 清单

| ID | 级别 | 摘要 | 位置 | 状态 | 处置（修订方填） |
|----|------|------|------|------|------------------|
| P0-1 | P0 | §5 冻结管理 API 与跨批文件归属断裂（`preview-wire` 等 4 端点无 TODO 承接，`TODO-6` 缺 `admin/**` 与网关抓包接线） | §5 L67-L69, TODO-2/4 | verified | §5 增设「全量路由归属」逐端点绑定至 Batch 1 `TODO-2` 与 Batch 2 `TODO-4`，`capture/**` 前移至 `TODO-2`，`TODO-4` 显式补齐 `admin/**`、`index.ts`、`preview-wire` 与 NDB 抓包接线 |
| P0-2 | P0 | AC-8「Docker 生产构建启动校验」无任何 TODO 认领执行与验证，且 `Dockerfile` 在前后端包未建前的 `TODO-1` 落盘 | §2 AC-10 / §5 TODO-1, TODO-7 | verified | 独立拆出 `AC-10` 并将 `Dockerfile`、`docker-compose.yml` 编写及 `docker build` + 容器三端口 `/admin-api/health` 启动实测收口至全栈就绪后的 Batch 3 `TODO-7` |
| P0-3 | P0 | §5 L60 定义的 `xGtsJason` 词典 `k` 类型码 `1/2/3/4` 语义与 `NDBCLIAPI.js` 源码相反（实测抛 `TypeError` 崩溃），且离线样例遗漏激活 H5 压缩门控的 `[0, "key"]` | §5 L60 | verified | 已修正 §5 L60 为 `0=精确词条[0,str]`（离线词典非 `0` 下标含 `[0,"key"]` 激活 `u.s.key` 门控）、`1=前缀[1,prefix]`（线缆码 `16/11`）、`2=后缀[2,suffix]`（线缆码 `17/12`）、`3=前后缀[3,prefix,suffix]`（线缆码 `15/10`）、`4=保留类型u.a`；第 3 轮经 `NDBCLIAPI.js` 源码与 Node 实测往返验证 100% 吻合 |
| P1-1 | P1 | 外部契约证据不足：Eolink (`http://172.28.60.113`) 实际拉取 API 路径、鉴权头与离线验证契约在 PRD 与 change.md 均未钉死 | §5 L61-L63 / TODO-4 | verified | 实证补入 `POST <eolinkUrl>/apikit/py-server/apikit-mcp` JSON-RPC 契约（`X-Access-Token/X-Space-ID/X-Project-ID` 头及 `search_apis`/`get_api_details`）与直传 `openapiJson` 离线通道 + 本地桩测试 |
| P1-2 | P1 | 离线 `login.b` 词典 `k` 元组结构 `[0..4, token]` 未在 §5 写明；`NDBCLIAPI.js` 在 Node 运行需 `window.WebSocket` shim 且硬耦合仓外绝对路径 | §5 L59-L60 / TODO-3 | verified | §5 已补齐元组数组结构、`vm` 注入 `window/localStorage` shim、`NDBCLIAPI_H5_ARCHIVE` 环境变量及容器内参考解码器回退 |
| P1-3 | P1 | Batch 1（MVP）不可独立闭环验证：`index.ts` 与 `capture/**` 推迟至 Batch 2 `TODO-6`，导致 Batch 1 声称的 6 条 AC 中 4 条无法在批末验通 | §5 Batch 1 TODO-2 | verified | 将 `capture/**`、`admin/**` 与 `index.ts` 前移至 Batch 1 `TODO-2`，使 Batch 1 末即可单命令拉起 `:3000+:3001` 独立闭环验收 HTTP 叠加代理与抓包流 |
| P1-4 | P1 | 粒度超软标（8 TODOs > 7）且单条 AC 过度复合、§2 混入实现期线缆/正则细节，不利于跨模型分工与脏勾重置 | §2 AC-1~AC-10 / §5 TODO-1~7 | verified | 收敛为理想软标内 **7 条 TODO**（93 行），§2 剥离内部正则/元组名下沉至 §5，并将容器交付拆出 `AC-10` |
| P1-5 | P1 | 遗漏 `PRD.md` §5 冻结的系统配置项「忽略上游 HTTPS 证书错误开关」 | §2 AC-4 / §5 L65, TODO-1/2/4/6 | verified | 在 AC-4、§5 `SystemConfig.ignoreTlsErrors`、`TODO-1`、`TODO-2`、`TODO-4`（线上录制）与 `TODO-6`（系统设置）全链路补齐 |
| P1-6 | P1 | 跨模型交接缺口——后端 `TODO-2` 未显式声明 `:3000` 托管 `packages/web/dist` 静态产物与 `/docs/share` SPA fallback 契约 | §5 L67-L68, TODO-2 / TODO-5~7 | verified | 已在 §5 L68 与 `TODO-2`（含完成判据）显式钉死 `:3000` 托管 `packages/web/dist`（支持 `WEB_DIST_DIR` 覆盖）及非 `/admin-api/*` 的 `GET` 请求（含 `/docs/share`）SPA `index.html` fallback，未构建时优雅返回占位提示且不影响 `/admin-api/*` |
| P2-1 | P2 | `TODO-7` 负责 `3000` 端口 SPA 交付，对应 AC 栏漏标 `AC-1` | §5 TODO-5 | verified | 拆分后的前端壳层 `TODO-5` 对应 AC 已显式标注 `AC-1` |
| P2-2 | P2 | 补齐 PRD §4.3.2 异常场景+必填校验轻提示及 §7.1 `3002` 畸形二进制帧隔离单测口径 | §2 AC-6/AC-9 / §5 TODO-4/5 | verified | 在 AC-9 / `TODO-5` 补入异常场景优先返 `400` 轻提示，在 AC-6 / `TODO-4` 补入 `:3002` 畸形帧单会话容错隔离 |
| P2-3 | P2 | 明确多场景删改与「错误模板解绑转 `INLINE_ERROR`」的 REST 承载端点，减少前后端跨模型猜测 | §5 L66 | verified | §5 明确多场景随 `PUT /admin-api/{http\|ndb}-endpoints/:id` 原子提交，模板解绑通过 `DELETE /admin-api/error-templates/:id?detachToInline=true` 执行 |
| P2-4 | P2 | `NDBCLIAPI.js` 的 `xWebSocket` 直接调用全局 `new WebSocket(e, t)`，§5 L59 `vm` shim 建议显式同时暴露顶层 `WebSocket` | §5 L59 | verified | 已在 §5 L59 明确通过 Node `vm` 同时在沙箱顶层全局与 `window` 对象上暴露 `WebSocket` 并补齐 `location: { protocol: 'http:', href: 'http://127.0.0.1:3000/' }` 与内存 `localStorage` shim |

## P0 - 必须修订（阻塞 implement）

无（本轮新增 0 条；历史 `P0-1`、`P0-2`、`P0-3` 均已核销 `verified`）。

## P1 - 建议修订（不阻塞）

无（本轮新增 0 条；历史 `P1-1 ~ P1-6` 均已核销 `verified`）。

## P2 - 可选优化

无（本轮新增 0 条；历史 `P2-1 ~ P2-4` 均已核销 `verified`）。

## 前提真实性抽查（维度 7）

| 断言 | 基线 | 证据（file:line / 运行态取证） | 判定 |
|------|------|--------------------------------|------|
| §5 L60 `xGtsJason` 词典 `k` 元组映射：`0=精确[0,str]`（非 `0` 下标含 `[0,"key"]`）、`1=前缀[1,prefix]`（`16/11`）、`2=后缀[2,suffix]`（`17/12`）、`3=前后缀[3,prefix,suffix]`（`15/10`）、`4=保留类型u.a` 及尾部补空格 3 字节对齐无 `=` Base64 | `edb3b05` (HEAD) | 直读 `/Users/chenxinghui/ndb/NDBCLIAPI/ndbcliapi-h5-main.tar.bz2` 内 `ndbcliapi-h5-main/NDBCLIAPI.js` `function xGtsJason(e)` 源码（`s=14, n=15, i=16, o=17`；`switch(u[e][0])`: `0→u.s`, `1→u.h`, `2→u.t`, `3→u.ht`, `4→u.a`；`u.s && u.s.key && null!=u.s[e]`），并在 Node `v25.9.0` 实跑原版 `xGtsJason.compress_json / decompress_json`：132B JSON 压至 55B 往返完全相等，类型 `1/2/3` 实测分别输出线缆码 `16/17/15`，Base64 校验无 `=` | ✅ 成立 |
| §5 L59 Node `vm` 同时在沙箱顶层全局与 `window` 暴露 `WebSocket` 并补齐 `location.protocol/href` 与内存 `localStorage` 可无报错加载并实例化 `NDBCLIAPI.js` | `edb3b05` (HEAD) | 在 Node `v25.9.0` 按 §5 L59 精确 shim 在 `vm.createContext` 执行 `NDBCLIAPI.js`，成功导出 `NDBCLIAPI.NDBClientConnect` 与 `NDBCLIAPI.NDBClientTable` 并零报错完成 `new NDBCLIAPI.NDBClientConnect(...)` 实例化 | ✅ 成立 |
| §5 L68 / `TODO-2` `:3000` 静态 SPA 托管（`packages/web/dist` / `WEB_DIST_DIR`）与 `/docs/share` SPA `index.html` fallback 及跨模型边界一致性 | `edb3b05` (HEAD) | 核对 [change.md:67-74](/Users/chenxinghui/ndb/mock-server/eo-doc/changes/01-mock-server-v1/change.md#L67-L74) 与 [change.md:83-85](/Users/chenxinghui/ndb/mock-server/eo-doc/changes/01-mock-server-v1/change.md#L83-L85)：后端 Batch 1 `TODO-2` 明确承接静态目录与 fallback，前端 Batch 3 `TODO-5~7` 输出 `packages/web/dist` 并在 `Dockerfile` 打包，无跨批文件冲突或路由空洞 | ✅ 成立 |
| 粒度硬软标、双向 AC↔TODO 映射与状态前置条件 | `edb3b05` (HEAD) | `change.md` 共 `93` 行（≤ 700 硬上限）、`7` 条 TODO（软标 `3-7` 内）、`10` 条原子 AC 全覆盖无悬空、`status: confirmed`、`.eo-project.json` 有效 | ✅ 成立 |

## 已试攻击面清单（对抗审查记录）

1. **逐字符 Diff 隔离审计（`git diff eca25ec..edb3b05 -- change.md`）**：确认本轮仅改动 §5 L59、L60、L67-L68 及 Batch 1 `TODO-2`（L74）四处，未改动 §1 已钉决策、§2 AC、§3/§4 验收口径及其他 TODO。
2. **NDB `xGtsJason` 源码与运行态可执行反证（核销 `P0-3`）**：从仓外厂商归档提取原版 `xGtsJason` 函数，按 §5 L60 新写规范构造含 `[0, "key"]`（非 `0` 下标）及 `type 0/1/2/3/4` 全类型词条的离线 `login.b`，实测 Base64 3 字节对齐无 `=`、精确词表门控激活（132B→55B）、`type 1/2/3` 精确落到线缆码 `16/17/15` 且压缩解压无损还原 → 尝试推翻失败，确认 `P0-3` 闭环。
3. **Node `vm` 沙箱加载与客户端构造实测（核销 `P2-4`）**：按 §5 L59 精确 shim（顶层 + `window` 双暴露 `WebSocket`、`location.protocol/href`、`localStorage`）在 `vm` 加载 `NDBCLIAPI.js` 并实例化 `NDBClientConnect` → 零 `ReferenceError` / `TypeError`，确认 `P2-4` 闭环。
4. **跨模型 `:3000` 静态托管与 `/docs/share` 路由接缝推演（核销 `P1-6`）**：核查 Batch 1 尚未构建前端时 `:3000` 行为（优雅占位提示且不阻塞 `/admin-api/*`）、Batch 3 构建后访问 `/docs/share` 的 SPA fallback、以及 Docker 容器通过 `WEB_DIST_DIR` 指定产物目录的路径衔接 → 接缝完全闭合，未引入新跨批冲突，确认 `P1-6` 闭环。
5. **回归扫描 7 维度**：复核 AC-1~AC-10 与 TODO-1~TODO-7 双向映射、Batch 1 MVP 独立可验性、占位符扫描、粒度合规及 §6 风险信号 → 未检出新引入的 P0/P1/P2。
