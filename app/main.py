"""Desktop launcher for HarnessScan Studio (pywebview + Chrome/Edge --app fallback)."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from typing import Optional

import uvicorn

from app.server import app

HOST = "127.0.0.1"
PORT = 8765
BASE_URL = f"http://{HOST}:{PORT}"
WINDOW_TITLE = "HarnessScan Studio [SIMULATION]"


def _start_server() -> None:
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")


def _wait_for_health(timeout_s: float = 15.0) -> bool:
    deadline = time.monotonic() + timeout_s
    health_url = f"{BASE_URL}/api/health"
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(health_url, timeout=1.0) as resp:
                if resp.status == 200:
                    return True
        except (urllib.error.URLError, TimeoutError, OSError):
            time.sleep(0.15)
    return False


def _find_chromium_app_browser() -> Optional[str]:
    """Locate Chrome or Edge executable for --app mode fallback."""
    candidates = [
        "msedge",
        "chrome",
        "google-chrome",
        "chromium",
        "chromium-browser",
    ]
    for name in candidates:
        found = shutil.which(name)
        if found:
            return found

    if sys.platform == "win32":
        program_files = [
            os.environ.get("PROGRAMFILES", r"C:\Program Files"),
            os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"),
            os.environ.get("LOCALAPPDATA", ""),
        ]
        win_paths = [
            r"Microsoft\Edge\Application\msedge.exe",
            r"Google\Chrome\Application\chrome.exe",
        ]
        for base in program_files:
            if not base:
                continue
            for rel in win_paths:
                full = os.path.join(base, rel)
                if os.path.isfile(full):
                    return full
    elif sys.platform == "darwin":
        mac_paths = [
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        ]
        for path in mac_paths:
            if os.path.isfile(path):
                return path
    return None


def _launch_browser_fallback() -> None:
    browser_exe = _find_chromium_app_browser()
    if browser_exe:
        proc = subprocess.Popen([browser_exe, f"--app={BASE_URL}"])
        try:
            proc.wait()
        except KeyboardInterrupt:
            proc.terminate()
        return

    webbrowser.open(BASE_URL)
    print(f"HarnessScan Studio running at {BASE_URL} (Press Ctrl+C to quit)")
    try:
        while True:
            time.sleep(1.0)
    except KeyboardInterrupt:
        pass


def main() -> None:
    server_thread = threading.Thread(target=_start_server, daemon=True)
    server_thread.start()

    if not _wait_for_health():
        print("Error: HarnessScan backend failed to start on", BASE_URL, file=sys.stderr)
        sys.exit(1)

    if "--headless" in sys.argv or "--no-gui" in sys.argv:
        print(f"HarnessScan Studio API running at {BASE_URL} (headless mode)")
        try:
            while True:
                time.sleep(1.0)
        except KeyboardInterrupt:
            return

    try:
        import webview  # type: ignore

        webview.create_window(
            WINDOW_TITLE,
            BASE_URL,
            width=1440,
            height=900,
            min_size=(1280, 720),
        )
        webview.start()
    except Exception as exc:
        print(f"pywebview unavailable ({exc}); falling back to Chrome/Edge --app mode.")
        _launch_browser_fallback()


if __name__ == "__main__":
    main()
