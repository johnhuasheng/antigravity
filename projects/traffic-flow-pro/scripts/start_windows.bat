@echo off
chcp 65001 >nul
setlocal

echo ============================================================================
echo   TrafficFlow Pro - 智慧城市交通仿真与智能调度系统 (Windows 11 一键启动)
echo ============================================================================

cd /d "%~dp0.."
set PROJECT_DIR=%CD%

if not exist "%PROJECT_DIR%\backend\.venv\Scripts\python.exe" (
    echo [提示] 首次运行请先执行 scripts\install_windows.bat 安装依赖！
    pause
    exit /b 1
)

echo [1/2] 正在后台启动 FastAPI + SUMO/微观交通仿真与强化学习服务 (127.0.0.1:8765)...
start "TrafficFlowPro-Backend" /min cmd /c "cd /d "%PROJECT_DIR%\backend" && .venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8765"

timeout /t 2 /nobreak >nul

echo [2/2] 正在启动 Vite + Three.js 3D 渲染工作台 (127.0.0.1:5173)...
start "TrafficFlowPro-Frontend" /min cmd /c "cd /d "%PROJECT_DIR%\frontend" && npm run dev"

timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:5173"

echo.
echo [已就绪] 浏览器已打开 http://127.0.0.1:5173
echo          如需关闭全部后台服务，请运行 scripts\stop_windows.bat
