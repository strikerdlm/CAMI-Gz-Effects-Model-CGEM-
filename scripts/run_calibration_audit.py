"""Offline RF-002 audit of synthetic CGEM, not human or operational validation.

Run from the repo root: python -m scripts.run_calibration_audit > audit.json
"""
from __future__ import annotations

import hashlib
import json
from importlib.metadata import version
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost

from cgem_ext.api.state import AppState, eligible_interval_rows
from cgem_ext.data.splits import stratified_split
from cgem_ext.surrogate import TARGETS, build_surrogate


def split_by_maneuver(
    frame: pd.DataFrame, *, seed: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Disjoint maneuver IDs; allocate group counts within each category."""
    groups = frame[["maneuver", "maneuver_category"]].drop_duplicates()
    if groups.isna().any().any() or groups["maneuver"].duplicated().any():
        raise ValueError("Each maneuver must belong to exactly one known category")
    rng = np.random.default_rng(seed)
    partition: dict[str, int] = {}
    for _, stratum in groups.groupby("maneuver_category", sort=True):
        names = rng.permutation(sorted(stratum["maneuver"]))
        n = len(names)
        n_test = max(1, round(n * 0.15)) if n >= 3 else 0
        n_cal = max(1, round(n * 0.15)) if n >= 3 else 0
        for idx, name in enumerate(names):
            partition[name] = 0 if idx < n - n_test - n_cal else 1 if idx < n - n_test else 2
    assignments = frame["maneuver"].map(partition).to_numpy()
    indices = tuple(np.flatnonzero(assignments == i) for i in range(3))
    if any(len(idx) == 0 for idx in indices):
        raise ValueError("Not enough maneuvers for train, calibration and test")
    return indices[0], indices[1], indices[2]


def _summarize(
    rows: pd.DataFrame, truth: np.ndarray, lo: np.ndarray, hi: np.ndarray, mask: np.ndarray,
) -> dict:
    usable = mask & np.isfinite(truth) & np.isfinite(lo) & np.isfinite(hi)
    n = int(usable.sum())
    contained = int(((lo <= truth) & (truth <= hi) & usable).sum())
    return {
        "eligible_rows": int(mask.sum()),
        "evaluated_rows": n,
        "unique_maneuvers_evaluated": int(rows.loc[usable, "maneuver"].nunique()),
        "contained_rows": contained,
        "coverage": contained / n if n else None,
        "mean_interval_width": float(np.mean(hi[usable] - lo[usable])) if n else None,
    }


def custom_input_overlap(train: pd.DataFrame, cal: pd.DataFrame, test: pd.DataFrame) -> dict:
    """Count repeated custom-arm settings in the external-profile grid.

    custom() reads gtm but only the internal centrifuge summary uses it.
    Match physical inputs before looking at any outcomes. Then check for
    discordant targets within each set of distinct multiplier tiers.
    """
    inputs = [
        "maneuver", "dehydration_level", "gsuit_max_psi",
        "gsuit_coverage_fraction", "agsm_effectiveness", "pbg_max_mmhg",
    ]
    parts = [part.loc[part["arm"] == "custom"] for part in (train, cal, test)]
    if any(part[inputs].isna().any().any() for part in parts):
        raise ValueError("Custom input matching requires complete settings")
    keys = [pd.MultiIndex.from_frame(part[inputs]) for part in parts]
    grouped = pd.concat(parts).groupby(inputs, sort=False)
    repeated = grouped["g_tolerance_multiplier"].nunique() > 1
    unique_counts = grouped[[spec.name for spec in TARGETS]].nunique(dropna=False)
    return {
        "matching_inputs": inputs,
        "custom_rows_train_calibration_test": list(map(len, parts)),
        "groups_with_multiple_multipliers": int(repeated.sum()),
        "groups_with_discordant_targets": int((repeated & unique_counts.gt(1).any(axis=1)).sum()),
        "calibration_rows_matching_training_inputs": int(keys[1].isin(keys[0]).sum()),
        "test_rows_matching_training_inputs": int(keys[2].isin(keys[0]).sum()),
    }


def evaluate(train: pd.DataFrame, cal: pd.DataFrame, test: pd.DataFrame) -> dict:
    by_target = {}
    for spec in TARGETS:
        model = build_surrogate(spec.name).fit(train)
        cp = AppState._fit_conformal(model, spec, cal)
        rows = eligible_interval_rows(spec, test)
        stratum = rows["maneuver_category"].to_numpy(dtype=str)
        truth = rows[spec.name].to_numpy(dtype=float)
        scope = np.full(len(rows), "unavailable", dtype=object)
        lo = np.full(len(rows), np.nan)
        hi = np.full(len(rows), np.nan)
        if cp is not None and not rows.empty:
            lo, hi = cp.predict_interval(
                test_predictions=model.predict(rows), test_strata=stratum,
            )
            usable = np.isfinite(lo) & np.isfinite(hi)
            scope[usable] = [cp.interval_provenance(s).scope for s in stratum[usable]]
        categories = sorted(set(cal["maneuver_category"]) | set(test["maneuver_category"]))
        by_target[spec.name] = {
            "unit": spec.units,
            "eligibility": "event_positive_finite_scores" if spec.censored else "finite_scores",
            "candidate_calibration_rows": len(eligible_interval_rows(spec, cal)),
            "nominal_coverage": 0.95,
            "overall": _summarize(rows, truth, lo, hi, np.ones(len(rows), dtype=bool)),
            "by_actual_scope": {
                p: _summarize(rows, truth, lo, hi, scope == p)
                for p in ("category", "global", "unavailable")
            },
            "by_category": {
                s: {
                    **_summarize(rows, truth, lo, hi, stratum == s),
                    "calibration": vars(cp.interval_provenance(s)) if cp is not None else {
                        "scope": "unavailable", "n_calibration": None,
                        "category_n_calibration": None,
                    },
                }
                for s in categories
            },
        }
    ids = [set(x["maneuver"]) for x in (train, cal, test)]
    return {
        "rows_train_calibration_test": [len(x) for x in (train, cal, test)],
        "maneuvers_train_calibration_test": list(map(len, ids)),
        "maneuver_overlap_counts": {
            "train_calibration": len(ids[0] & ids[1]),
            "train_test": len(ids[0] & ids[2]),
            "calibration_test": len(ids[1] & ids[2]),
        },
        "custom_input_overlap": custom_input_overlap(train, cal, test),
        "targets": by_target,
    }


def main() -> None:
    root = Path(__file__).resolve().parents[1]
    dataset = root / "data/datasets/cgem_synthetic_v1.parquet"
    metadata = dataset.with_suffix(".meta.json")
    meta = json.loads(metadata.read_text())
    seed = int(meta["master_seed"])
    frame = pd.read_parquet(dataset)
    baseline = stratified_split(frame, seed=seed)
    # Restrict the sensitivity run to the same admissible source rows as production.
    admissible = frame.iloc[np.sort(np.r_[baseline.train_idx, baseline.val_idx, baseline.test_idx])]
    train, cal, test = split_by_maneuver(admissible, seed=seed)
    print(json.dumps({
        "dataset": dataset.name,
        "dataset_sha256": hashlib.sha256(dataset.read_bytes()).hexdigest(),
        "sidecar_sha256": hashlib.sha256(metadata.read_bytes()).hexdigest(),
        "seed": seed,
        "software": {
            **{p: version(p) for p in ["numpy", "pandas", "scikit-learn", "pyarrow"]},
            "xgboost": xgboost.__version__,
        },
        "limitations": (
            "Synthetic oracle reproduction only; timing is event-conditional. "
            "One disjoint maneuver split is a sensitivity analysis, not a "
            "group-level conformal guarantee or human/operational validation."
        ),
        "production_row_split_refit": evaluate(*baseline.apply(frame)),
        "held_out_maneuver_sensitivity": evaluate(
            admissible.iloc[train], admissible.iloc[cal], admissible.iloc[test],
        ),
    }, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
