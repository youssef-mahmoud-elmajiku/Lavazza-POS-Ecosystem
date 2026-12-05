@echo off
chcp 65001 > nul
title Bon Lavazza - Public Internet Tunnel (Live Storefront + Branches)
cd /d "%~dp0"
echo ============================================================
echo   🌐 تشغيل رابط الإنترنت المباشر لمتجر بن لفازا (Serveo Tunnel)
echo   يتم حفظ الرابط المباشر داخل ملف LIVE_URL.txt تلقائياً
echo ============================================================
call "%~dp0ensure_central_hub.bat"
python tunnel_daemon.py
pause
