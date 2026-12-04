@echo off
chcp 65001 >nul
title Dang nhap Gemini cho AI Hub
cd /d "%USERPROFILE%"
echo ============================================================
echo  DANG NHAP GEMINI
echo  1. Neu duoc hoi tin cay thu muc: bam Enter
echo  2. Chon "Login with Google" (dung phim mui ten) roi Enter
echo  3. Trinh duyet mo ra: chon tai khoan Google, bam Allow
echo  4. Khi thay o nhap tin nhan: go  /quit
echo ============================================================
echo.
call gemini.cmd
echo.
echo Da thoat Gemini. Vao AI Hub - Doi AI - bam "Kiem tra ket noi".
pause
