"""Shared application state for the FastAPI service.

All trained models, the OOD detector + conformal abstainer, the
Mondrian conformal layers per target, and the precomputed Sobol
indices are loaded once at app startup so each ``/predict`` call has
deterministic latency (and so we don't pay 30 s of training on every
request).

The ``AppState`` dataclass is the single global handle; the FastAPI
``lifespan`` context (in ``main.py``) instantiates it on startup and
attaches it to the application so handlers can do
``request.app.state.cgem``.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

import cgem_ext
from cgem_ext.data.splits import effective_grid, split_by_maneuver
from cgem_ext.ood import ConformalAbstention, MahalanobisOOD
from cgem_ext.ood.exposure import ExposureOOD
from cgem_ext.surrogate import (
    TARGETS,
    MondrianSplitConformal,
    TargetSpec,
    TwoStageXGBSurrogate,
    XGBSurrogate,
    build_surrogate,
)

# ── Resolved paths ───────────────────────────────────────────────────


def _repo_root() -> Path:
    return Path(cgem_ext.__file__).resolve().parent.parent


def _resolve_dataset(repo_root: Path) -> Path:
    path = repo_root / "data" / "datasets" / "cgem_synthetic_v2.parquet"
    if not path.is_file():
        raise FileNotFoundError(
            f"Canonical dataset not found at {path}. Run "
            f"`python -m cgem_ext.data.generate_dataset` first."
        )
    return path


def _resolve_sensitivity_csv(repo_root: Path) -> Path | None:
    path = repo_root / "data" / "results" / "sensitivity" / "sobol_first_total.csv"
    return path if path.is_file() else None


# ── App-state container ──────────────────────────────────────────────


@dataclass
class AppState:
    package_version: str
    dataset_path: Path
    cgem_binary_sha256: str
    master_seed: int
    surrogates: dict[str, XGBSurrogate | TwoStageXGBSurrogate] = field(default_factory=dict)
    conformals: dict[str, MondrianSplitConformal] = field(default_factory=dict)
    ood_detector: ExposureOOD | MahalanobisOOD | None = None
    inline: AppState | None = None
    ood_abstainer: ConformalAbstention | None = None
    sensitivity_df: pd.DataFrame | None = None
    sensitivity_manifest: dict | None = None

    # ── Building ────────────────────────────────────────────────────

    @classmethod
    def build(cls) -> AppState:
        """Fit two grouped v2 models once at startup."""
        repo_root = _repo_root()
        dataset_path = _resolve_dataset(repo_root)
        df = pd.read_parquet(dataset_path)

        # Sidecar metadata gives us the binary SHA + master seed for
        # the /version endpoint.
        meta_path = dataset_path.with_suffix(".meta.json")
        meta = json.loads(meta_path.read_text()) if meta_path.is_file() else {}

        if hashlib.sha256(dataset_path.read_bytes()).hexdigest() != meta.get("parquet_sha256"):
            raise ValueError("v2 training data and manifest disagree")
        from aerobatic_profiles import PROFILE_DIR, PROFILES

        if set(meta["profiles"]) != set(PROFILES) or len(df) != 27 * len(PROFILES):
            raise ValueError("Incomplete v2 training grid")
        for key, (filename, _) in PROFILES.items():
            if (
                hashlib.sha256((PROFILE_DIR / filename).read_bytes()).hexdigest()
                != meta["profiles"][key]["sha256"]
            ):
                raise ValueError(f"Profile changed after v2 generation: {key}")
        df = effective_grid(df)
        train, cal, _test = split_by_maneuver(df, seed=meta["master_seed"])
        train_df, val_df = df.iloc[train], df.iloc[cal]
        state = cls._train(dataset_path, meta, train_df, val_df)
        state.inline = cls._train(
            dataset_path,
            meta,
            train_df.assign(input_kind="inline"),
            val_df.assign(input_kind="inline"),
        )

        # Historical Sobol estimates are explicitly labelled v1 in the API.
        sens_path = _resolve_sensitivity_csv(repo_root)
        if sens_path is not None:
            state.sensitivity_df = pd.read_csv(sens_path)
            manifest_path = sens_path.parent / "manifest.json"
            if manifest_path.is_file():
                state.sensitivity_manifest = json.loads(manifest_path.read_text())
        return state

    @classmethod
    def _train(
        cls, dataset_path: Path, meta: dict, train_df: pd.DataFrame, val_df: pd.DataFrame
    ) -> AppState:

        state = cls(
            package_version=getattr(cgem_ext, "__version__", "unknown"),
            dataset_path=dataset_path,
            cgem_binary_sha256=str(meta.get("binary_sha256", "")),
            master_seed=int(meta.get("master_seed", 42)),
        )

        # 1. OOD detector + conformal abstainer
        ood = ExposureOOD().fit(train_df)
        abstainer = ConformalAbstention(alpha=0.05).calibrate(ood.score(val_df))
        state.ood_detector = ood
        state.ood_abstainer = abstainer

        # 2. Surrogates + Mondrian conformal layers, per target
        for spec in TARGETS:
            model = build_surrogate(spec.name).fit(train_df)
            state.surrogates[spec.name] = model
            cp = state._fit_conformal(model, spec, val_df)
            if cp is not None:
                state.conformals[spec.name] = cp

        return state

    # ── Per-target conformal calibration ────────────────────────────

    @staticmethod
    def _fit_conformal(
        model: XGBSurrogate | TwoStageXGBSurrogate,
        spec: TargetSpec,
        val_df: pd.DataFrame,
    ) -> MondrianSplitConformal | None:
        cal = eligible_interval_rows(spec, val_df)
        min_total = 30 if spec.censored else 1
        if len(cal) < min_total:
            return None
        predictions = model.predict(cal)
        targets = cal[spec.name].to_numpy(dtype=float)
        with np.errstate(invalid="ignore", over="ignore"):
            finite = np.isfinite(np.abs(targets - predictions))
        if finite.sum() < min_total:
            return None
        return MondrianSplitConformal(alpha=0.05).fit(
            cal_predictions=predictions[finite],
            cal_targets=targets[finite],
            cal_strata=cal.loc[finite, "maneuver_category"],
            min_per_stratum=10,
        )


def eligible_interval_rows(spec: TargetSpec, frame: pd.DataFrame) -> pd.DataFrame:
    """Timing intervals apply to event-positive rows, not censored non-events."""
    if not spec.censored:
        return frame
    assert spec.event_column is not None
    return frame.loc[frame[spec.event_column] == 1]


__all__ = ["AppState"]
