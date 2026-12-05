@echo off
chcp 65001 > nul
title Bon Lavazza - Central Web Hub & Manager Command Center (Port 3000)
cd /d "%~dp0"
echo ============================================================
echo   ☕ المنظومة المركزية لبن لفازا + لوحة متابعة الفروع للمدير
echo   🌐 الموقع الإلكتروني: http://127.0.0.1:3000
echo   🛡️ لوحة تحكم المدير: http://127.0.0.1:3000/admin
echo ============================================================
start "" http://127.0.0.1:3000/admin
node server.js
if %ERRORLEVEL% NEQ 0 pause
