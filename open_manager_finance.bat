@echo off
chcp 65001 > nul
title Bon Lavazza - Manager Finance & Remote Command Center
cd /d "%~dp0"
call "%~dp0ensure_central_hub.bat"
start "" http://127.0.0.1:3000/manager
