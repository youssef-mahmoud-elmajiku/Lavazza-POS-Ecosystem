@echo off
powershell -NoProfile -Command "try { $c = New-Object System.Net.Sockets.TcpClient('127.0.0.1', 3000); $c.Close(); exit 0 } catch { exit 1 }" > nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [Hub] جاري تشغيل السيرفر المركزي والموقع على المنفذ 3000 تلقائياً...
    start /min "Lavazza Central Web Hub (3000)" cmd /c "node server.js"
    timeout /t 2 /nobreak > nul
)
