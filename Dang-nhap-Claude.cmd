@echo off
chcp 65001 >nul
title Dang nhap Claude cho AI Hub
cd /d "%USERPROFILE%"
echo ============================================================
echo  DANG NHAP CLAUDE
echo  1. Neu duoc hoi chon giao dien / tin cay thu muc: bam Enter
echo  2. Go  /login  roi bam Enter
echo  3. Chon "Claude account with subscription"
echo  4. Dang nhap tren trinh duyet, bam Authorize
echo     (neu trang web hien ma, dan ma vao day roi Enter)
echo  5. Khi bao thanh cong: go  /exit
echo ============================================================
echo.
call claude.cmd
echo.
echo Da thoat Claude. Vao AI Hub - Doi AI - bam "Kiem tra ket noi".
pause
/login
