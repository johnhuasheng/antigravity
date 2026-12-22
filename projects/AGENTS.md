---
description: projects/ 目录下独立应用与工程项目的专项开发规则
---

# `projects/` 子目录开发规范

在 `projects/` 下创建或维护子项目时，除遵守根目录 `AGENTS.md` 外，还需遵守以下工程要求：

1. **目录与命名**：子项目统一采用英文小写短横线命名（`projects/<project-name>/`），目录名应简洁表达项目核心用途。
2. **完全自包含**：
   - 每个项目必须在自身目录内管理依赖（如 `package.json`、`pyproject.toml`、`requirements.txt`、`go.mod`）。
   - Python 项目优先在子项目目录内使用 `.venv` 或 `uv`；Node.js 项目在子项目目录内管理 `node_modules`。
   - 若项目需要环境变量，必须提供含中文注释说明的 `.env.example`。
3. **文档同步**：
   - 每个项目根目录必须包含基于 `../templates/project-readme.md` 编写的 `README.md`，准确记录启动方式与依赖要求。
   - 新增、重命名或归档项目时，同步更新 `projects/README.md` 中的项目索引表。
