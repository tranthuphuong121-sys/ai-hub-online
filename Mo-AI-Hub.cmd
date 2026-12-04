@echo off
chcp 65001 >nul
title AI Hub
cd /d "%~dp0"
if not exist node_modules (
  echo Dang cai thu vien lan dau...
  call npm.cmd install
)
echo.
echo Ma truy cap nam trong tep: data\access-token.txt
echo Dong cua so nay = tat AI Hub.
echo.
start "" /b cmd /c "timeout /t 3 >nul & start http://localhost:4321"
node --no-warnings=ExperimentalWarning src/server.js
pause
