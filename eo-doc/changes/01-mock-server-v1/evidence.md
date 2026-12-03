# 交付证据：多协议接口设计与叠加代理联调平台一期完整实现

## 入口与环境

- **本机启动**：在仓库根目录执行 `npm install && npm run build && npm start`。启动后单进程监听三个端口：
  - `http://<主机>:3000/`：工作台
  - `http://<主机>:3000/docs/share`：只读接口文档
  - `http://<主机>:3000/admin-api/health`：三端口健康状态
  - `:3001`：HTTP 网关，默认上游 `https://fzquote4j.yjbtest.com`
  - `:3002`：NDB `ncloud` WebSocket 网关，默认上游 `ws://180.169.107.57:30110`
  - 数据默认写入 `./data/mock-server.sqlite`，可用 `DB_PATH` 改路径。
- **容器部署**：执行 `docker compose up -d --build`。端口沿用 `3000/3001/3002`，支持通过宿主机环境变量透传覆盖 `PUBLIC_HOST`、`PUBLIC_HTTP_PORT`、`PUBLIC_NDB_PORT`、`PUBLIC_HTTP_URL`、`PUBLIC_NDB_URL`、`HTTP_UPSTREAM_URL`、`NDB_UPSTREAM_URL`、`EOLINK_URL` 与凭证参数，数据保存在命名卷 `mock-server-data`，容器内路径为 `/app/data`。镜像自带 `HEALTHCHECK`，探测 `/admin-api/health`。
- **测试数据**：服务启动后执行 `node packages/web/test/e2e/seed.mjs http://127.0.0.1:3000`，会写入以下示例：
  - HTTP：`/block/limitList`（quote4j 包壳加条件规则），以及 `/quote/blockHot/v2/query`（分页包壳，当前激活异常场景）
  - NDB：`md.quote/day`（日 K 线加复权），以及 `getMarketSentimentInSemiFloatLayer`（`Trend` 与 `Today` 多子表）
  - 被上述接口引用的自定义 NDB 错误模板
- **当前状态**：自验用的临时服务（`DB_PATH=/tmp/ms-dev/db.sqlite`）、临时容器、命名卷和镜像都已销毁，验收时按上面的命令重新启动即可。无需账号。

## 过程证据

### 构建与测试（全仓库）

`npm test` 会先执行根目录的 `npm run build`（依次构建 shared、server、web），再运行各工作区的测试。结果如下：

| 工作区 | 结果 |
|--------|------|
| `@mock-server/server` | 30/30 通过 |
| `@mock-server/shared` | 6/6 通过 |
| `@mock-server/web` | 35/35 通过 |

`@mock-server/web` 的 35 项测试覆盖：

- 表格剪贴板粘贴、空尾格边界、按 Key 新建字段、删除字段与多 `CUSTOM_DATA` 场景字段结构实时同步对齐
- 包壳冲突二选一固定支持切换为 `无包壳`（`none`）并完整保留粘贴 JSON 根节点结构
- 必填校验时异常场景优先返回 400 的提示判定
- 场景增删与回退、规则排序、错误表单切换非延迟动作自动归零残留 `delayMs`
- 只读文档页自定义包壳响应示例组装、HTTP/NDB 异常场景与条件触发规则汇总、`table.query(...)` 四端调用示例与非空 `features` 匹配说明
- NDB 复权前置校验、列类型校验、`msg_code` 校验、条件规则及 `features.params` 高危正则拦截
- 抓包分类、SSE 重连 `mergeLogs` 去重补拉与 1000 条上限、`Cmd/Ctrl+S` 快捷键、主题解析
- 对外联调地址与映射端口（`gatewayAddresses` / `gatewayPorts`）、API 客户端与 `docker-compose.yml` 环境变量透传校验
- 构建产物的设计 Token 审计：字体、具名色值、`tabular-nums`、无渐变、`12/8/6px` 圆角

### 无头浏览器实测（本机 Chrome 通过 CDP 驱动，脚本 `packages/web/test/e2e/audit.mjs`）

- **测试矩阵**：页面 `:3000` 和 `/docs/share` × 宽度 `1280/768/375px` × 亮色/暗色，共 12 组，全部通过：
  - 所有组均满足 `scrollWidth <= clientWidth`，没有横向溢出。
  - 计算样式：正文为 `"Instrument Sans", "Noto Sans SC"`，标题为 `"Bricolage Grotesque"`，代码与数值为 `"IBM Plex Mono"`。所有 `td` 都启用了 `tabular-nums`。
  - 没有渐变背景，也没有使用 Inter、Roboto 或 Space Grotesk。
  - 岛式面板、内卡片、按钮的圆角分别为 `12px`、`8px`、`6px`。
  - 亮色 `--paper-canvas`、`--indigo` 为 `#f6f8fb`、`#3730a3`；暗色为 `#0e121b`、`#6366f1`。
- **交互走查**：21 项全部通过，控制台报错为 0。原始结果见 [shots/audit-report.json](shots/audit-report.json)，覆盖：
  - 顶栏复制网关地址
  - 分组筛选、检索与批量启停
  - 异常激活场景以橙红色高亮
  - 编辑表格后右侧 JSON 实时更新
  - 一键生成行情数据
  - 粘贴 JSON 反解析为表格，并弹出包壳冲突二选一窗口（含自定义 `payload.items` 包壳下粘贴 `quote4j` JSON 固定切换为 `无包壳` 保留完整根结构）
  - 开启必填校验后切到异常场景，提示缺参请求会优先返回 400
  - HTTP 编辑器的三个页签
  - `Ctrl+S` 保存
  - HTTP 在线试调
  - NDB 线缆透镜：删除 `Close` 列后，复权前置校验拦截保存
  - NDB 多子表与三个页签
  - 底部 SSE 抓包台（可折叠）实时收到 `:3001` 请求
  - 错误模板被引用时，可解绑为内联副本后删除
  - Eolink 直传 OpenAPI 的预览与导入
  - 系统设置：Token 输入框为密码框，可开关“忽略证书错误”与“模拟 NDB 登录失败”；导入导出弹窗
  - 明暗主题切换
  - 只读页完整渲染 HTTP/NDB 异常场景与触发规则表、NDB 四端 `table.query(...)` 调用示例及非空匹配特征说明
  - 只读页没有编辑入口，在线试调经 `:3000` 内部转发

截图如下：

| 场景 | 亮色 | 暗色 |
|------|------|------|
| 工作台 1280px | ![](shots/3-workbench-1280-light.png) | ![](shots/3-workbench-1280-dark.png) |
| 工作台 768px | ![](shots/3-workbench-768-light.png) | ![](shots/3-workbench-768-dark.png) |
| 工作台 375px | ![](shots/3-workbench-375-light.png) | ![](shots/3-workbench-375-dark.png) |
| 只读文档 1280px | ![](shots/3-share-1280-light.png) | ![](shots/3-share-1280-dark.png) |
| 只读文档 768px | ![](shots/3-share-768-light.png) | ![](shots/3-share-768-dark.png) |
| 只读文档 375px | ![](shots/3-share-375-light.png) | ![](shots/3-share-375-dark.png) |

流程截图：

- [包壳冲突弹窗](shots/3-flow-envelope-conflict-1280-light.png)
- [NDB 多子表与抓包台](shots/3-flow-ndb-multi-1280-light.png)
- [模板库](shots/3-templates-1280-light.png)
- [系统设置与导入导出](shots/3-settings-transfer-1280-light.png)
- [只读页试调](shots/3-share-trial-1280-light.png)

### Docker 构建与容器健康检查

- `docker build -t mock-server:audit .` 构建成功。镜像分两阶段：`node:24-slim` 构建阶段执行 `npm ci`、`npm run build` 和 `npm prune --omit=dev`；运行阶段基于 `node:24-slim`，以 `node` 用户运行。
- 临时容器启动命令：`docker run -p 13000:3000 -p 13001:3001 -p 13002:3002 -v ms-audit-data:/app/data`。从宿主机探测：
  - `GET :13000/admin-api/health` 返回 `{"status":"ok","ports":{"admin":3000,"http":3001,"ndb":3002}}`
  - `GET :13000/` 返回工作台 HTML
  - `GET :13000/docs/share` 返回 `200`
  - `GET :13001/admin-api/health` 被透传到真实上游，返回上游的 `404`。这说明 `:3001` 上的同名 `/admin-api/*` 路径与 `:3000` 管理端互不干扰。
  - `GET :13002/` 返回 `{"status":"ok","protocol":"ncloud",...}`
- 在容器内执行 `docker exec` 探测：
  - `:3000/admin-api/health` 返回 `200`，`:3000/` 返回 `200`，`:3002/` 返回 `200`
  - 带自环头请求 `:3001` 返回 `508`
  - 用 `ncloud` 子协议连接 WebSocket，握手成功
  - `docker inspect` 显示状态为 `healthy`，`ExposedPorts` 为 `3000/3001/3002`，`Volumes` 为 `/app/data`
- 持久化验证：先通过 API 新建分组“持久化校验组”，再执行 `docker rm -f` 并挂载同一个卷重建容器，分组仍然存在。`/app/data` 下有 `mock-server.sqlite`，以及 WAL 产生的 `-wal` 和 `-shm` 文件。
- `docker compose config --quiet` 校验通过。
- 验证结束后已执行 `docker rm -f ms-audit`、`docker volume rm ms-audit-data` 和 `docker image rm mock-server:audit`。

## 怎么验

- **AC-1**：容器探测已覆盖 `:3000` 工作台与健康接口、`:3001` 同名路径隔离与 `508`、`:3002` 的 HTTP 说明接口与 `ncloud` 握手。CORS 反射、录制防自环与无子协议握手由 `packages/server/test/*.test.ts` 覆盖，30 项全部通过。
- **AC-2 至 AC-8**：全仓 `npm test` 共 71 项全部通过，前端多自定义数据场景 `schema` 实时对齐、包壳冲突切换 `无包壳` 保留完整根结构、SSE 重连补拉与单调序号 `seq` 全序合并、`features.params` 正则拦截均已在单测与交互走查中走通。
- **AC-9**：复现方法：先 `npm run build && npm start`，再执行 `node packages/web/test/e2e/seed.mjs`，然后执行 `node packages/web/test/e2e/audit.mjs http://127.0.0.1:3000 <输出目录>`。脚本会打印 12 组视口/主题矩阵与 21 项交互结果，任何失败都会以非零退出码结束。
- **AC-10**：执行 `docker compose up -d --build`，再执行 `curl :3000/admin-api/health`。之后执行 `docker compose down` 再执行 `up`，此前写入的数据仍在。
- 本 change 没有人工验收项，因此不生成 `acceptance.md`。
- 实施中有几处超出原 TODO 文件清单的补充，供审查时留意：
  - 新增 `.dockerignore`，避免宿主机 `node_modules` 和 `dist` 进入构建上下文。
  - 提交 `package-lock.json`，供 Docker 中执行 `npm ci` 时锁定版本。
  - 新增 `packages/web/test/e2e/{seed,audit}.mjs`，作为浏览器实测脚本，不纳入 `npm test`。
