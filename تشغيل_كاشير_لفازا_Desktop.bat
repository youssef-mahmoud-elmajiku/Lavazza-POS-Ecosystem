@echo off
chcp 65001 > nul
title بن لفازا - نظام الكاشير ونقاط البيع الاحترافي
cd /d "%~dp0"
echo ========================================================
echo   ☕ جاري تشغيل برنامج كاشير بن لفازا (LAVAZZA POS v2.0)
echo ========================================================
python desktop\main.py
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo حدث خطأ أثناء تشغيل نافذة الديسكتوب، جاري التحويل لوضع المتصفح...
    python desktop\server_standalone.py
    pause
)
