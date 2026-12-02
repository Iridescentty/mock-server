# DESIGN.md — mock-server 设计系统

> 本文件是项目设计真相源。任何视觉/UI 决策前先读它；偏离需用户批准并记入 Decisions Log。

## Product Context
- 产品：证券行情与中台业务多协议（HTTP + NDB `ncloud` WebSocket）接口设计、行情造数与叠加代理联调平台 ｜ 用户：服务端、H5 前端、iOS/Android/Harmony 客户端研发与测试 ｜ 类型：专业研发工具 Web 工作台（Utilitarian）
- Memorable thing：双协议同屏秒级掌控——像专业行情终端与现代 API IDE 的结合体，真服透传与本地 Mock 一眼分明，表格改数即刻生效。

## Aesthetic Direction
- 方向名：「Daylight IDE · 清爽精密工程室」；装饰级别：克制（零浮夸 Hero、零渐变背景、零多余阴影装饰）；情绪：清爽、精密、从容
- 参考：Linear（亮色岛式工作区骨架）+ Airtable（呼吸感多维表格）+ VS Code / Proxyman（双栏线缆对照与底部抓包 Dock）

## Typography
| 角色 | 字体 | 理由 |
|------|------|------|
| Display | `"Bricolage Grotesque"`, `"Noto Sans SC"`, sans-serif | 模块标题与眉标具现代编辑室辨识度，中和底层二进制协议的枯燥感 |
| Body | `"Instrument Sans"`, `"Noto Sans SC"`, sans-serif | 中西混排字怀开阔、长时间盯屏阅读舒适，彻底避开 Inter/Roboto 默认感 |
| Code/Data | `"IBM Plex Mono"`, monospace | 路径、NDB 类型码（`x2!` / `dd` / `g2.246`）、证券代码与行情数值清晰锐利 |
- 加载策略：Google Fonts `<link>` 加载 + 系统无衬线/等宽栈兜底；字号阶梯：`12 / 14 / 16（正文基准）/ 20 / 24 / 28px`；正文行高 `1.5`、标题 `1.2`
- 硬性排印纪律：所有证券代码、价格、涨跌幅、延迟毫秒数、行号与线缆帧数值一律开启 `font-variant-numeric: tabular-nums`；禁用伪粗体与 `Inter / Roboto / Space Grotesk`

## Color
- 策略：微靛冷调纸白亮色默认 + 表面分层抬升暗色双模；单一皇家靛蓝实心主色（禁紫蓝渐变）+ 颜色与形态/图标/文字前缀双编码柔和语义胶囊
- 具名基础与表面色（Light 默认）：
  - `Paper Slate`（画布底 `#F6F8FB` / 主面板纸面 `#FFFFFF` / 次级填充 `#EEF2F8` / 悬停 `#E5ECF6` / 边框 `#DCE4F0`）
  - `Ink Slate`（主文本 `#141C2B` / 次级文本 `#4A5568` / 弱化说明 `#64748B`，正文对比度均 `>= 4.5:1`）
  - `Royal Indigo`（主交互实心色 `#3730A3`，悬停 `#4338CA`，浅底强调 `#EEF2FF`）
- 具名双编码语义色（必须搭配 SVG 图标 + 明确字标如 `[MOCK]` / `[PROXY]` / `[COND]` / `[ERR]`，严禁仅靠红绿区分）：
  - `Ochre Studio`（本地 Mock 拦截命中：字 `#B45309` / 底 `#FEF3C7` / 边 `#FCD34D`）
  - `Teal Upstream`（线上真服透明透传：字 `#0F766E` / 底 `#CCFBF1` / 边 `#5EEAD4`）
  - `Rose Fault`（错误回包注入与校验拦截：字 `#BE123C` / 底 `#FFE4E6` / 边 `#FDA4AF`）
  - `Emerald Link`（网关在线连通：字 `#047857` / 底 `#D1FAE5`）；证券行情涨跌展示辅以显式 `+` / `-` 符号
- 暗色模式（Dark 映射）：禁用纯黑 `#000000`，按海拔越浮越亮（底 `#0E121B` → 面板 `#151B28` → 抬升块 `#1C2434` → 边框 `#2A364D`），主文本 `#E6ECF5`，主色去饱和为 `#6366F1`，语义胶囊采用 `15%` 透明底配高明度文字（`#FBBF24` / `#2DD4BF` / `#FB7185`）

## Spacing & Layout
- 基准：`8px`（辅以 `4px` 半步微调）；刻度：`4 / 8 / 12 / 16 / 24 / 32 / 48px`（禁刻度外魔法数）；密度：舒适编辑室呼吸感（单元格内边距 `10px 12px`，面板间距 `12px`）
- 桌面骨架：全视口岛式三栏 IDE 布局——顶部紧凑双网关态势与导航栏（`52px`）+ 左侧分组检索树（`264px`）+ 中部并排双栏透镜（左：人类可读多维表格与秒建/造数条；右：实时 JSON / NDB 偏移差分线缆预览）+ 底部可折叠实时抓包与一键录制 Dock；`<1024px` 侧栏转抽屉、双栏上下堆叠，宽表局部 `overflow-x: auto`，`body` 零横向滚动
- 圆角分级（严格外大内小嵌套）：外层工作面板与弹窗 `12px`、内部工具卡/代码块/分组容器 `8px`、按钮/输入框/语义胶囊 `6px`

## Motion
- 策略：极度克制，仅用于抽屉/抓包 Dock 折叠、场景切换与录制反馈，禁全体入场堆砌与 hover 放大
- 缓动与时长：`cubic-bezier(0.16, 1, 0.3, 1)` 或 `ease-out`；微交互 `120ms`、面板/抽屉过渡 `200ms`、状态提示 `280ms`；严格遵循 `prefers-reduced-motion: reduce`

## Decisions Log
| 日期 | 决策 | 理由 |
|------|------|------|
| 2026-12-02 | 初始系统确立：采用 A×B 四维杂交（「Daylight IDE」）——布局取变体 A（三栏 IDE + 表格/线缆双栏透镜 + 底部抓包 Dock），配色、字体、呼吸密度与 `12/8/6px` 圆角全部取变体 B | 兼顾变体 A 同屏掌控「可读表格 + 底层线缆帧 + 实时抓包」的最高联调效率与变体 B 微冷纸白亮色编辑室的低压迫呼吸感；淘汰纯暗黑 0px 硬边网格（A 配色/密度）、非常驻线缆抓包抽屉（B 布局）及挤压建表宽度的工业钨钢对称双轨（C） |
