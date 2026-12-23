@echo off
chcp 65001 >nul

echo ============================================================================
echo   TrafficFlow Pro - 正在安全停止前后端与 SUMO 仿真进程...
echo ============================================================================

taskkill /FI "WINDOWTITLE eq TrafficFlowPro-Backend*" /T /F >nul 2>nul
taskkill /FI "WINDOWTITLE eq TrafficFlowPro-Frontend*" /T /F >nul 2>nul

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8765" ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>nul
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":5173" ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>nul
)
taskkill /IM sumo.exe /F >nul 2>nul

echo [完成] 所有 TrafficFlow Pro 相关进程与端口已清理完毕。
timeout /t 2 >nul
