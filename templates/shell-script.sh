#!/usr/bin/env bash
# =============================================================================
# 名称：<脚本中文名称>
# 用途：<一句话说明脚本解决的问题>
# 示例：bash scripts/shell/<script_name>.sh --dry-run
# =============================================================================
set -euo pipefail

# 自动计算仓库根目录（兼容任意层级子目录）
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(git -C "$SCRIPT_DIR" rev-parse --show-toplevel 2>/dev/null || (cd "$SCRIPT_DIR/.." && pwd))"

DRY_RUN=false

usage() {
  cat <<EOF
用法: $(basename "$0") [选项]

选项:
  --dry-run   仅打印即将执行的操作，不实际修改文件
  -h, --help  显示帮助说明
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[ERROR] 未知参数: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

echo "[INFO] 仓库根目录: $REPO_ROOT"
if [[ "$DRY_RUN" == true ]]; then
  echo "[Dry Run] 预览模式已开启，不执行实际变更。"
  exit 0
fi

# TODO: 在此编写核心 Shell 逻辑
