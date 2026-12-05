"""
Bon Lavazza Desktop POS - Native Branch Windows Desktop Application
Supports 1 dedicated Desktop executable/instance per official website branch,
each with its own SQLite database, port (8081..8084), QtWebEngine profile,
thermal printing, and bi-directional Central Web Hub sync.
"""

import sys
import os
import time
import threading
import socket
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import uvicorn
from PySide6 import QtWidgets, QtCore, QtGui, QtPrintSupport
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWebEngineCore import QWebEngineSettings, QWebEngineProfile, QWebEnginePage

import branches_config
import database
import api
from sync_worker import sync_worker

HOST = "127.0.0.1"


def find_available_port(preferred_port=8081):
    for p in range(preferred_port, preferred_port + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            if s.connect_ex((HOST, p)) != 0:
                return p
    return preferred_port


def start_server(port):
    config = uvicorn.Config(
        app=api.app,
        host=HOST,
        port=port,
        log_level="warning",
        access_log=False
    )
    server = uvicorn.Server(config)
    server.run()


class POSMainWindow(QtWidgets.QMainWindow):
    def __init__(self, url: str, branch_profile: dict):
        super().__init__()
        self.url = url
        self.branch_profile = branch_profile
        self._active_printer = None
        self._was_maximized = True
        self.init_ui()

    def init_ui(self):
        self.setWindowTitle(
            f"بن لفازا LAVAZZA POS — {self.branch_profile['name']} (منظومة الكاشير والربط المركزي)"
        )
        self.resize(1366, 768)
        self.setMinimumSize(1024, 600)

        root_assets = os.path.join(branches_config.BASE_DIR, "assets")
        for icon_name in ("logo.ico", "logo.jpg"):
            icon_path = os.path.join(root_assets, icon_name)
            if os.path.exists(icon_path):
                self.setWindowIcon(QtGui.QIcon(icon_path))
                break

        # Isolated QWebEngineProfile per branch so all 4 branches can run simultaneously with isolated localStorage!
        profile_name = f"lavazza_{self.branch_profile['id']}"
        self.web_profile = QWebEngineProfile(profile_name, self)
        self.web_profile.setPersistentStoragePath(self.branch_profile["qt_profile_dir"])
        self.web_profile.setCachePath(self.branch_profile["qt_profile_dir"])

        self.browser = QWebEngineView(self)
        page = QWebEnginePage(self.web_profile, self.browser)
        self.browser.setPage(page)

        settings = self.browser.settings()
        settings.setAttribute(QWebEngineSettings.WebAttribute.LocalStorageEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessFileUrls, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.ScrollAnimatorEnabled, True)
        settings.setAttribute(QWebEngineSettings.WebAttribute.PlaybackRequiresUserGesture, False)
        settings.setAttribute(QWebEngineSettings.WebAttribute.FullScreenSupportEnabled, True)

        page.printRequested.connect(self.handle_print_requested)
        page.fullScreenRequested.connect(self.handle_fullscreen_requested)
        self.browser.printFinished.connect(self.handle_print_finished)

        self.setCentralWidget(self.browser)
        self.showMaximized()
        self.browser.setUrl(QtCore.QUrl(self.url))

    @QtCore.Slot()
    def handle_print_requested(self):
        try:
            printer = QtPrintSupport.QPrinter(QtPrintSupport.QPrinter.PrinterMode.HighResolution)
            dialog = QtPrintSupport.QPrintDialog(printer, self)
            dialog.setWindowTitle(f"طباعة الفاتورة — {self.branch_profile['short_name']}")
            if dialog.exec() == QtWidgets.QDialog.DialogCode.Accepted:
                self._active_printer = printer
                self.browser.print(printer)
        except Exception as err:
            print(f"[Print Error] {err}")

    @QtCore.Slot(bool)
    def handle_print_finished(self, success):
        self._active_printer = None
        if not success:
            print("[Print Warning] Print job did not complete.")

    @QtCore.Slot(object)
    def handle_fullscreen_requested(self, request):
        request.accept()
        if request.toggleOn():
            self._was_maximized = self.isMaximized()
            self.showFullScreen()
        else:
            if self._was_maximized:
                self.showMaximized()
            else:
                self.showNormal()

    def keyPressEvent(self, event: QtGui.QKeyEvent):
        if event.key() == QtCore.Qt.Key.Key_F11:
            if self.isFullScreen():
                self.showNormal()
                self.showMaximized()
            else:
                self.showFullScreen()
            event.accept()
        else:
            super().keyPressEvent(event)

    def closeEvent(self, event: QtGui.QCloseEvent):
        sync_worker.stop()
        super().closeEvent(event)


def choose_branch_dialog_if_unpinned() -> str:
    """If launched generically without --branch or LAVAZZA_BRANCH_ID, let user pick which branch to run."""
    has_flag = any(a == "--branch" or a.startswith("--branch=") for a in sys.argv)
    if has_flag or os.environ.get("LAVAZZA_BRANCH_ID"):
        return branches_config.get_active_branch_id()

    branches = branches_config.load_website_branches()
    dialog = QtWidgets.QDialog()
    dialog.setWindowTitle("بن لفازا — اختيار الفرع للتشغيل")
    dialog.setFixedSize(460, 360)
    dialog.setLayoutDirection(QtCore.Qt.LayoutDirection.RightToLeft)
    dialog.setStyleSheet("""
        QDialog { background: #0e0c0a; color: #ffffff; font-family: 'Cairo', 'Segoe UI', sans-serif; }
        QLabel#title { font-size: 18px; font-weight: bold; color: #D4AF37; }
        QLabel#sub { font-size: 12px; color: #b5a898; }
        QPushButton {
            background: #1a1612; border: 1.5px solid #D4AF37; border-radius: 8px;
            color: #fff; font-size: 14px; font-weight: bold; padding: 12px; text-align: right;
        }
        QPushButton:hover { background: #D4AF37; color: #000; }
    """)

    layout = QtWidgets.QVBoxLayout(dialog)
    title = QtWidgets.QLabel("☕ اختر فرع بن لفازا لتشغيل الكاشير الخاص به:")
    title.setObjectName("title")
    sub = QtWidgets.QLabel("كل فرع يعمل بقاعدة بيانات مستقلة ومتصل تلقائياً بسيرفر الإدارة المركزي")
    sub.setObjectName("sub")
    layout.addWidget(title)
    layout.addWidget(sub)
    layout.addSpacing(10)

    selected = [branches[0]["id"]]
    for b in branches:
        btn = QtWidgets.QPushButton(f"📍 {b['num']}. {b['name']}\n      {b['address']} (ت: {b['phone']})")
        btn.clicked.connect(lambda checked=False, bid=b["id"]: (selected.__setitem__(0, bid), dialog.accept()))
        layout.addWidget(btn)

    if dialog.exec() == QtWidgets.QDialog.DialogCode.Accepted:
        return selected[0]
    return branches[0]["id"]


def main():
    app = QtWidgets.QApplication(sys.argv)
    app.setApplicationName("Bon Lavazza POS")
    app.setOrganizationName("Elmajiku Code")

    branch_id = choose_branch_dialog_if_unpinned()
    branch_profile = database.set_active_branch(branch_id)
    preferred_port = branch_profile["desktop_port"]
    port = find_available_port(preferred_port)

    server_thread = threading.Thread(target=start_server, args=(port,), daemon=True)
    server_thread.start()

    target_url = f"http://{HOST}:{port}/"
    for _ in range(35):
        try:
            with urllib.request.urlopen(f"http://{HOST}:{port}/api/status", timeout=0.8) as resp:
                if resp.status == 200:
                    print(f"[OK:{branch_id}] Branch POS ready at {target_url}")
                    break
        except Exception:
            time.sleep(0.15)

    app.aboutToQuit.connect(sync_worker.stop)
    window = POSMainWindow(target_url, branch_profile)
    window.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
