import os
import sys
import subprocess

def setup():
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ico_path = os.path.join(base_dir, "assets", "logo.ico")
    target_bat = os.path.join(base_dir, "run_pos_desktop.bat")

    user_home = os.environ.get("USERPROFILE", "")
    desktops = [
        os.path.join(user_home, "Desktop"),
        os.path.join(user_home, "OneDrive", "Desktop")
    ]
    valid_desktops = [d for d in desktops if os.path.exists(d)]

    for desk in valid_desktops:
        lnk_path = os.path.join(desk, "Lavazza_POS.lnk")
        ps_code = f"""
$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut('{lnk_path}')
$Shortcut.TargetPath = '{target_bat}'
$Shortcut.WorkingDirectory = '{base_dir}'
$Shortcut.IconLocation = '{ico_path},0'
$Shortcut.Description = 'Bon Lavazza Professional Desktop POS v2.0'
$Shortcut.Save()
"""
        res = subprocess.run(["powershell", "-ExecutionPolicy", "Bypass", "-Command", ps_code], capture_output=True, text=True)
        if res.returncode == 0:
            print(f"[OK] Created Desktop Shortcut: {lnk_path}")
        else:
            print(f"[Warning] PowerShell error: {res.stderr}")

if __name__ == "__main__":
    setup()
