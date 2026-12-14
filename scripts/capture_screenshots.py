import os
import pathlib
import shutil
import subprocess
import sys
import threading
import time
import urllib.request

import uvicorn

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.server import app  # noqa: E402

SHOT_DIR = ROOT / "docs" / "screenshots"
SHOT_DIR.mkdir(parents=True, exist_ok=True)


def find_browser() -> str | None:
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return shutil.which("msedge") or shutil.which("chrome")


def main() -> None:
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=8766, log_level="warning"))
    t = threading.Thread(target=server.run, daemon=True)
    t.start()

    for _ in range(40):
        try:
            with urllib.request.urlopen("http://127.0.0.1:8766/api/health", timeout=1) as r:
                if r.status == 200:
                    break
        except Exception:
            time.sleep(0.15)

    browser = find_browser()
    if not browser:
        print("NO_BROWSER_FOUND")
        return

    out_path = SHOT_DIR / "bench_1920x1080.png"
    subprocess.run(
        [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--window-size=1920,1080",
            "--virtual-time-budget=2500",
            f"--screenshot={out_path}",
            "http://127.0.0.1:8766/",
        ],
        check=True,
        timeout=30,
    )
    print("SCREENSHOT_SAVED:", out_path, out_path.stat().st_size)


if __name__ == "__main__":
    main()
