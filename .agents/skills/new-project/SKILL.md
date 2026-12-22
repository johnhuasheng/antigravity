---
name: new-project
description: >-
  当用户要求在本仓库中新建项目、开发新应用、编写新的可复用自动化脚本或开启新的沙盒实验时使用此技能。
  负责判定归属目录（projects/、scripts/ 或 playground/）、基于标准模板初始化目录结构并同步更新索引表。
---

# 新建项目与脚本标准化工作流 (`new-project`)

当用户提出「帮我新建一个项目」「写个应用」「写个自动化脚本」或「做个小实验」时，按以下步骤执行：

## 1. 判定归属目录

根据任务规模与生命周期选择唯一目标目录（切勿在仓库根目录直接新建文件）：

- **正式项目 (`projects/<project-name>/`)**：多文件工程、Web/AI 应用、后端服务或计划持续维护的工具。`<project-name>` 统一使用英文小写短横线（`kebab-case`）。
- **轻量脚本 (`scripts/<lang>/`)**：单文件即可完成的自动化任务或命令行小工具，按语言归入 `scripts/python/`、`scripts/shell/` 或 `scripts/node/`。
- **沙盒实验 (`playground/YYYY-MM-DD-<topic>/`)**：一次性概念验证、第三方 API 试调或临时代码测试。

## 2. 初始化结构与文档

- **若为 `projects/<project-name>/`**：
  1. 读取仓库模板 [`../../../templates/project-readme.md`](../../../templates/project-readme.md)，生成该项目的 `README.md`（使用简体中文填写简介、技术栈与启动步骤）。
  2. 在该子项目目录内部初始化独立的依赖配置文件（如 `package.json`、`pyproject.toml` 等），切勿污染仓库根目录。
  3. 如涉及密钥或环境配置，参考 [`../../../templates/env.example`](../../../templates/env.example) 创建带中文注释的 `.env.example`。
- **若为 `scripts/<lang>/`**：
  1. 优先参考标准起手模板 [`../../../templates/python-script.py`](../../../templates/python-script.py) 或 [`../../../templates/shell-script.sh`](../../../templates/shell-script.sh)，在脚本头部写明中文用途、依赖要求与运行示例命令。
  2. 若需要测试小样本数据，存放在 `data/samples/`；原始大文件或输出文件指向 `data/raw/` 或 `data/processed/`。

## 3. 同步登记目录索引

- 新建正式项目后，编辑 [`../../../projects/README.md`](../../../projects/README.md) 的「项目索引」表格，新增一行记录（若表中仍有 `_暂无项目_` 占位行，将其替换为真实记录）。
- 新建可复用脚本后，编辑 [`../../../scripts/README.md`](../../../scripts/README.md) 的「脚本登记表」，新增一行记录（并移除 `_暂无脚本_` 占位行）。

## 4. 验证与本地提交

1. 运行语法检查、构建或最小化测试命令，确保初始化的代码/脚本可正常执行。
2. 使用 `git status` 确认无多余临时文件后，按 `feat(<scope>): 中文描述` 格式完成本地 `git commit`，随后询问用户是否需要 `git push` 到 GitHub。
