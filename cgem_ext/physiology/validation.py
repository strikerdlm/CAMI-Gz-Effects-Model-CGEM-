"""Evaluation on independent, pseudonymous test pilots at a specified horizon."""

from __future__ import annotations

from collections.abc import Iterable

import numpy as np
import pandas as pd

from .engine import CHANNELS

COLUMNS = (
    "pilot_id",
    "run_id",
    "endpoint",
    "follow_up_s",
    "observed_s",
    "probability",
    "predicted_s",
)


def evaluate_pilots(
    records: pd.DataFrame,
    *,
    development_pilots: Iterable[str],
    horizon_s: float,
    seed: int = 42,
    replicates: int = 2000,
) -> dict[str, dict]:
    """Score one locked model at one horizon, resampling pilots with all their runs.

    Supply probabilities for the same horizon. Missing observed_s is right censoring
    at follow_up_s. Early withdrawals before the horizon without an event have
    unknown status. This is a complete-case diagnostic, without a censoring model.
    """
    if not np.isfinite(horizon_s) or horizon_s <= 0 or replicates < 2:
        raise ValueError("Require a positive horizon and at least two bootstrap draws")
    if records.empty or not set(COLUMNS).issubset(records.columns):
        raise ValueError(f"Require records with {COLUMNS}")
    data = records.loc[:, list(COLUMNS)].copy()
    for col in ("pilot_id", "run_id"):
        if data[col].isna().any():
            raise ValueError("Identifiers must be present")
        data[col] = data[col].astype(str).str.strip()
        if data[col].eq("").any():
            raise ValueError("Identifiers must be nonblank")
    if set(data.pilot_id) & {str(p).strip() for p in development_pilots}:
        raise ValueError("Pilot overlap between development and test")
    if (
        not data.endpoint.isin(CHANNELS).all()
        or data.duplicated(["pilot_id", "run_id", "endpoint"]).any()
    ):
        raise ValueError("Unknown endpoint or duplicate observation")
    follow, observed, probability, prediction = (
        data[k].to_numpy(dtype=float, na_value=np.nan) for k in COLUMNS[3:]
    )
    if (
        not np.isfinite([follow, probability]).all()
        or (follow <= 0).any()
        or ((probability < 0) | (probability > 1)).any()
        or np.isinf(observed).any()
        or np.isinf(prediction).any()
        or (observed > follow).any()
        or (observed < 0).any()
        or (prediction < 0).any()
    ):
        raise ValueError("Invalid follow-up, probability, or event time")
    known_event = observed <= horizon_s
    known_status = known_event | (follow >= horizon_s)
    paired = known_event & (prediction <= horizon_s)
    data["known"] = known_status
    data["event"] = known_event
    data["timed"] = paired
    data["brier"] = np.where(known_status, (probability - known_event) ** 2, np.nan)
    data["calibration_bias"] = np.where(known_status, probability - known_event, np.nan)
    data["timing_mae_s"] = np.where(paired, np.abs(prediction - observed), np.nan)
    data["timing_bias_s"] = np.where(paired, prediction - observed, np.nan)
    rng = np.random.default_rng(seed)
    results = {}
    for endpoint, frame in data.groupby("endpoint", sort=True):
        by_pilot = frame.groupby("pilot_id", sort=True)
        n = by_pilot.ngroups
        weights = rng.multinomial(n, np.full(n, 1 / n), size=replicates)
        metrics: dict = {
            "horizon_s": horizon_s,
            "pilots": n,
            "rows": len(frame),
            "unknown_status": int((~frame.known).sum()),
            "events": int(frame.event.sum()),
            "timed_pairs": int(frame.timed.sum()),
        }
        for key in ("brier", "calibration_bias", "timing_mae_s", "timing_bias_s"):
            grouped = by_pilot[key]
            sums = grouped.sum().to_numpy()
            counts = grouped.count().to_numpy()
            totals = weights @ counts
            ok = totals > 0
            values = (weights @ sums)[ok] / totals[ok]
            metrics[key] = {
                "estimate": float(sums.sum() / counts.sum()) if counts.sum() else None,
                "pilot_bootstrap_95pct": np.quantile(values, [0.025, 0.975]).tolist()
                if (counts > 0).sum() >= 2 and len(values) > 1
                else None,
                "usable_draws": int(ok.sum()),
            }
        results[str(endpoint)] = metrics
    return results
