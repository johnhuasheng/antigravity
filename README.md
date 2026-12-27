# 城市交通仿真工作区 · Antigravity

以 TrafficFlow Pro 为主项目，结合三维路网编辑、智能信号配时和多算法对照实验，提供开发模板与自动检查脚本。

[手机与电脑浏览](https://johnhuasheng.github.io/project-gallery/antigravity/) · [作品目录](https://johnhuasheng.github.io/project-gallery/)

## 从这里开始

- [交通仿真](https://github.com/johnhuasheng/antigravity/blob/main/projects/traffic-flow-pro/README.md)
- [使用手册](https://github.com/johnhuasheng/antigravity/blob/main/projects/traffic-flow-pro/docs/USER_MANUAL.md)
- [开发模板](https://github.com/johnhuasheng/antigravity/tree/main/templates)

手机可阅读说明并查看项目资料。完整功能需要在电脑上安装依赖或连接相应设备。

[MIT 许可](./LICENSE) · MIT 仅适用于 johnhuasheng 有权许可的原创程序代码。第三方代码、教程与示例、课程文档、数据、模型、硬件设计、字体和影音图片均保留各自权利及原许可。

---

## 原项目文档

# Antigravity 个人全能工作区 (`johnhuasheng/antigravity`)

这是我的日常 **Antigravity 综合工作台仓库**，集中管理应用开发项目、自动化脚本、技术调研笔记、数据样本与原型实验沙盒，并通过 `AGENTS.md`、`.agents/`、`.githooks/` 与 `.github/` 构建了一套带代码级安全护栏的 AI 协作体系。

> 快速上手请阅读：[`docs/notes/antigravity-usage-guide.md`](./docs/notes/antigravity-usage-guide.md)

---

## 目录导航地图

```text
.
├── AGENTS.md              # Antigravity 全局核心协作规则（语言、归档、Git/Push 确认、安全规范）
├── Makefile               # 快捷管理入口（make overview / make check / make hooks）
├── .agents/               # Antigravity 定制中心（专属 Skills、PreToolUse 安全钩子、云端自启动配置）
├── .github/               # GitHub 平台联动（Actions 自动巡检、云端灵感/任务 Issue 模板、PR 模板）
├── .githooks/             # 本地 Git 钩子（拦截根目录杂物、大文件、明文密钥及不规范 Commit 信息）
├── projects/              # 正式项目与独立应用（Web/AI/后端/工具，一项目一独立子目录）
├── scripts/               # 轻量级自动化脚本与单兵工具（按 python / shell / node 分类）
├── docs/                  # 知识库与文档中心（research 调研报告 / specs 技术方案 / notes 日常笔记）
├── data/                  # 数据分层管理（samples 轻量测试样本入库；raw 与 processed 默认忽略）
├── playground/            # 灵感沙盒与快速实验区（随时试错，成熟后升级至 projects 或 scripts）
├── templates/             # 新项目 README、Python/Shell 脚本、.env.example 与调研/方案标准模板
└── archive/               # 历史归档区（已完结或不再维护的旧项目与旧实验）
```

| 一级目录 | 适用场景举例 | 目录索引 |
| :--- | :--- | :--- |
| [`projects/`](./projects/) | 开发完整的 Web 应用、AI Agent、后端服务或可发布工具 | [查看项目列表](./projects/README.md) |
| [`scripts/`](./scripts/) | 编写批量数据处理、定时任务、文件转换、系统运维脚本 | [查看脚本清单](./scripts/README.md) |
| [`docs/`](./docs/) | 撰写深度技术调研、架构方案（PRD/Spec）、学习速查笔记 | [查看文档导航](./docs/README.md) |
| [`data/`](./data/) | 存放测试小样本（`samples/`）及本地待处理原始数据（`raw/`） | [查看数据规范](./data/README.md) |
| [`playground/`](./playground/) | 快速验证一段代码、API Demo 或临时想法（无包袱试错） | [查看沙盒说明](./playground/README.md) |
| [`templates/`](./templates/) | 启动新项目、新脚本或新报告时复用的标准起手模板 | [查看模板清单](./templates/README.md) |
| [`archive/`](./archive/) | 封存不再活跃但希望保留历史参考的旧内容 | [查看归档记录](./archive/README.md) |

---

## 核心协作与防护机制

1. **全程中文优先**：对话、文档、代码注释默认使用简体中文；Git 提交采用 `type(scope): 中文描述`（由 `.githooks/commit-msg` 自动校验）。
2. **根目录零杂物（双重拦截）**：`.agents/hooks/safety_guard.py` 与 `.githooks/pre-commit` 自动阻止在根目录创建或提交散落文件，还会拦截 >5MB 大文件与疑似硬编码密钥。
3. **提交与推送分离**：完成阶段性改动并验证后可在本地 `git commit`，但 **未经明确确认绝不自动执行 `git push`**；高危破坏性 Git 命令强制弹窗二次确认。
4. **四大内置专属技能**：已配置 `new-project`（新建项目/脚本归档）、`research-report`（调研与方案沉淀）、`workspace-tidy`（整洁巡检与归档）与 `github-inbox`（GitHub Issues 云端任务收集箱）。
