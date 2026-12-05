"""
Bon Lavazza Branch POS - Standalone Browser Mode Server
Supports launching any specific branch via `--branch <branch_id>` on its dedicated port (8081..8084).
"""

import sys
import os
import webbrowser
import threading
import time
import socket

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import uvicorn
import branches_config
import database
import api


def find_available_port(preferred_port=8081):
    for p in range(preferred_port, preferred_port + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex(("127.0.0.1", p)) != 0:
                return p
    return preferred_port


def open_browser(port: int):
    time.sleep(1.3)
    webbrowser.open(f"http://127.0.0.1:{port}/")


if __name__ == "__main__":
    branch_id = branches_config.get_active_branch_id()
    profile = database.set_active_branch(branch_id)
    port = find_available_port(profile["desktop_port"])
    no_browser = "--no-browser" in sys.argv

    print("======================================================")
    print(f" ☕ بن لفازا | كاشير {profile['name']}")
    print(f" 🔗 رابط الفرع: http://127.0.0.1:{port}/")
    print(f" 🗄️ قاعدة البيانات: {profile['db_path']}")
    print("======================================================")
    if not no_browser:
        threading.Thread(target=open_browser, args=(port,), daemon=True).start()
    uvicorn.run(api.app, host="0.0.0.0", port=port)
