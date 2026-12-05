import os
import subprocess


SHORTCUT_SPECS = [
    ("Lavazza_Web_Hub.lnk", r"e:\pro\Lavazza\run_central_web_hub.bat", "Ben Lavazza - Central Web Hub & Manager Portal"),
    ("Lavazza_1_Ibshaway.lnk", r"e:\pro\Lavazza\run_branch_ibshaway.bat", "Ben Lavazza POS - Branch 1 Ring Road Ibshaway"),
    ("Lavazza_2_Crystal.lnk", r"e:\pro\Lavazza\run_branch_crystal.bat", "Ben Lavazza POS - Branch 2 Ring Road Crystal"),
    ("Lavazza_3_Kayman.lnk", r"e:\pro\Lavazza\run_branch_kayman.bat", "Ben Lavazza POS - Branch 3 El Kayman"),
    ("Lavazza_4_Damo.lnk", r"e:\pro\Lavazza\run_branch_damo.bat", "Ben Lavazza POS - Branch 4 Damo"),
    ("Lavazza_POS.lnk", r"e:\pro\Lavazza\run_pos_desktop.bat", "Ben Lavazza POS - Branch Selector"),
]


def create_shortcuts():
    icon_path = r"e:\pro\Lavazza\assets\logo.ico"
    work_dir = r"e:\pro\Lavazza"

    items_ps = []
    for link_name, target_bat, desc in SHORTCUT_SPECS:
        items_ps.append(
            f"@{{ Name = '{link_name}'; Target = '{target_bat}'; Desc = '{desc}' }}"
        )
    entries_block = ",\n        ".join(items_ps)

    ps_script = f"""
    $WshShell = New-Object -ComObject WScript.Shell
    $destinations = @(
        [System.IO.Path]::Combine($env:USERPROFILE, 'OneDrive', 'Desktop'),
        [System.IO.Path]::Combine($env:USERPROFILE, 'Desktop')
    )
    $specs = @(
        {entries_block}
    )
    foreach ($dest in $destinations) {{
        if (Test-Path $dest) {{
            foreach ($sp in $specs) {{
                $linkPath = [System.IO.Path]::Combine($dest, $sp.Name)
                $shortcut = $WshShell.CreateShortcut($linkPath)
                $shortcut.TargetPath = $sp.Target
                $shortcut.WorkingDirectory = '{work_dir}'
                $shortcut.IconLocation = '{icon_path},0'
                $shortcut.Description = $sp.Desc
                $shortcut.Save()
                Write-Host "Created shortcut: $linkPath"
            }}
        }}
    }}
    """
    subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], check=True)


if __name__ == "__main__":
    create_shortcuts()
