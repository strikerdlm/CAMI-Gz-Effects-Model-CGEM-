"""Training, calibration and testing use independent maneuvers."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from aerobatic_profiles import PROFILES
from cgem_ext.api.inference import build_inference_row
from cgem_ext.api.main import _predict_one
from cgem_ext.api.schemas import ManeuverDescriptors, PilotConfigRequest, PredictionRequest
from cgem_ext.api.state import AppState
from cgem_ext.data.generate_dataset import generate
from cgem_ext.data.splits import effective_grid, split_by_maneuver
from cgem_ext.ood.features import extract_features


@pytest.fixture(scope="module")
def frame() -> pd.DataFrame:
    path = Path(__file__).resolve().parents[1] / "data/datasets/cgem_synthetic_v2.parquet"
    return pd.read_parquet(path)


def test_v2_maneuvers_are_disjoint(frame: pd.DataFrame) -> None:
    assert len(frame) == 1944
    assert frame.status.eq("ok").all()
    assert frame.groupby("maneuver").size().eq(27).all()
    unique = effective_grid(frame)
    assert len(unique) == 1728
    splits = split_by_maneuver(unique, seed=42)
    names = [set(unique.iloc[x].maneuver) for x in splits]
    assert list(map(len, names)) == [50, 11, 11]
    assert set.union(*names) == set(PROFILES)
    encoded = extract_features(unique)
    assert "g_tolerance_multiplier" not in encoded and "cm_ordinal" not in encoded
    assert not encoded.duplicated().any()
    assert not any(str(col).startswith(("event_", "time_to_")) for col in encoded)


def test_custom_alias_matches_preset(frame: pd.DataFrame) -> None:
    keys = ["maneuver", "countermeasures_label"]
    alias = frame.loc[frame.who_profile.isna() & frame.dehydration_level.eq(0)].sort_values(keys)
    preset = frame.loc[frame.who_profile.eq(2)].sort_values(keys)
    assert len(alias) == len(preset) == 216
    cols = frame.columns.difference(["row_id", "arm", "who_profile", "row_seed"])
    pd.testing.assert_frame_equal(
        alias[cols].reset_index(drop=True), preset[cols].reset_index(drop=True)
    )
    np.testing.assert_array_equal(extract_features(alias), extract_features(preset))


def test_train_serve_consistency(frame: pd.DataFrame) -> None:
    ref = frame.loc[frame.who_profile.eq(2) & frame.countermeasures_label.eq("none")].sort_values(
        "maneuver"
    )
    rows = [
        build_inference_row(
            PredictionRequest(
                maneuver=ManeuverDescriptors(maneuver=m),
                pilot=PilotConfigRequest(g_tolerance_multiplier=1.15, dehydration_level=0.7),
            )
        )[0]
        for m in ref.maneuver
    ]
    np.testing.assert_array_equal(
        extract_features(pd.concat(rows, ignore_index=True)), extract_features(ref)
    )
    assert len(extract_features(ref.assign(input_kind="inline")).columns) == 15
    assert len(extract_features(ref).columns) == 28
    with pytest.raises(ValueError):
        extract_features(pd.concat([ref, ref.assign(input_kind="inline")], ignore_index=True))


def test_cannot_replace_frozen_dataset(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="frozen"):
        generate(output_path=tmp_path / "cgem_synthetic_v1.parquet", workers=1)


def test_frontend_endpoints_match_native_exposures(repo_root: Path, frame: pd.DataFrame) -> None:
    manifest = json.loads((repo_root / "frontend/src/data/maneuvers.json").read_text())
    by_id = frame.drop_duplicates("maneuver").set_index("maneuver")
    assert {m["id"] for m in manifest} == set(by_id.index)
    for record in manifest:
        row = by_id.loc[record["id"]]
        assert record["input_kind"] == row["input_kind"]
        assert record["total_duration_s"] == pytest.approx(row["profile_duration_s"])
        assert record["onset_rate_g_per_s"] == pytest.approx(row["dgdt_max_g_per_s"])
        actual = np.concatenate(
            [
                np.linspace(s["start_nz"], s["nz"], s["duration_ms"] + 1)[1:]
                for s in record["samples"]
            ]
        )
        assert np.min(actual) == pytest.approx(row["g_min"], abs=1e-7)
        assert np.max(actual) == pytest.approx(row["g_max"], abs=1e-7)


@pytest.mark.slow
def test_real_service_trains_distinct_models() -> None:
    state = AppState.build()
    assert state.inline
    for md in (
        ManeuverDescriptors(maneuver="outside_inside_vert8"),
        ManeuverDescriptors(g_peak_abs=6, dgdt_max_g_per_s=7.8, profile_duration_s=42),
    ):
        response = _predict_one(state, PredictionRequest(maneuver=md))
        assert len(response.targets) == 5
        assert all(np.isfinite(t.point) for t in response.targets)
        assert all(t.event_probability is not None for t in response.targets if t.censored)
    assert state.surrogates["hlap_min"].fit_info.n_train == 1200
