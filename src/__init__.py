"""EcoHoods-ML Phase 1 Software Package.

Fixed three-sensor scope:
- DHT11: temperature_c, humidity_percent
- MQ-135: mq135_analog_raw_0_1023
- GP2Y1010AU0F: gp2y1010_analog_raw_0_1023, gp2y1010_relative_dust_index
"""

from pathlib import Path

__version__ = "0.1.0"

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RAW_DATASET_PATH = (
    PROJECT_ROOT / "dataset" / "raw" / "EcoHoods_Three_Sensor_Final_Scope_Starter.csv"
)
DEFAULT_PROCESSED_DIR = PROJECT_ROOT / "dataset" / "processed"
DEFAULT_MODEL_PATH = PROJECT_ROOT / "models" / "random_forest_ecohoods.joblib"
DEFAULT_RESULTS_DIR = PROJECT_ROOT / "results"

FEATURE_COLUMNS = [
    "temperature_c",
    "humidity_percent",
    "mq135_analog_raw_0_1023",
    "gp2y1010_analog_raw_0_1023",
    "gp2y1010_relative_dust_index",
]

TARGET_COLUMN = "activity_label"

ACTIVITY_CLASSES = [
    "Idle",
    "Low",
    "Medium",
    "High",
    "Very High",
]

FEATURE_BOUNDS = {
    "temperature_c": (-10.0, 80.0),
    "humidity_percent": (0.0, 100.0),
    "mq135_analog_raw_0_1023": (0.0, 1023.0),
    "gp2y1010_analog_raw_0_1023": (0.0, 1023.0),
    "gp2y1010_relative_dust_index": (0.0, 500.0),
}

SYNTHETIC_LIMITATION_NOTICE = (
    "DEVELOPMENT DATA ONLY: Dataset contains SYNTHETIC_PLACEHOLDER readings. "
    "Results do not represent validated real-world sensor performance."
)
