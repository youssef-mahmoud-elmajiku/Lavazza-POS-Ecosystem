@echo off
chcp 65001 > nul
title Bon Lavazza POS - Branch 03 El Kayman (8083)
cd /d "%~dp0"
echo ============================================================
echo   ☕ كاشير بن لفازا - فرع الكيمان (شارع المدارس) [Port 8083]
echo ============================================================
call "%~dp0ensure_central_hub.bat"
python desktop\main.py --branch kayman
if %ERRORLEVEL% NEQ 0 (
    echo تعذر فتح نافذة الديسكتوب، جاري التشغيل عبر المتصفح للفرع...
    python desktop\server_standalone.py --branch kayman
    pause
)
