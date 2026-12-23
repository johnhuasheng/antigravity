#!/usr/bin/env bash
# =============================================================================
# TrafficFlow Pro - Linux / macOS 一键停止脚本
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
RUN_DIR="$PROJECT_DIR/data/.run"

for svc in backend frontend; do
  pid_file="$RUN_DIR/${svc}.pid"
  if [[ -f "$pid_file" ]]; then
    pid="$(cat "$pid_file")"
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
    rm -f "$pid_file"
  fi
done

echo "[完成] TrafficFlow Pro 后台服务已停止。"
