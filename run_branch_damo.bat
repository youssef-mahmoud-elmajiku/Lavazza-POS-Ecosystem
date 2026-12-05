@echo off
chcp 65001 > nul
title Bon Lavazza POS - Branch 04 Damo (8084)
cd /d "%~dp0"
echo ============================================================
echo   ☕ كاشير بن لفازا - فرع دمو (أمام البريد) [Port 8084]
echo ============================================================
call "%~dp0ensure_central_hub.bat"
python desktop\main.py --branch damo
if %ERRORLEVEL% NEQ 0 (
    echo تعذر فتح نافذة الديسكتوب، جاري التشغيل عبر المتصفح للفرع...
    python desktop\server_standalone.py --branch damo
    pause
)
