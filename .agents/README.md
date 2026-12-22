# Antigravity 工作区定制中心 (`.agents/`)

本目录存放针对 `johnhuasheng/antigravity` 仓库定制的 Antigravity 扩展能力。每次在此仓库开启会话时，Antigravity 都会自动发现并启用这些配置。

## 当前已配置的定制项

### 1. 层级化规则 (`AGENTS.md`)

- [`../AGENTS.md`](../AGENTS.md)：全局常驻规则（中文协作、根目录零杂物、文件归档铁律、Git Commit 格式及 Push 确认机制）。
- 子目录专项规则：[`../projects/AGENTS.md`](../projects/AGENTS.md)、[`../scripts/AGENTS.md`](../scripts/AGENTS.md)、[`../docs/AGENTS.md`](../docs/AGENTS.md)、[`../playground/AGENTS.md`](../playground/AGENTS.md)。

### 2. 工作区专属技能 (`.agents/skills/`)

采用渐进式按需加载（Progressive Disclosure），平时不占用上下文，当你的指令匹配场景时自动激活：

| 技能名称 | 触发场景举例 | 路径 |
| :--- | :--- | :--- |
| `new-project` | 「帮我新建一个 XX 项目 / 写个 XX 脚本 / 开个实验测试一下」 | [`skills/new-project/SKILL.md`](./skills/new-project/SKILL.md) |
| `research-report` | 「帮我调研一下 XX 并写篇报告存到仓库里 / 写个技术方案」 | [`skills/research-report/SKILL.md`](./skills/research-report/SKILL.md) |
| `workspace-tidy` | 「帮我检查/整理一下仓库 / 把旧实验归档」 | [`skills/workspace-tidy/SKILL.md`](./skills/workspace-tidy/SKILL.md) |
| `github-inbox` | 「看看仓库待办 Issue / 把这个想法记到待办里 / 把 Issue #1 做了」 | [`skills/github-inbox/SKILL.md`](./skills/github-inbox/SKILL.md) |

### 3. 生命周期安全钩子 (`hooks.json`)

- 配置文件：[`hooks.json`](./hooks.json) → 调用 [`hooks/safety_guard.py`](./hooks/safety_guard.py)
- 作用：在 `PreToolUse` 阶段自动拦截「在仓库根目录违规新建杂物文件」的行为，并对 `git push --force`、`git reset --hard`、`git clean -f` 等破坏性命令强制要求用户确认。

### 4. 云端环境自启动 (`environment.json`)

- 配置文件：[`environment.json`](./environment.json)
- 作用：每次新建远程会话环境时，自动执行 `git config core.hooksPath .githooks` 激活本地 Git 提交校验钩子，并确保所有维护脚本具备可执行权限。

## 日后如何继续扩展？

- **新增技能**：在 `.agents/skills/<skill-name>/SKILL.md` 创建带 `name` 与 `description` YAML Frontmatter 的说明文件（也可在对话中使用 `/learn` 自动提炼保存）。
- **新增插件或 MCP**：可按需在工作区或全局配置中接入自定义插件与 MCP Server。
