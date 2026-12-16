"""Offline grouped evaluation of v2. Run with python -m scripts.benchmark_exposures."""

from __future__ import annotations

import json
from importlib.metadata import version

import numpy as np
import pandas as pd
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.model_selection import LeaveOneGroupOut

from cgem_ext.api.state import AppState
from cgem_ext.data.splits import effective_grid, split_by_maneuver
from cgem_ext.ood.features import extract_features
from cgem_ext.surrogate import TARGETS


def classification(y: np.ndarray, p: np.ndarray) -> dict:
    return {
        "events": int(y.sum()),
        "mean_probability": float(p.mean()),
        "observed_fraction": float(y.mean()),
        "brier": float(np.mean((y - p) ** 2)),
        "auroc": float(roc_auc_score(y, p)) if len(np.unique(y)) == 2 else None,
        "average_precision": float(average_precision_score(y, p)) if y.sum() else None,
    }


def ablation(df: pd.DataFrame) -> dict:
    """Same training rows and learner, holding out one entire maneuver each fold."""
    y = df.event_gloc.to_numpy()
    groups = df.maneuver.to_numpy()
    basic = extract_features(df.assign(input_kind="inline")).to_numpy()
    full = extract_features(df).to_numpy()
    predictions = np.full((2, len(y)), np.nan)
    for train, test in LeaveOneGroupOut().split(full, y, groups):
        for j, x in enumerate((basic, full)):
            model = ExtraTreesClassifier(
                n_estimators=160, random_state=42, n_jobs=1, max_features=1.0
            )
            model.fit(x[train], y[train])
            predictions[j, test] = model.predict_proba(x[test])[:, 1]
    diffs = np.diff((predictions - y) ** 2, axis=0)[0]
    paired = pd.Series(diffs).groupby(groups).mean().to_numpy()
    means = np.random.default_rng(42).choice(paired, size=(10000, len(paired))).mean(axis=1)
    return {
        "endpoint": "event_gloc",
        "folds": len(paired),
        "rows": len(df),
        "basic": classification(y, predictions[0]),
        "exposure": classification(y, predictions[1]),
        "brier_difference": float(diffs.mean()),
        "group_bootstrap_95pct_fixed_predictions": np.quantile(means, [0.025, 0.975]).tolist(),
        "improved": int((paired < 0).sum()),
        "worse": int((paired > 0).sum()),
    }


def evaluate(state: AppState, test: pd.DataFrame) -> dict:
    results = {}
    for spec in TARGETS:
        model = state.surrogates[spec.name]
        pred = model.predict(test)
        truth = test[spec.name].to_numpy(dtype=float)
        mask = np.isfinite(truth)
        metrics = {}
        if spec.censored:
            y = test[spec.event_column].to_numpy()
            metrics.update(classification(y, model.predict_event_probability(test)))
            assert np.array_equal(mask, y == 1)
        err = pred[mask] - truth[mask]
        metrics.update(
            {
                "eligible": int(mask.sum()),
                "mae": float(np.abs(err).mean()) if len(err) else None,
                "bias": float(err.mean()) if len(err) else None,
                "interval_coverage": None,
            }
        )
        if spec.name in state.conformals and mask.any():
            strata = (
                test.maneuver_category.to_numpy()
                if state.inline
                else np.repeat("unregistered", len(test))
            )
            lo, hi = state.conformals[spec.name].predict_interval(
                test_predictions=pred, test_strata=strata
            )
            usable = mask & np.isfinite(lo) & np.isfinite(hi)
            if usable.any():
                metrics["interval_coverage"] = float(((truth >= lo) & (truth <= hi))[usable].mean())
                metrics["interval_n"] = int(usable.sum())
        results[spec.name] = metrics
    return results


def benchmark() -> dict:
    state = AppState.build()
    df = effective_grid(pd.read_parquet(state.dataset_path))
    idx = split_by_maneuver(df, seed=state.master_seed)
    groups = [sorted(df.iloc[i].maneuver.unique().tolist()) for i in idx]
    assert len({g for group in groups for g in group}) == sum(map(len, groups))
    test = df.iloc[idx[-1]]
    assert state.inline
    return {
        "dataset": state.dataset_path.name,
        "versions": {k: version(k) for k in ("numpy", "xgboost", "scikit-learn")},
        "train_cal_test": groups,
        "xgb_held_out_rows": len(test),
        "xgb_inline": evaluate(state.inline, test.assign(input_kind="inline")),
        "xgb_full": evaluate(state, test),
        "extra_trees_leave_one_maneuver_out": ablation(df),
    }


if __name__ == "__main__":
    print(json.dumps(benchmark(), indent=2, allow_nan=False))
