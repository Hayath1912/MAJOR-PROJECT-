"""Vercel build script: trains Random Forest baseline, builds Vite UI, and stages CDN assets."""

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def run(cmd: list[str], cwd: Path = ROOT) -> None:
    print(f"[build_vercel] Running: {' '.join(cmd)}")
    subprocess.run(cmd, cwd=str(cwd), check=True)


def main() -> None:
    # 1. Generate models/random_forest_ecohoods.joblib & results/evaluation_report.json
    run([sys.executable, "-m", "src.train_model"])
    run([sys.executable, "-m", "src.evaluate_model"])

    # 2. Build Vite React + Three.js production bundle into frontend/dist
    npm_exe = "npm.cmd" if os.name == "nt" else "npm"
    frontend_dir = ROOT / "frontend"
    run([npm_exe, "install"], cwd=frontend_dir)
    run([npm_exe, "run", "build"], cwd=frontend_dir)

    # 3. Copy built static assets to public/ so Vercel CDN serves /, /assets/*, /images/*
    public_dir = ROOT / "public"
    if public_dir.exists():
        shutil.rmtree(public_dir)
    shutil.copytree(frontend_dir / "dist", public_dir)

    # 4. On Vercel builds, prune node_modules and dist so serverless Python bundle stays lean
    if os.environ.get("VERCEL"):
        for cleanup_dir in (frontend_dir / "node_modules", frontend_dir / "dist"):
            if cleanup_dir.exists():
                shutil.rmtree(cleanup_dir)

    print("[build_vercel] Build and static CDN staging completed.")


if __name__ == "__main__":
    main()
