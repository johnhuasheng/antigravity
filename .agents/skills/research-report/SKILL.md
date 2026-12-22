---
name: research-report
description: >-
  当用户要求进行技术调研、工具或框架对比、撰写技术设计方案（PRD/Spec）或整理知识笔记并保存到仓库时使用此技能。
  负责按仓库模板与命名规范在 docs/ 对应子目录下生成结构化中文文档并同步更新文档索引。
---

# 调研报告与技术文档沉淀工作流 (`research-report`)

当用户需要把调研结果、架构设计、实施计划或学习笔记沉淀到仓库中时，按以下步骤执行：

## 1. 选择分类子目录与模板

| 文档类型 | 存放路径与命名规范 | 标准模板 |
| :--- | :--- | :--- |
| 技术调研 / 选型对比 / 资料分析 | `docs/research/YYYY-MM-DD-<topic>.md` | [`../../../templates/research-report.md`](../../../templates/research-report.md) |
| 需求文档（PRD）/ 架构方案 / 开发计划 | `docs/specs/YYYY-MM-DD-<topic>.md` | [`../../../templates/tech-spec.md`](../../../templates/tech-spec.md) |
| 日常笔记 / 速查表（Cheatsheet） | `docs/notes/<topic>.md` | 自由结构，突出重点与可检索性 |

> `<topic>` 建议使用简洁的英文 `kebab-case`（如 `2026-12-22-vector-db-comparison.md`），文档正文标题与内容使用简体中文。

## 2. 撰写质量要求

1. **结论先行**：开头必须在「核心结论（TL;DR）」或「目标与非目标」中直奔主题。
2. **可视化对比**：多方案对比优先使用 Markdown 表格；架构或流程优先配 Mermaid 图表（含括号或特殊符号的节点标签请加双引号，例如 `A["API 网关 (入口)"]`）。
3. **来源可查**：涉及外部评测、文档或客观数据时，在文末「参考资料」列出链接与调研日期。

## 3. 更新文档索引与提交

1. 若为重要的调研报告或技术设计方案，将其同步登记到 [`../../../docs/README.md`](../../../docs/README.md) 的「重点文档索引」表格中（若存在 `_暂无文档_` 占位行则一并替换）。
2. 按 `docs(<sub-type>): 中文描述` 格式在本地完成 `git commit`，并询问用户是否需要推送至远程 GitHub。
