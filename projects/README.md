# 正式项目库 (`projects/`)

本目录存放具备完整结构、可长期迭代或独立运行的正式项目（如 Web 应用、AI 应用、后端服务、CLI 工具包等）。

## 目录规范

- **一项目一目录**：每个项目使用小写短横线命名（`kebab-case`），例如 `projects/habit-tracker/`。
- **依赖完全隔离**：每个子项目维护自己的依赖描述文件（如 `package.json`、`pyproject.toml`、`go.mod`），不在仓库根目录混装业务依赖。
- **文档必备**：新建项目时基于 [`../templates/project-readme.md`](../templates/project-readme.md) 创建 `README.md`，并在下方索引表中登记。

## 项目索引

| 项目目录 | 简介 | 技术栈 | 状态 | 创建日期 |
| :--- | :--- | :--- | :--- | :--- |
| [`traffic-flow-pro/`](./traffic-flow-pro/) | **TrafficFlow Pro** — 3D 智慧城市交通仿真、八大智能信号调度、道路规划编辑器与强化学习实验平台 | React + Three.js + FastAPI + SUMO + PyTorch/SB3 + Electron | 已完成 v1.0 | 2026-12-22 |
