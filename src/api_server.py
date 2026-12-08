"""FastAPI backend serving the EcoHoods Digital Twin API and built React + Three.js frontend."""

import logging
import os
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
import uvicorn

from src import PROJECT_ROOT
from src.digital_twin_state import EcoHoodsDigitalTwinState
from src.serial_communication import list_available_serial_ports

logger = logging.getLogger(__name__)

app = FastAPI(
    title="EcoHoods Digital Twin API",
    description="Unified Python ML, environmental simulation, and ESP32 serial backend.",
    version="1.0.0",
)

_raw_origins = os.environ.get("ALLOWED_ORIGINS", "*").strip()
_allowed_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()] or ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=("*" not in _allowed_origins),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    return Response(status_code=204)

twin_state = EcoHoodsDigitalTwinState()

FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"


class ControlsPayload(BaseModel):
    stove_on: Optional[bool] = None
    cooking_intensity: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    smoke_intensity: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    time_speed: Optional[float] = Field(default=None, ge=0.25, le=10.0)


class StepPayload(BaseModel):
    dt_seconds: float = Field(default=0.5, ge=0.05, le=5.0)
    sync_mode: Optional[str] = None
    sync_controls: Optional[dict] = None
    sync_sensors: Optional[dict] = None


class ModePayload(BaseModel):
    mode: str


class SerialConnectPayload(BaseModel):
    port: str
    baudrate: int = 115200


@app.get("/api/health")
def health():
    snap = twin_state.get_snapshot()
    return {
        "status": "healthy",
        "mode": snap["mode"],
        "model_loaded": snap["model_status"]["loaded"],
        "model_filename": snap["model_status"]["model_filename"],
    }


@app.get("/api/state")
def get_state():
    return twin_state.get_snapshot()


@app.post("/api/sim/controls")
def set_sim_controls(payload: ControlsPayload):
    try:
        return twin_state.update_controls(
            stove_on=payload.stove_on,
            cooking_intensity=payload.cooking_intensity,
            smoke_intensity=payload.smoke_intensity,
            time_speed=payload.time_speed,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.post("/api/sim/step")
def step_simulation(payload: StepPayload):
    return twin_state.step(
        dt_seconds=payload.dt_seconds,
        sync_mode=payload.sync_mode,
        sync_controls=payload.sync_controls,
        sync_sensors=payload.sync_sensors,
    )


@app.post("/api/sim/reset")
def reset_simulation():
    return twin_state.reset()


@app.post("/api/mode")
def change_mode(payload: ModePayload):
    try:
        return twin_state.set_mode(payload.mode)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/model/info")
def get_model_info():
    return twin_state.get_model_and_evaluation_info()


@app.get("/api/firmware")
def get_firmware():
    try:
        return twin_state.get_firmware_source()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.get("/api/serial/ports")
def serial_ports():
    return {"ports": list_available_serial_ports()}


@app.post("/api/serial/connect")
def serial_connect(payload: SerialConnectPayload):
    try:
        return twin_state.connect_serial(port=payload.port, baudrate=payload.baudrate)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to connect: {exc}") from exc


@app.post("/api/serial/disconnect")
def serial_disconnect():
    return twin_state.disconnect_serial()


PUBLIC_DIR = PROJECT_ROOT / "public"
STATIC_ROOT = FRONTEND_DIST if FRONTEND_DIST.exists() else PUBLIC_DIR

# Serve built React + Three.js production bundle locally or on Vercel
if STATIC_ROOT.exists():
    assets_dir = STATIC_ROOT / "assets"
    images_dir = STATIC_ROOT / "images"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")
    if images_dir.exists():
        app.mount("/images", StaticFiles(directory=str(images_dir)), name="images")

    @app.get("/")
    def serve_root():
        return FileResponse(str(STATIC_ROOT / "index.html"))

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = (STATIC_ROOT / full_path).resolve()
        if str(candidate).startswith(str(STATIC_ROOT.resolve())) and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(STATIC_ROOT / "index.html"))


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    port = int(os.environ.get("PORT", "8000"))
    host = os.environ.get("HOST", "0.0.0.0" if "PORT" in os.environ else "127.0.0.1")
    print("=" * 68)
    print("  ECOHOODS — 3D DIGITAL TWIN & AI VENTILATION SIMULATOR")
    print(f"  Open: http://{host}:{port}")
    print(f"  API Docs: http://{host}:{port}/docs")
    print("=" * 68)
    uvicorn.run("src.api_server:app", host=host, port=port, reload=False)


if __name__ == "__main__":
    main()
