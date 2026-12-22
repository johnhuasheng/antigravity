---
description: johnhuasheng/antigravity 个人综合工作区全局核心规则（语言、目录归档、Git 提交与推送确认、安全底线）
---

# Antigravity 全局工作区规则 (`AGENTS.md`)

本仓库（`johnhuasheng/antigravity`）是用户的长期主力工作区，统一承载应用项目开发、自动化脚本、技术调研文档、数据处理与原型实验。所有在此仓库中运行的 Agent 必须严格遵守以下规范。

---

## 1. 语言与沟通规范

- **默认语言**：与用户对话、撰写 Markdown 文档、编写代码注释及输出总结时，全程默认使用 **简体中文**。
- **术语保留**：编程语言关键字、API 名称、框架/库专有名词及代码标识符（变量名、函数名、类名、文件名）保持规范英文命名。
- **沟通风格**：直接、清晰、结论先行；面对需求不明确或存在多种架构取舍的任务，先简要列出选项向用户确认，再开始大规模编码。

---

## 2. 目录边界与文件归档铁律

**严禁在仓库根目录随意创建或遗留业务代码、测试脚本、临时数据、日志或散落文档。** 根目录仅允许存放全局工程配置文件（`README.md`、`AGENTS.md`、`Makefile`、`.gitignore`、`.gitattributes`、`.editorconfig`）、平台与钩子配置目录（`.agents/`、`.github/`、`.githooks/`）以及下列一级业务目录。

新建任何内容时，必须按以下职责自动归位：

| 目标目录 | 归档标准 | 配套动作 |
| :--- | :--- | :--- |
| `projects/<project-name>/` | 独立应用、多文件工程、长期维护项目（Web/AI/后端/工具包） | 使用 `kebab-case` 建独立子目录；参考 `templates/project-readme.md` 创建 `README.md`，并更新 `projects/README.md` 索引表 |
| `scripts/<lang>/` | 单文件或轻量级自动化脚本、数据处理小工具（`python/`、`shell/`、`node/`） | 在脚本顶部写明中文用途与运行示例，并更新 `scripts/README.md` 索引表 |
| `docs/research/` | 技术调研、工具选型对比、资料/行业分析报告 | 命名为 `YYYY-MM-DD-<topic>.md`，参考 `templates/research-report.md` |
| `docs/specs/` | 需求说明（PRD）、系统架构设计、实施计划 | 命名为 `YYYY-MM-DD-<topic>.md`，参考 `templates/tech-spec.md` |
| `docs/notes/` | 日常学习笔记、命令速查表、备忘录 | 命名为 `<topic>.md`，结构清晰即可 |
| `data/` | 跨任务数据集与样本文件 | 原始/大文件放 `data/raw/`，输出产物放 `data/processed/`（均不入库）；< 1MB 的脱敏测试样本放 `data/samples/` |
| `playground/YYYY-MM-DD-<topic>/` | 临时灵感验证、API 试调、一次性 Demo | 按日期+主题建子文件夹；验证成熟后可升级至 `projects/` 或 `scripts/` |
| `archive/YYYY-MM-<name>/` | 已完结或不再维护、但需保留历史记录的旧项目/旧实验 | 归档前清理构建缓存（如 `node_modules/`、`.venv/`），并在 `archive/README.md` 登记 |

---

## 3. Git 提交与 GitHub 推送规范

1. **Commit Message 格式**：
   采用 **规范英文前缀 + 简体中文描述**：`type(scope): 中文简明说明`
   - 常用 `type`：
     - `feat`：新增项目、功能或脚本
     - `fix`：修复 Bug 或脚本异常
     - `docs`：新增或更新调研报告、设计文档、笔记、README
     - `refactor`：代码重构（不改变外部行为）
     - `test`：新增或修正测试
     - `chore`：目录整理、归档、依赖或工作区配置更新
   - 示例：`feat(projects): 初始化个人书签管理应用`、`docs(research): 新增主流定时任务方案对比`、`chore(archive): 归档早期 API 测试沙盒`。

2. **本地提交与远程推送分离（严格执行）**：
   - 完成一个逻辑完整、验证通过的改动后，**可以在本地执行 `git commit`** 保存进度（注意先用 `git status` / `git diff` 检查是否有误加的临时文件或敏感信息）。
   - **严禁未经用户明确确认自动执行 `git push`**！完成本地提交后，向用户汇报本次 commit 的变更摘要，并询问是否需要推送至远程 GitHub。
   - **严禁擅自执行破坏性 Git 命令**（如 `git push --force`、`git reset --hard`、`git clean -fd`），确有需要必须先获得用户明确授权。

---

## 4. 工程质量与安全底线

- **密钥与隐私保护**：绝不在源码、脚本或 Markdown 中硬编码 API Key、Access Token、密码或私钥。所有敏感配置统一走环境变量或 `.env`（仓库内仅允许提交脱敏的 `.env.example`）。
- **依赖严格隔离**：禁止在仓库根目录创建业务项目的 `package.json`、`node_modules/` 或 Python `.venv/`；每个 `projects/<project-name>/` 必须在自身子目录内独立管理依赖与虚拟环境。
- **交付前验证**：编写代码或脚本后，主动运行语法检查、单元测试或最小化运行验证，确保不交付无法运行的代码。
