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
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return shutil.which("msedge") or shutil.which("chrome")


def capture_phase(phase: str) -> None:
    out_dir = ROOT / "docs" / "screenshots" / "ui-v2" / phase
    out_dir.mkdir(parents=True, exist_ok=True)
    browser = find_browser()
    if not browser:
        print("NO_BROWSER_FOUND")
        return

    port = 8767 if phase == "before" else 8768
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

    for w, h in [(1920, 1080), (1366, 768)]:
        out_path = out_dir / f"bench_{w}x{h}.png"
        subprocess.run(
            [
                browser,
                "--headless=new",
                "--disable-gpu",
                f"--window-size={w},{h}",
                "--virtual-time-budget=3000",
                f"--screenshot={out_path}",
                f"http://127.0.0.1:{port}/",
            ],
            check=True,
            timeout=30,
        )
        print("SAVED:", out_path, out_path.stat().st_size)


if __name__ == "__main__":
    phase = sys.argv[1] if len(sys.argv) > 1 else "before"
    capture_phase(phase)
