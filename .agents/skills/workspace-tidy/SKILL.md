---
name: workspace-tidy
description: >-
  当用户要求检查仓库整洁度、整理散落文件、清理 playground 沙盒或归档旧项目时使用此技能。
  通过内置巡检脚本扫描根目录违规杂物、缺失 README 的子项目与大文件风险，并执行规范化归档。
---

# 工作区整洁巡检与归档工作流 (`workspace-tidy`)

当用户提出「整理一下仓库」「检查一下目录规不规范」或「把 XX 旧项目/实验归档」时，按以下步骤执行：

## 1. 运行自动化巡检脚本

在仓库根目录执行巡检脚本 [`./scripts/check_workspace.sh`](./scripts/check_workspace.sh)：

```bash
bash .agents/skills/workspace-tidy/scripts/check_workspace.sh
```

脚本会自动检查：
- 仓库根目录是否存在规定以外的散落文件或未归类目录；
- `projects/` 下的每个子项目是否都具备 `README.md`；
- 工作区中是否存在超过 5MB 且未被忽略的大文件，或疑似未受保护的敏感文件；
- `playground/` 下积压的沙盒实验列表。

## 2. 整理与归档操作准则

1. **搬移根目录杂物**：发现根目录存在散落脚本、文档或数据时，先向用户说明拟迁移的目标路径（如 `scripts/`、`docs/notes/`、`playground/`），确认或按明确归属执行 `git mv`。
2. **沙盒流转与旧项目归档**：
   - 升级：将成熟的 `playground/` 实验迁移至 `projects/<name>/` 或 `scripts/<lang>/`，补齐 `README.md` 并更新索引。
   - 归档：将退役内容移入 `archive/YYYY-MM-<name>/`；**移动前先清理其中的 `node_modules/`、`.venv/`、`dist/`、`target/` 等构建缓存**。
   - 同步索引：更新原目录（如 `projects/README.md`）与 [`../../../archive/README.md`](../../../archive/README.md) 中的登记表。
   - 删除：涉及彻底删除非临时缓存的用户代码或文档前，必须先征得用户确认。

## 3. 复检与提交

再次运行 `bash .agents/skills/workspace-tidy/scripts/check_workspace.sh` 确认所有告警清零，使用 `chore(workspace): 中文整理说明` 在本地 `git commit`，随后询问用户是否推送至 GitHub。
