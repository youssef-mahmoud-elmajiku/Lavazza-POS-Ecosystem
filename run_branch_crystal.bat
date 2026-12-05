@echo off
chcp 65001 > nul
title Bon Lavazza POS - Branch 02 Ring Road Crystal (8082)
cd /d "%~dp0"
echo ============================================================
echo   ☕ كاشير بن لفازا - فرع الدائري (كريستال بلاس) [Port 8082]
echo ============================================================
call "%~dp0ensure_central_hub.bat"
python desktop\main.py --branch ring-road-2
if %ERRORLEVEL% NEQ 0 (
    echo تعذر فتح نافذة الديسكتوب، جاري التشغيل عبر المتصفح للفرع...
    python desktop\server_standalone.py --branch ring-road-2
    pause
)
