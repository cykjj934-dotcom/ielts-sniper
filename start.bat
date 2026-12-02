@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ========================================================
echo   IELTS-Sniper V2 - 雅思脱产冲刺自适应作战系统
echo ========================================================

if not exist ".next" (
  echo 正在构建生产环境资源...
  call npm run build
)

start "" "http://127.0.0.1:3000"
call npx next start -H 127.0.0.1 -p 3000
