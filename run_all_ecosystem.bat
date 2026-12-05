@echo off
chcp 65001 > nul
title Bon Lavazza Full Ecosystem Launcher
cd /d "%~dp0"
echo ====================================================================
echo   ☕ تشغيل المنظومة المتكاملة لبن لفازا (الويب المركزي + الـ 4 فروع)
echo ====================================================================
start "Lavazza Central Web Hub (3000)" cmd /c "node server.js || pause"
timeout /t 2 /nobreak > nul
start "" http://127.0.0.1:3000/admin
echo [1] تشغيل فرع الدائري (دخلة ابشواي) - 8081
start "Lavazza Branch 1 - Ibshaway" cmd /c "run_branch_ibshaway.bat"
echo [2] تشغيل فرع الدائري (كريستال بلاس) - 8082
start "Lavazza Branch 2 - Crystal" cmd /c "run_branch_crystal.bat"
echo [3] تشغيل فرع الكيمان (شارع المدارس) - 8083
start "Lavazza Branch 3 - Kayman" cmd /c "run_branch_kayman.bat"
echo [4] تشغيل فرع دمو (أمام البريد) - 8084
start "Lavazza Branch 4 - Damo" cmd /c "run_branch_damo.bat"
echo.
echo تم إطلاق المركز الرئيسي والـ 4 فروع بنجاح!
pause
