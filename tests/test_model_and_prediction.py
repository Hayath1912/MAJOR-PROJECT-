"""Unit tests for train_model.py, evaluate_model.py, and prediction.py."""

import pytest

from src import ACTIVITY_CLASSES, DEFAULT_RAW_DATASET_PATH
from src.prediction import EcoHoodsPredictor
from src.train_model import train_random_forest


def test_train_evaluate_save_and_predict_roundtrip(tmp_path):
    model_file = tmp_path / "rf_test.joblib"
    processed_dir = tmp_path / "processed"
    results_dir = tmp_path / "results"

    summary = train_random_forest(
        csv_path=DEFAULT_RAW_DATASET_PATH,
        model_output_path=model_file,
        processed_dir=processed_dir,
        results_dir=results_dir,
        n_estimators=50,
        random_state=42,
    )

    assert model_file.exists()
    assert (processed_dir / "train_processed.csv").exists()
    assert (processed_dir / "test_processed.csv").exists()
    assert (results_dir / "evaluation_report.json").exists()
    assert (results_dir / "classification_report.csv").exists()
    assert (results_dir / "confusion_matrix.png").exists()

    ev = summary["evaluation"]
    assert ev["is_synthetic_placeholder"] is True
    assert len(ev["confusion_matrix"]) == 5
    assert ev["metrics"]["accuracy"] >= 0.80

    predictor = EcoHoodsPredictor(model_file)
    pred = predictor.predict_one(
        {
            "temperature_c": 24.5,
            "humidity_percent": 44.0,
            "mq135_analog_raw_0_1023": 180,
            "gp2y1010_analog_raw_0_1023": 850,
            "gp2y1010_relative_dust_index": 10.0,
        }
    )
    assert pred["predicted_activity"] in ACTIVITY_CLASSES
    assert pytest.approx(sum(pred["class_probabilities"].values()), abs=1e-2) == 1.0
    assert pred["is_synthetic_trained"] is True
