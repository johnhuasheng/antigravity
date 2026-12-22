# Antigravity 个人工作区高效使用指南

本文档汇总在 `johnhuasheng/antigravity` 仓库中与 Antigravity 协作的最佳实践、常用自然语言指令以及内置工程护栏说明。

---

## 1. 日常高频口令速查

在这个仓库中，你不需要手动建文件夹或纠结放哪，直接用自然语言吩咐即可自动触发 `.agents/skills/` 中的专属技能：

| 你想做的事 | 直接这样对 Antigravity 说 | 自动触发机制与归档位置 |
| :--- | :--- | :--- |
| **开发完整应用** | 「帮我新建一个个人订阅管理 Web 应用，用 React...」 | 触发 `new-project` → 创建 `projects/<name>/` + 独立依赖 + 登记索引 |
| **写实用小脚本** | 「写个 Python 脚本批量压缩图片并输出统计」 | 触发 `new-project` → 套用脚本模板存入 `scripts/python/` + 登记索引 |
| **做技术调研** | 「调研一下主流开源定时任务方案，写篇对比报告存起来」 | 触发 `research-report` → 生成 `docs/research/YYYY-MM-DD-*.md` |
| **快速试个小想法** | 「在沙盒里帮我试一下这段正则 / 某个 API 返回格式」 | 归入 `playground/YYYY-MM-DD-<topic>/`，不污染正式目录 |
| **云端灵感待办箱** | 「把这个想法先记到仓库 Issue 待办里」/「看看有哪些待办 Issue」 | 触发 `github-inbox` → 通过 `gh issue` 读写 GitHub Issues |
| **整理与归档仓库** | 「帮我巡检一下仓库整洁度，把上个月的沙盒实验归档」 | 触发 `workspace-tidy` → 运行巡检脚本并归档至 `archive/` |

---

## 2. 推荐搭配的 Antigravity 斜杠命令

- **`/plan`**：遇到架构较复杂的新项目（`projects/`）时使用，先对齐分步设计方案（也可沉淀到 `docs/specs/`）再开始写代码。
- **`/goal`**：适合耗时较长、需要反复跑测试和深度打磨的任务，让 Agent 彻底达成目标后再停下。
- **`/schedule`**：配合 `scripts/` 或 `github-inbox` 设置周期性任务（例如每周自动整理报告或巡检数据）。
- **`/browser`**：开发前端页面、预览本地服务或调研需要网页交互的公开站点时使用。
- **`/learn`**：当你纠正了某个特定习惯或跑通了一套新流程，希望固化成新的工作区技能时使用。

---

## 3. 内置的三道自动化安全防线

为了保证这个长期仓库用久了依然像第一天一样干净安全，仓库已配置多层自动防护：

1. **Agent 实时拦截钩子（`.agents/hooks.json`）**：
   - 若 Agent 试图在仓库根目录直接新建未授权的杂项文件，钩子会在写入前直接拒绝并提示正确子目录。
   - 若遇到 `git push --force`、`git reset --hard`、`git clean -f` 等破坏性命令，强制弹窗要求你手动授权。
2. **本地 Git 提交钩子（`.githooks/`，每次云端环境启动自动激活）**：
   - `pre-commit`：自动拦截根目录未归类文件、超过 5MB 的大文件、真实 `.env`/私钥文件以及疑似硬编码的 API Key / Token。
   - `commit-msg`：强制校验 `type(scope): 中文说明` 提交格式，保证 Git 历史清爽可读。
3. **GitHub Actions 云端巡检（`.github/workflows/workspace-check.yml`）**：
   - 每次推送到 GitHub 或提 PR 时，自动运行 `make check` 校验目录结构及所有 Shell / Python / JSON 语法。

---

## 4. 本地常用快捷命令 (`Makefile`)

- `make overview`：一眼查看当前仓库已有多少个项目、脚本、文档、沙盒实验以及 Git 状态。
- `make check`：手动运行完整的仓库整洁度与脚本语法巡检。
- `make hooks`：在本地新克隆的机器上一键激活 `.githooks`。
