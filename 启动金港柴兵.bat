@echo off
chcp 65001 >nul
setlocal
title 金港柴兵 · PAW EXTRACT 本地试玩
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo [金港柴兵] 未检测到构建产物，正在执行 npm.cmd run build ...
  call npm.cmd run build
  if errorlevel 1 (
    echo [错误] 构建失败，请检查 Node.js 环境后重试。
    pause
    exit /b 1
  )
)
echo ================================================
echo   金港柴兵 · PAW EXTRACT  3D 阳光港湾搜打撤
echo   本地地址: http://127.0.0.1:4173/
echo   关闭本窗口即可停止本地服务
echo ================================================
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:4173/"
call npx.cmd vite preview --host 127.0.0.1 --port 4173
pause
