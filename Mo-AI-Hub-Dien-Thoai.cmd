@echo off
chcp 65001 >nul
title AI Hub (dien thoai cung mang)
cd /d "%~dp0"
set HOST=0.0.0.0
echo Mo tren dien thoai bang dia chi http://192.168... in ben duoi, nhap cung ma truy cap.
echo Dong cua so nay = tat AI Hub.
echo.
node --no-warnings=ExperimentalWarning src/server.js
pause
