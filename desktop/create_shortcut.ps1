$WshShell = New-Object -ComObject WScript.Shell
$DesktopPath = [System.Environment]::GetFolderPath('Desktop')
$ShortcutPath = Join-Path $DesktopPath "كاشير بن لفازا - LAVAZZA POS.lnk"
$TargetPath = "e:\pro\Lavazza\تشغيل_كاشير_لفازا_Desktop.bat"
$WorkingDir = "e:\pro\Lavazza"
$IconPath = "e:\pro\Lavazza\assets\logo.jpg"

$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = $TargetPath
$Shortcut.WorkingDirectory = $WorkingDir
$Shortcut.Description = "نظام نقاط البيع والكاشير الفاخر لبن لفازا - الفيوم"
$Shortcut.Save()

Write-Host "تم إنشاء اختصار الكاشير بنجاح على سطح المكتب: $ShortcutPath"
