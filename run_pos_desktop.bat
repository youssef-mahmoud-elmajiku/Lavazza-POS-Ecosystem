@echo off
chcp 65001 > nul
title Lavazza POS v2.0 - Bon Lavazza
cd /d "%~dp0"
call "%~dp0ensure_central_hub.bat"
python desktop\main.py
if %ERRORLEVEL% NEQ 0 (
    python desktop\server_standalone.py
    pause
)
