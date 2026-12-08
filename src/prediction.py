"""Model loading and single-sample / batch inference for EcoHoods-ML."""

import logging
from pathlib import Path
from typing import Any, Dict, Mapping, Union

import joblib
import pandas as pd

from src import ACTIVITY_CLASSES, DEFAULT_MODEL_PATH, SYNTHETIC_LIMITATION_NOTICE
from src.feature_engineering import build_feature_vector, select_model_features

logger = logging.getLogger(__name__)


class EcoHoodsPredictor:
    """Loads a saved Random Forest + preprocessor artifact and predicts cooking activity."""

    def __init__(self, model_path: Union[str, Path] = DEFAULT_MODEL_PATH) -> None:
        self.model_path = Path(model_path)
        if not self.model_path.exists():
            raise FileNotFoundError(f"Model artifact not found at: {self.model_path}")

        self.artifact: Dict[str, Any] = joblib.load(self.model_path)
        self.classifier = self.artifact["classifier"]
        self.preprocessor = self.artifact["preprocessor"]
        self.is_synthetic_placeholder = bool(
            self.artifact.get("is_synthetic_placeholder", True)
        )
        self.limitation_notice = self.artifact.get(
            "limitation_notice", SYNTHETIC_LIMITATION_NOTICE
        )

    def predict_one(self, reading: Mapping[str, Union[int, float]]) -> Dict[str, Any]:
        """Predict cooking activity label and class probabilities for a single reading."""
        feature_df = build_feature_vector(reading)
        X_transformed = self.preprocessor.transform(feature_df)

        pred_label = str(self.classifier.predict(X_transformed)[0])
        probs_arr = self.classifier.predict_proba(X_transformed)[0]

        probabilities = {cls: 0.0 for cls in ACTIVITY_CLASSES}
        for cls_name, prob in zip(self.classifier.classes_, probs_arr):
            probabilities[str(cls_name)] = round(float(prob), 4)

        return {
            "predicted_activity": pred_label,
            "class_probabilities": probabilities,
            "features_used": feature_df.iloc[0].to_dict(),
            "is_synthetic_trained": self.is_synthetic_placeholder,
            "limitation_notice": self.limitation_notice,
        }

    def predict_batch(self, df: pd.DataFrame) -> pd.DataFrame:
        """Predict cooking activity labels for all rows in a DataFrame."""
        features_df = select_model_features(df)
        X_transformed = self.preprocessor.transform(features_df)
        preds = self.classifier.predict(X_transformed)

        out = df.copy()
        out["predicted_activity"] = preds
        return out
