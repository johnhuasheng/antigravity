# Antigravity 工作区定制中心 (`.agents/`)

本目录存放针对 `johnhuasheng/antigravity` 仓库定制的 Antigravity 扩展能力。Antigravity 启动会话时会自动发现并按需加载这里的配置。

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

## 日后如何继续扩展？

- **新增技能**：在 `.agents/skills/<skill-name>/SKILL.md` 创建带 `name` 与 `description` YAML Frontmatter 的说明文件（也可以直接在对话中使用 `/learn` 让 Antigravity 总结沉淀新技能）。
- **新增生命周期钩子或 MCP**：可按需在本目录或项目配置中添加 `hooks.json` 或 `mcp_config.json`。
