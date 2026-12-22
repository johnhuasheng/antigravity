#!/usr/bin/env bash
# =============================================================================
# Antigravity 工作区整洁度与规范巡检脚本
# 用法：
#   交互巡检：bash .agents/skills/workspace-tidy/scripts/check_workspace.sh
#   CI 严格模式：bash .agents/skills/workspace-tidy/scripts/check_workspace.sh --strict
# =============================================================================
set -euo pipefail

STRICT_MODE=false
if [[ "${1:-}" == "--strict" ]]; then
  STRICT_MODE=true
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$REPO_ROOT"

WARN_COUNT=0

echo "=================================================="
echo " Antigravity 工作区规范巡检 ($REPO_ROOT)"
echo "=================================================="

# 1. 检查根目录是否存在未授权的散落文件或文件夹
ALLOWED_ROOT_ITEMS=(
  ".git"
  ".github"
  ".githooks"
  ".agents"
  ".gitignore"
  ".gitattributes"
  ".editorconfig"
  "README.md"
  "AGENTS.md"
  "Makefile"
  "projects"
  "scripts"
  "docs"
  "data"
  "playground"
  "templates"
  "archive"
)

echo ""
echo "[1/4] 检查仓库根目录整洁度..."
ROOT_STRAY=0
shopt -s dotglob nullglob
for item in *; do
  allowed=false
  for ok in "${ALLOWED_ROOT_ITEMS[@]}"; do
    if [[ "$item" == "$ok" ]]; then
      allowed=true
      break
    fi
  done
  if [[ "$allowed" == false ]]; then
    echo "  [WARN] 根目录发现未归类条目: $item"
    ROOT_STRAY=$((ROOT_STRAY + 1))
    WARN_COUNT=$((WARN_COUNT + 1))
  fi
done
shopt -u dotglob nullglob

if [[ "$ROOT_STRAY" -eq 0 ]]; then
  echo "  [OK] 根目录干净整洁，无散落文件。"
fi

# 2. 检查 projects/ 下子项目是否包含 README.md
echo ""
echo "[2/4] 检查 projects/ 子项目文档完整性..."
PROJECT_COUNT=0
MISSING_README=0
if [[ -d "projects" ]]; then
  for proj in projects/*/; do
    [[ -d "$proj" ]] || continue
    PROJECT_COUNT=$((PROJECT_COUNT + 1))
    if [[ ! -f "${proj}README.md" ]]; then
      echo "  [WARN] 子项目缺少 README.md: $proj"
      MISSING_README=$((MISSING_README + 1))
      WARN_COUNT=$((WARN_COUNT + 1))
    fi
  done
fi

if [[ "$PROJECT_COUNT" -eq 0 ]]; then
  echo "  [OK] 当前 projects/ 尚无子项目。"
elif [[ "$MISSING_README" -eq 0 ]]; then
  echo "  [OK] 共 $PROJECT_COUNT 个子项目，均包含 README.md。"
fi

# 3. 检查工作区是否存在 >5MB 且未被 Git 忽略的大文件
echo ""
echo "[3/4] 检查大文件 (>5MB) 入库风险..."
LARGE_FILES=0
while IFS= read -r -d '' file; do
  rel="${file#./}"
  if ! git check-ignore -q "$rel" 2>/dev/null; then
    echo "  [WARN] 发现未被 .gitignore 忽略的大文件 (>5MB): $rel"
    LARGE_FILES=$((LARGE_FILES + 1))
    WARN_COUNT=$((WARN_COUNT + 1))
  fi
done < <(find . -path "./.git" -prune -o -type f -size +5M -print0)

if [[ "$LARGE_FILES" -eq 0 ]]; then
  echo "  [OK] 未发现大文件误入库风险。"
fi

# 4. 盘点 playground/ 沙盒实验
echo ""
echo "[4/4] 盘点 playground/ 沙盒实验..."
PLAYGROUND_ITEMS=0
if [[ -d "playground" ]]; then
  for exp in playground/*; do
    [[ -e "$exp" ]] || continue
    base="$(basename "$exp")"
    [[ "$base" == "README.md" || "$base" == "AGENTS.md" ]] && continue
    PLAYGROUND_ITEMS=$((PLAYGROUND_ITEMS + 1))
    echo "  [INFO] 沙盒条目: $exp"
  done
fi
if [[ "$PLAYGROUND_ITEMS" -eq 0 ]]; then
  echo "  [OK] playground/ 当前无积压实验。"
fi

echo ""
echo "=================================================="
if [[ "$WARN_COUNT" -eq 0 ]]; then
  echo " 巡检完成：工作区完全符合规范 (0 项告警)"
else
  echo " 巡检完成：共发现 $WARN_COUNT 项待整理提示"
  if [[ "$STRICT_MODE" == true ]]; then
    exit 1
  fi
fi
echo "=================================================="
