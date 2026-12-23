#!/usr/bin/env bash
# =============================================================================
# TrafficFlow Pro - Linux / macOS 一键启动脚本
# 用法：bash scripts/start_linux.sh [--check-only]
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
RUN_DIR="$PROJECT_DIR/data/.run"
mkdir -p "$RUN_DIR"

if [[ "${1:-}" == "--check-only" ]]; then
  echo "[自检] 校验后端虚拟环境与前端生产构建产物..."
  test -x "$PROJECT_DIR/backend/.venv/bin/uvicorn"
  test -f "$PROJECT_DIR/frontend/package.json"
  echo "[OK] 一键启动脚本环境完备。"
  exit 0
fi

echo "[1/2] 启动后端 FastAPI 仿真服务器 (http://127.0.0.1:8765)..."
(
  cd "$PROJECT_DIR/backend"
  nohup ./.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8765 > "$RUN_DIR/backend.log" 2>&1 &
  echo $! > "$RUN_DIR/backend.pid"
)

echo "[2/2] 启动前端 3D 城市工作台 (http://127.0.0.1:5173)..."
(
  cd "$PROJECT_DIR/frontend"
  nohup npm run dev > "$RUN_DIR/frontend.log" 2>&1 &
  echo $! > "$RUN_DIR/frontend.pid"
)

echo "[完成] TrafficFlow Pro 已在后台运行：http://127.0.0.1:5173"
