.PHONY: help check hooks overview

help: ## 显示可用快捷命令
	@echo "Antigravity 工作区常用命令："
	@echo "  make overview  - 查看仓库各分类目录的内容统计与 Git 状态"
	@echo "  make check     - 运行目录规范巡检、脚本语法检查与 JSON 校验"
	@echo "  make hooks     - 激活本地 .githooks 提交信息与密钥拦截钩子"

hooks: ## 激活本地 Git Hooks 并确保脚本具备可执行权限
	git config core.hooksPath .githooks
	chmod +x .githooks/* .agents/hooks/*.py .agents/skills/workspace-tidy/scripts/*.sh
	@echo "[OK] 本地 Git Hooks (.githooks) 已激活。"

check: ## 执行全仓库整洁度与脚本语法检查（与 GitHub Actions 保持一致）
	bash .agents/skills/workspace-tidy/scripts/check_workspace.sh --strict
	@echo ""
	@echo "[附加校验] 检查 Shell / Python / JSON 语法..."
	@find . \( -path "./.git" -o -name "node_modules" -o -name ".venv" -o -name "dist" \) -prune -o \( -name "*.sh" -o -path "./.githooks/*" \) -type f -print0 | xargs -0 -r -n1 bash -n
	@find . \( -path "./.git" -o -name "node_modules" -o -name ".venv" -o -name "dist" \) -prune -o -name "*.py" -type f -print0 | PYTHONDONTWRITEBYTECODE=1 xargs -0 -r python3 -m py_compile
	@find . \( -path "./.git" -o -name "node_modules" -o -name ".venv" -o -name "dist" \) -prune -o -name "*.json" -type f ! -name "tsconfig*.json" -print0 | xargs -0 -r -n1 jq empty
	@echo "  [OK] 所有脚本与 JSON 配置语法校验通过。"

overview: ## 查看当前工作区概览
	@echo "================ 工作区资产概览 ================"
	@printf "正式项目 (projects/)   : %d 个\n" "$$(find projects -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l)"
	@printf "自动化脚本 (scripts/)  : %d 个\n" "$$(find scripts -type f ! -name 'README.md' ! -name 'AGENTS.md' ! -name '.gitkeep' 2>/dev/null | wc -l)"
	@printf "沉淀文档 (docs/)       : %d 篇\n" "$$(find docs -type f -name '*.md' ! -name 'README.md' ! -name 'AGENTS.md' 2>/dev/null | wc -l)"
	@printf "沙盒实验 (playground/) : %d 个\n" "$$(find playground -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l)"
	@printf "专属技能 (.agents/)    : %d 项\n" "$$(find .agents/skills -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l)"
	@echo "================================================"
	@git status -sb
