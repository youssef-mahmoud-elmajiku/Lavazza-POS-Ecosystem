@echo off
chcp 65001 > nul
title Bon Lavazza POS - Branch 01 Ring Road Ibshaway (8081)
cd /d "%~dp0"
echo ============================================================
echo   ☕ كاشير بن لفازا - فرع الدائري (دخلة ابشواي) [Port 8081]
echo ============================================================
call "%~dp0ensure_central_hub.bat"
python desktop\main.py --branch ring-road-1
if %ERRORLEVEL% NEQ 0 (
    echo تعذر فتح نافذة الديسكتوب، جاري التشغيل عبر المتصفح للفرع...
    python desktop\server_standalone.py --branch ring-road-1
    pause
)
