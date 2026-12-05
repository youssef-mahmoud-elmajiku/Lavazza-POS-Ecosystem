@echo off
chcp 65001 > nul
title Lavazza POS Web Server
cd /d "%~dp0"
python desktop\server_standalone.py
pause
