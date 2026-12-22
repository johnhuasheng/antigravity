---
description: docs/ 目录下调研报告、技术方案与知识笔记的写作规则
---

# `docs/` 子目录写作规范

在 `docs/` 下撰写或更新文档时，请遵守以下规范：

1. **结论先行**：调研报告（`research/`）和技术方案（`specs/`）开头均应提供核心结论（TL;DR）或目标摘要，方便日后快速回顾。
2. **结构化表达**：善用 Markdown 对比表格、清单以及受支持的 Mermaid 图表（如 `flowchart`、`sequenceDiagram`、`stateDiagram-v2`、`erDiagram`）呈现复杂逻辑；Mermaid 节点文本若包含括号或特殊字符，务必使用双引号包裹（如 `A["节点 (说明)"]`）。
3. **文件命名**：
   - `docs/research/YYYY-MM-DD-<topic>.md`
   - `docs/specs/YYYY-MM-DD-<topic>.md`
   - `docs/notes/<topic>.md`
4. **可追溯性**：涉及外部事实、价格、版本特性或评测数据时，在文末附上参考链接与调研日期；重要文档完成后同步登记至 `docs/README.md`。
