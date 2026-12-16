"""Shrinkage covariance for correlated v2 time-above-threshold descriptors."""

from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.covariance import LedoitWolf
from sklearn.preprocessing import StandardScaler

from .features import extract_features


class ExposureOOD:
    def fit(self, df: pd.DataFrame) -> ExposureOOD:
        self.scaler = StandardScaler()
        self.model = LedoitWolf().fit(self.scaler.fit_transform(extract_features(df)))
        return self

    def score(self, df: pd.DataFrame) -> np.ndarray:
        return self.model.mahalanobis(self.scaler.transform(extract_features(df)))
