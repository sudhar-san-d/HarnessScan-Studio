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


def find_browser() -> str | None:
    for c in [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]:
        if os.path.exists(c):
            return c
    return shutil.which("msedge") or shutil.which("chrome")


def main() -> None:
    out_dir = ROOT / "docs" / "screenshots" / "ui-v5"
    out_dir.mkdir(parents=True, exist_ok=True)
    browser = find_browser()
    if not browser:
        print("NO_BROWSER_FOUND")
        return

    port = 8770
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    t = threading.Thread(target=server.run, daemon=True)
    t.start()

    for _ in range(40):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1) as r:
                if r.status == 200:
                    break
        except Exception:
            time.sleep(0.15)

    for name, query in [
        ("library2.png", "?openLibrary=1&libTab=library2"),
        ("calibration.png", "?openLibrary=1&libTab=industry"),
        ("decide.png", "?ws=decide"),
        ("fleet.png", "?ws=benchmark&bmView=fleet"),
    ]:
        out_path = out_dir / name
        subprocess.run(
            [
                browser,
                "--headless=new",
                "--disable-gpu",
                "--window-size=1920,1080",
                "--virtual-time-budget=3500",
                f"--screenshot={out_path}",
                f"http://127.0.0.1:{port}/{query}",
            ],
            check=True,
            timeout=30,
        )
        print("SAVED:", out_path, out_path.stat().st_size)


if __name__ == "__main__":
    main()
