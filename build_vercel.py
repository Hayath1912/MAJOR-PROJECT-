"""Vercel build script: builds Vite UI and stages static CDN assets under public/."""

import os
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def run(cmd: list[str], cwd: Path = ROOT) -> None:
    print(f"[build_vercel] Running: {' '.join(cmd)}")
    subprocess.run(cmd, cwd=str(cwd), check=True)


def main() -> None:
    model_path = ROOT / "models" / "random_forest_ecohoods.joblib"
    report_path = ROOT / "results" / "evaluation_report.json"
    if not model_path.exists() or not report_path.exists():
        raise FileNotFoundError(
            "Pre-trained Random Forest artifact or evaluation_report.json missing from deployment."
        )

    # Build Vite React + Three.js production bundle into frontend/dist
    npm_exe = "npm.cmd" if os.name == "nt" else "npm"
    frontend_dir = ROOT / "frontend"
    run([npm_exe, "install"], cwd=frontend_dir)
    run([npm_exe, "run", "build"], cwd=frontend_dir)

    # Copy built static assets to public/ so Vercel CDN serves /, /assets/*, /images/*
    public_dir = ROOT / "public"
    if public_dir.exists():
        shutil.rmtree(public_dir)
    shutil.copytree(frontend_dir / "dist", public_dir)

    # On Vercel builds, prune only node_modules so serverless Python bundle stays lean
    # while keeping frontend/dist available for FastAPI static serving
    if os.environ.get("VERCEL"):
        node_modules = frontend_dir / "node_modules"
        if node_modules.exists():
            shutil.rmtree(node_modules)

    print("[build_vercel] Build and static CDN staging completed.")


if __name__ == "__main__":
    main()
