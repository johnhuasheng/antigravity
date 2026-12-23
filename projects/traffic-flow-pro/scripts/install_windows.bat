@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

echo ============================================================================
echo   TrafficFlow Pro - Windows 11 一键依赖安装向导 (针对 RTX 4070 CUDA 优化)
echo ============================================================================

cd /d "%~dp0.."
set PROJECT_DIR=%CD%

echo [1/4] 检测 Python 与 Node.js 运行时...
where python >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo [错误] 未检测到 Python 3.11+，请先安装 Python 并勾选 Add to PATH。
    pause
    exit /b 1
)
where npm >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo [错误] 未检测到 Node.js / npm，请先安装 Node.js 20+ LTS。
    pause
    exit /b 1
)

echo [2/4] 创建独立 Python 虚拟环境 (backend\.venv)...
cd /d "%PROJECT_DIR%\backend"
if not exist ".venv" (
    python -m venv .venv
)
call .venv\Scripts\activate.bat
python -m pip install --upgrade pip

echo [3/4] 检测 NVIDIA RTX 显卡并安装 PyTorch 与后端科学计算/强化学习依赖...
where nvidia-smi >nul 2>nul
if %ERRORLEVEL% equ 0 (
    echo [GPU 加速] 已检测到 NVIDIA 独立显卡，正在安装 CUDA 12.4 版 PyTorch...
    pip install torch --index-url https://download.pytorch.org/whl/cu124
) else (
    echo [CPU 模式] 未检测到 nvidia-smi，安装通用版 PyTorch...
    pip install torch
)
pip install -r requirements.txt

echo [4/4] 安装前端 React + Three.js 依赖与 Electron 桌面端依赖...
cd /d "%PROJECT_DIR%\frontend"
call npm install

cd /d "%PROJECT_DIR%\desktop"
call npm install

echo.
echo ============================================================================
echo   安装完成！请双击运行 scripts\start_windows.bat 启动 TrafficFlow Pro。
echo ============================================================================
pause
