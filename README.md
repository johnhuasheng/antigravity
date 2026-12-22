# Antigravity 个人全能工作区 (`johnhuasheng/antigravity`)

这是我的日常 **Antigravity 综合工作台仓库**，集中管理应用开发项目、自动化脚本、技术调研笔记、数据样本与原型实验沙盒，并通过 `AGENTS.md` 与 `.agents/` 定制了一套统一的 AI 协作规范。

---

## 目录导航地图

```text
.
├── AGENTS.md              # Antigravity 全局核心协作规则（语言、归档、Git/Push 确认、安全规范）
├── .agents/               # Antigravity 定制中心（按需激活的专属工作流技能 Skills）
├── projects/              # 正式项目与独立应用（Web/AI/后端/工具，一项目一独立子目录）
├── scripts/               # 轻量级自动化脚本与单兵工具（按 python / shell / node 分类）
├── docs/                  # 知识库与文档中心（research 调研报告 / specs 技术方案 / notes 日常笔记）
├── data/                  # 数据分层管理（samples 轻量测试样本入库；raw 与 processed 默认忽略）
├── playground/            # 灵感沙盒与快速实验区（随时试错，成熟后升级至 projects 或 scripts）
├── templates/             # 新项目 README、调研报告、技术设计文档标准模板
└── archive/               # 历史归档区（已完结或不再维护的旧项目与旧实验）
```

| 一级目录 | 适用场景举例 | 目录索引 |
| :--- | :--- | :--- |
| [`projects/`](./projects/) | 开发完整的 Web 应用、AI Agent、后端服务或可发布工具 | [查看项目列表](./projects/README.md) |
| [`scripts/`](./scripts/) | 编写批量数据处理、定时任务、文件转换、系统运维脚本 | [查看脚本清单](./scripts/README.md) |
| [`docs/`](./docs/) | 撰写深度技术调研、架构方案（PRD/Spec）、学习速查笔记 | [查看文档导航](./docs/README.md) |
| [`data/`](./data/) | 存放测试小样本（`samples/`）及本地待处理原始数据（`raw/`） | [查看数据规范](./data/README.md) |
| [`playground/`](./playground/) | 快速验证一段代码、API Demo 或临时想法（无包袱试错） | [查看沙盒说明](./playground/README.md) |
| [`templates/`](./templates/) | 启动新项目或新报告时复用的标准 Markdown 模板 | [查看模板清单](./templates/README.md) |
| [`archive/`](./archive/) | 封存不再活跃但希望保留历史参考的旧内容 | [查看归档记录](./archive/README.md) |

---

## 核心协作约定速览

1. **全程中文优先**：对话、文档、代码注释默认使用简体中文；Git 提交采用 `type(scope): 中文描述`（例如 `feat(projects): 新增任务看板应用`）。
2. **根目录零杂物**：严禁在根目录随意堆放业务代码、临时脚本或测试输出，一切文件按职责归入对应一级目录。
3. **提交与推送分离**：完成阶段性改动并验证后可在本地 `git commit`，但 **未经明确确认绝不自动执行 `git push`**。
4. **内置专属技能**：已配置 `new-project`（新建项目/脚本自动归档）、`research-report`（标准化调研报告）与 `workspace-tidy`（工作区整洁巡检）三大技能，直接用自然语言吩咐 Antigravity 即可自动触发。
