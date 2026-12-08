"""USB serial communication utilities between laptop and ESP32 controller."""

import json
import logging
from typing import Any, Dict, List, Optional

from src import FEATURE_COLUMNS

logger = logging.getLogger(__name__)

REQUIRED_TELEMETRY_FIELDS = tuple(FEATURE_COLUMNS)


def list_available_serial_ports() -> List[Dict[str, str]]:
    """Enumerate available USB/COM serial ports using pyserial."""
    try:
        from serial.tools import list_ports

        return [
            {
                "device": port.device,
                "description": port.description or "Unknown serial device",
                "hwid": port.hwid or "",
            }
            for port in list_ports.comports()
        ]
    except ImportError:
        logger.warning("pyserial is not installed; cannot scan serial ports.")
        return []


def parse_telemetry_line(raw_line: str) -> Optional[Dict[str, Any]]:
    """Parse and validate a single JSON telemetry line received from the ESP32.

    Expected JSON keys:
        temperature_c, humidity_percent, mq135_analog_raw_0_1023,
        gp2y1010_analog_raw_0_1023, gp2y1010_relative_dust_index
    """
    if not raw_line or not raw_line.strip():
        return None

    text = raw_line.strip()
    if not text.startswith("{"):
        return None

    try:
        payload = json.loads(text)
    except json.JSONDecodeError as exc:
        logger.debug("Skipping malformed serial JSON line: %s (%s)", text, exc)
        return None

    if not isinstance(payload, dict):
        return None

    msg_type = payload.get("type", "telemetry")
    if msg_type != "telemetry":
        return {"type": msg_type, "raw": payload}

    missing = [col for col in REQUIRED_TELEMETRY_FIELDS if col not in payload]
    if missing:
        logger.warning("Telemetry packet missing field(s): %s", missing)
        return None

    reading: Dict[str, Any] = {"type": "telemetry"}
    for col in REQUIRED_TELEMETRY_FIELDS:
        val = payload.get(col)
        if val is None:
            return None
        try:
            reading[col] = float(val)
        except (TypeError, ValueError):
            logger.warning("Invalid numeric value for %s: %r", col, val)
            return None

    if "millis" in payload:
        reading["millis"] = payload["millis"]
    if "suggested_fan_command_pct" in payload:
        reading["suggested_fan_command_pct"] = payload["suggested_fan_command_pct"]

    return reading


class ESP32SerialClient:
    """Manages USB serial connection, telemetry reads, and fan-demand commands."""

    def __init__(self, port: str, baudrate: int = 115200, timeout: float = 1.5) -> None:
        self.port = port
        self.baudrate = int(baudrate)
        self.timeout = float(timeout)
        self._serial: Optional[Any] = None

    @property
    def is_connected(self) -> bool:
        return bool(self._serial is not None and getattr(self._serial, "is_open", False))

    def connect(self) -> None:
        """Open the USB serial connection to the ESP32."""
        import serial

        if self.is_connected:
            return
        self._serial = serial.Serial(self.port, baudrate=self.baudrate, timeout=self.timeout)
        logger.info("Connected to ESP32 on %s at %d baud", self.port, self.baudrate)

    def disconnect(self) -> None:
        """Close the USB serial connection safely."""
        if self._serial is not None:
            try:
                self._serial.close()
            finally:
                self._serial = None
            logger.info("Disconnected from ESP32 port %s", self.port)

    def read_telemetry(self) -> Optional[Dict[str, Any]]:
        """Read and parse one line from the serial buffer if available."""
        if not self.is_connected:
            raise RuntimeError("Serial port is not connected.")

        raw_bytes = self._serial.readline()
        if not raw_bytes:
            return None
        decoded = raw_bytes.decode("utf-8", errors="ignore")
        return parse_telemetry_line(decoded)

    def send_fan_command(self, fan_demand_percent: float) -> str:
        """Send a reference FAN=<percent> command to the ESP32 over USB serial."""
        if not self.is_connected:
            raise RuntimeError("Serial port is not connected.")

        clamped = max(30, min(100, int(round(fan_demand_percent))))
        cmd = f"FAN={clamped}\n"
        self._serial.write(cmd.encode("ascii"))
        logger.info("Sent serial command: %s", cmd.strip())
        return cmd.strip()
