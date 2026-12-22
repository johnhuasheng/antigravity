---
name: github-inbox
description: >-
  当用户要求查看仓库待办事项、把临时灵感或任务记录到 GitHub Issues、或者从 GitHub Issue 认领任务进行开发时使用此技能。
  利用已连接的 gh CLI 将本仓库的 GitHub Issues 作为云端灵感与任务收集箱。
---

# GitHub Issues 云端任务收集箱工作流 (`github-inbox`)

本仓库通过 `.github/ISSUE_TEMPLATE/` 配置了标准任务与问题模板。配合 `gh` CLI，用户可以随时在手机或网页端提 Issue 记录想法，随后在对话中让 Antigravity 读取并落地。

## 1. 查看待办列表

当用户询问「我有哪些待办」「看看仓库里的 Issue」时，运行：

```bash
gh issue list -R johnhuasheng/antigravity --state open --limit 20
```

按分类（`todo` / `fix`）向用户清晰汇总编号、标题与简要目标，询问要先处理哪一项。

## 2. 快速记录新灵感 / 待办

当用户说「先帮我记个待办 Issue，以后再做：...」时：
1. 提炼简洁标题（如 `[Task] 开发 RSS 每日摘要脚本`）与结构化正文（预计归属目录、目标说明、关键要求）。
2. 调用 `gh issue create -R johnhuasheng/antigravity --title "..." --body "..."` 创建云端记录（创建前若仓库尚无对应 label，可不带 `--label` 参数以免报错）。
3. 返回新建的 Issue 编号与链接。

## 3. 认领并实现某个 Issue

当用户要求「帮我把 Issue #N 做了」时：
1. 使用 `gh issue view <N> -R johnhuasheng/antigravity` 阅读完整需求。
2. 结合 `new-project` 或 `research-report` 技能，将产出物准确归档到 `projects/`、`scripts/`、`docs/` 或 `playground/`，切勿堆放在根目录。
3. 完成验证后，在本地执行 `git commit`，可在 Commit 正文或末尾注明 `Refs #<N>` 或 `Closes #<N>`。
4. **遵守推送确认规则**：向用户汇报本地提交结果，询问是否现在 `git push` 到 GitHub（推送后带有 `Closes #<N>` 的提交会自动关闭该 Issue，或经用户同意后执行 `gh issue close <N>`）。
