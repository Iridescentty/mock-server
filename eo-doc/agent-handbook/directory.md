# 目录职责边界

| 路径 | 职责 | 入库 |
|------|------|------|
| `docs/` | 产品需求文档（`PRD.md`）与架构参考文档 | 是 |
| `.eo-project/` | 项目管理侧（`roadmap.md` / `backlog/` / `decisions/` / `lessons/`） | 是 |
| `eo-doc/` | 代码侧文档体系（`changes/` / `agent-handbook/` / `templates/`） | 是 |
| `tmp/eo/` | eo-* 技能临时工件与 HTML 视觉预览（可丢弃） | 否（已 gitignore） |
| 待补（源码目录） | 前后端工程初始化后补充 | 是 |

- 管理侧位置由 `.eo-project.json` 的 `project_root` 解析（默认 `<repo>/.eo-project`）
- 测试跑法：待补

**何时读**：新文件不知道放哪、或判断某内容该不该入库时。
