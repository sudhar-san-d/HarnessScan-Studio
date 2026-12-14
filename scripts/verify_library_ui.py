import os
import pathlib
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from fastapi.testclient import TestClient
import uvicorn

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from app.server import app  # noqa: E402


def verify_numbers() -> None:
    c = TestClient(app)
    items = [it for it in c.get("/library").json()["items"] if it["is_builtin"]]
    assert len(items) == 25, f"Expected 25 builtin items, got {len(items)}"
    print(f"{'ID':<20} {'WIRES':>5} {'SPL':>4} {'CU_G':>8} {'COST_RS':>9} {'CMPLX':>6}")
    cars: dict[str, list[dict]] = {}
    for it in items:
        bm = it["benchmark"]
        print(
            f"{it['id']:<20} {bm['wires_count']:>5} {bm['splices_count']:>4} "
            f"{bm['copper_mass_g']:>8.2f} {bm['total_cost_rs']:>9.2f} {bm['complexity_score']:>6.1f}"
        )
        assert sum(conn["cavity_count"] for conn in it["spec"]["connectors"]) <= 16
        cars.setdefault(it["car"], []).append(it)

    for car, rows in cars.items():
        assert len(rows) == 5, f"{car}: expected 5 tiers"
        for i in range(4):
            a, b = rows[i]["benchmark"], rows[i + 1]["benchmark"]
            assert a["copper_mass_g"] > b["copper_mass_g"], f"{car} copper not decreasing"
            assert a["total_cost_rs"] > b["total_cost_rs"], f"{car} cost not decreasing"
            assert a["complexity_score"] >= b["complexity_score"], f"{car} complexity increased"

    for hid in ("swift_t1_worse", "creta_t3_good", "innova_t5_best"):
        sr = c.post("/api/scan", json={"harness_id": hid, "seed": 42}).json()
        assert sr["faults"]["total_faults"] == 0
        print(f"SCAN_OK: {hid} nets={len(sr['netlist']['nets'])} faults={sr['faults']['total_faults']}")


def find_browser() -> str | None:
    for c in [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]:
        if os.path.exists(c):
            return c
    return shutil.which("msedge") or shutil.which("chrome")


def capture_library_screenshots() -> None:
    out_dir = ROOT / "docs" / "screenshots" / "ui-v4"
    out_dir.mkdir(parents=True, exist_ok=True)
    browser = find_browser()
    if not browser:
        print("NO_BROWSER_FOUND")
        return

    port = 8769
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

    for w, h, name in [(1920, 1080, "library-filled-1920.png"), (1366, 768, "library-filled-1366.png")]:
        out_path = out_dir / name
        subprocess.run(
            [
                browser,
                "--headless=new",
                "--disable-gpu",
                f"--window-size={w},{h}",
                "--virtual-time-budget=3500",
                f"--screenshot={out_path}",
                f"http://127.0.0.1:{port}/?openLibrary=1",
            ],
            check=True,
            timeout=30,
        )
        print("SAVED:", out_path, out_path.stat().st_size)


if __name__ == "__main__":
    verify_numbers()
    capture_library_screenshots()
