"""CGEM 1.1.0.1 compatibility, research isolation and telemetry contracts."""

from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from aerobatic_profiles import PROFILE_DIR, PROFILES, RATE_SOURCES, Sample, load_profile, to_ramps
from cgem_ext.api.main import create_app
from cgem_ext.api.state import AppState
from cgem_ext.exposure import descriptors
from cgem_ext.physiology import (
    EXPERIMENTAL,
    REFERENCE,
    Oxygen,
    Research,
    Signal,
    simulate_profile,
    simulate_trace,
)
from cgem_ext.physiology.validation import COLUMNS, evaluate_pilots
from cgem_wrapper import (
    PilotConfig,
    _parse_centrifuge_output,
    run_cgem_centrifuge,
    run_cgem_for_profile,
)

VERTICAL = "outside_inside_vert8"


def test_reference_hashes(repo_root: Path) -> None:
    evidence = json.loads((repo_root / "docs/validation/python_parity.json").read_text())
    for path in [
        "src/cgem.f",
        "cgem",
        "data/datasets/cgem_synthetic_v1.parquet",
        "data/datasets/cgem_synthetic_v2.parquet",
    ]:
        f = repo_root / path
        assert hashlib.sha256(f.read_bytes()).hexdigest() == evidence["sha256"][f.name]


@pytest.mark.parametrize("name", sorted(RATE_SOURCES))
def test_seven_original_input_files_are_rates(repo_root: Path, name: str) -> None:
    original = (repo_root / RATE_SOURCES[name]).read_bytes().rstrip(b"\x1a")
    assert (PROFILE_DIR / PROFILES[name][0]).read_bytes() == original
    lines = original.decode().splitlines()
    rows = [line.split(",") for line in lines[1:] if line.strip()]
    assert to_ramps(load_profile(name)) == [(float(rate), int(ms)) for rate, ms in rows]


def test_duration_and_held_levels() -> None:
    assert len(PROFILES.keys() - RATE_SOURCES.keys()) == 65
    assert to_ramps([Sample(-2, 5), Sample(-2, 10), Sample(1, 3)]) == [
        (-3000, 1),
        (0, 5),
        (0, 10),
        (3000, 1),
        (0, 3),
    ]
    desc = descriptors(load_profile(VERTICAL))
    assert (desc["profile_duration_s"], desc["g_min"], desc["g_max"]) == (42, -4.2, 6)
    assert desc["negative_s"] == 18.885
    assert desc["negative_area_g_s"] == pytest.approx(34.8785289)


@pytest.mark.parametrize("text", ["1\nnan,1", "1\n0,-2", "1\n1,0", "1\n1,2.5", "0", "2\n1,2"])
def test_reject_malformed_input(tmp_path: Path, text: str) -> None:
    (tmp_path / PROFILES[VERTICAL][0]).write_text(text)
    with pytest.raises(ValueError):
        load_profile(VERTICAL, tmp_path)


def test_appendix_c_and_dense_minimum() -> None:
    sim = simulate_profile(VERTICAL)
    assert sim.version == REFERENCE
    assert sim.g.dtype == np.float32 and sim.flow.dtype == np.float32
    assert len(sim.g) == 42000
    assert sim.first_loss_s("gloc") is None
    assert [(t.time_ms, t.endpoint, t.impaired) for t in sim.transitions] == [
        (25908, "greyout", True),
        (28770, "blackout", True),
        (34537, "blackout", False),
        (38232, "greyout", False),
    ]
    assert sim.reserve[:, 0].min() == pytest.approx(0.11453, abs=0.001)
    assert sim.native_records()[:, 3].min() == pytest.approx(0.377, abs=0.001)


def test_multiple_losses_and_sustained_vs_brief() -> None:
    sim = simulate_profile(VERTICAL, PilotConfig(who_profile=3))
    assert [t.time_ms for t in sim.transitions if t.endpoint == "greyout"] == [6865, 15757, 25355]
    assert sim.first_loss_s("gloc") == 25.835
    for duration, onset in [(1, None), (11, 8.599)]:
        trial = simulate_trace([0, 1, 2, 2 + duration, 3 + duration, 15], [1, 1, 7, 7, 1, 1])
        assert trial.first_loss_s("gloc") == onset


def test_push_pull_hypotheses() -> None:
    times, gz = [0, 1, 1.5, 11.5, 12, 13, 27], [1, 1, -1, -1, 1, 4, 4]
    ref = simulate_trace(times, gz)
    capped = simulate_trace(times, gz, research=Research(delay="capped"))
    recovering = simulate_trace(times, gz, research=Research(delay="recovering", recovery_tau_s=4))
    assert capped.version == EXPERIMENTAL and capped.g.dtype == np.float64
    assert ref.hlap[17999] == 100 < capped.hlap[17999] < recovering.hlap[17999]
    assert (np.flatnonzero(ref.periodic_hlap > 100.1)[0] + 1) * 1000 - 1 - 12000 == 10999
    assert ref.research is None
    with pytest.raises(ValueError):
        Research(delay="recovering")


def test_measured_pressure_oxygen_dynamic_resistance() -> None:
    times, gz = [0, 1, 3], [1, 6, 6]
    sat = Signal((0, 3), (0.9, 0.9))
    pressure = Signal((0, 3), (100, 100))
    oxygen = Oxygen(15, sat, pressure, 20)
    sim = simulate_trace(
        times, gz, research=Research(heart_map_mmhg=pressure, oxygen=oxygen, resistance_tau_s=1.2)
    )
    fixed = simulate_trace(times, gz, research=Research(heart_map_mmhg=pressure, oxygen=oxygen))
    assert np.all(sim.hlap == 100)
    np.testing.assert_allclose(sim.oxygen_ratio, (1.34 * 15 * 0.9 + 0.3) / 20)
    assert sim.resistance[500] > fixed.resistance[500]
    with pytest.raises(ValueError):
        Research(heart_map_mmhg=pressure, delay="capped")
    with pytest.raises(ValueError):
        Signal((0, 1), (100, 110)).sample(3000, lower=0)
    with pytest.raises(ValueError):
        Oxygen(15, pressure, pressure, 20).ratio(3000)
    negative = simulate_trace([0, 1], [1, -2], research=Research(signed_hydrostatics=True))
    assert negative.cpp[-1] > negative.hlap[-1]


def test_python_api_is_separate_from_native() -> None:
    state = AppState("test", Path("unused"), "", 42)
    with TestClient(create_app(lambda: state)) as client:
        res = client.post("/simulate-python", json={"maneuver": VERTICAL})
        assert res.status_code == 200
        response = res.json()
        assert response["engine"] == REFERENCE and response["research_only"]
        assert response["time_to_gloc_s"] is None
        assert 25.908 in response["data"]["Time(s)"]
        assert response["data"]["Time(s)"][-1] == 42
        res = client.post("/simulate-python", json={"maneuver": VERTICAL, "mode": "capped"})
        assert res.json()["engine"] == EXPERIMENTAL
        invalid: list[dict[str, object]] = [
            {"mode": "recovering"},
            {"signed_hydrostatics": True},
            {"mode": "typo"},
            {"delay": 1},
        ]
        for fields in invalid:
            assert (
                client.post("/simulate-python", json={"maneuver": VERTICAL, **fields}).status_code
                == 422
            )
        assert client.post("/simulate-python", json={"maneuver": "unknown"}).status_code == 404


def test_pilot_holdout_and_right_censoring() -> None:
    data = pd.DataFrame(
        [
            ("a", 1, "gloc", 10, 5, 0.8, 6),
            ("a", 2, "gloc", 4, None, 0.99, 3),
            ("b", 1, "gloc", 10, None, 0.2, None),
            ("c", 1, "gloc", 9, 7, 0.9, 5),
            ("c", 1, "blackout", 9, None, 0.1, None),
        ],
        columns=list(COLUMNS),
    )
    with pytest.raises(ValueError, match="overlap"):
        evaluate_pilots(data, development_pilots=["a"], horizon_s=9)
    result = evaluate_pilots(data, development_pilots=["d"], horizon_s=9)
    assert result["gloc"]["unknown_status"] == 1
    assert result["gloc"]["brier"]["estimate"] == pytest.approx(0.03)
    assert result["gloc"]["timing_mae_s"]["estimate"] == 1.5
    assert result["blackout"]["timing_mae_s"]["estimate"] is None
    assert result["blackout"]["brier"]["pilot_bootstrap_95pct"] is None


@pytest.mark.needs_cgem_binary
@pytest.mark.parametrize("who", [1, 2, 3, 4, 5, 6, None])
def test_every_emitted_field_on_vertical_eight(
    cgem_binary_available: bool, who: int | None
) -> None:
    if not cgem_binary_available:
        pytest.skip("No native executable")
    cfg = PilotConfig(who_profile=who)
    if who is None:
        cfg = PilotConfig(
            who_profile=None,
            male=0,
            height_cm=173.4,
            heart_response_tau_s=1.857,
            baseline_systolic_bp=115.1,
            baseline_diastolic_bp=76.4,
            seat_tilt_deg=26.5,
            non_agsm_tensing_limit_mmhg=16.5,
            drug_delay_s=0.8,
            gsuit_max_psi=3,
            gsuit_coverage_fraction=0.25,
            agsm_effectiveness=0.25,
            pretest_other_strain_mmhg=5,
        )
    _, directory = run_cgem_for_profile(VERTICAL, cfg)
    try:
        lines = (directory / "output.out").read_text().splitlines()
        start = next(i for i, line in enumerate(lines) if line.split()[:3] == ["Time", "G", "Geff"])
        records = np.array([line.split() for line in lines[start + 1 :]], dtype=float)
    finally:
        shutil.rmtree(directory)
    actual = simulate_profile(VERTICAL, cfg).native_records()
    np.testing.assert_array_equal(records[:, [0, 9, 10, 11]], actual[:, [0, 9, 10, 11]])
    np.testing.assert_allclose(records[:, 1:9], actual[:, 1:9], rtol=0, atol=0.001)


@pytest.mark.needs_cgem_binary
@pytest.mark.parametrize(
    ("who", "times"),
    [
        (2, [14.581, 10.672, 8.160, 7.603]),
        (3, [9.496, 7.044, 5.604, 5.290]),
        (5, [14.943, 10.947, 8.322, 7.697]),
        (6, [10.032, 7.392, 5.743, 5.363]),
    ],
)
def test_internal_mode(cgem_binary_available: bool, who: int, times: list[float]) -> None:
    if not cgem_binary_available:
        pytest.skip("No native executable")
    for rate, expected in zip([0.5, 1.0, 3.0, 6.0], times, strict=True):
        res, directory = run_cgem_centrifuge(
            rampup=rate, rampdown=rate, config=PilotConfig(who_profile=who)
        )
        try:
            assert res.time_to_gloc_s == expected
            (row,) = res.centrifuge_rows
            assert row.return_rate_g_per_s == rate
            if who == 2 and rate == 0.5:
                assert (
                    res.time_to_greyout_s,
                    res.time_to_blackout_s,
                    row.recovery_after_hold_s,
                ) == (10.017, 11.618, 13.192)
        finally:
            shutil.rmtree(directory)


@pytest.mark.needs_cgem_binary
def test_internal_sweep(cgem_binary_available: bool) -> None:
    if not cgem_binary_available:
        pytest.skip("No native executable")
    res, directory = run_cgem_centrifuge(rampup=0, rampdown=0)
    try:
        assert len(res.centrifuge_rows) == 1000
        assert res.time_to_gloc_s is None
        assert res.centrifuge_rows[49].time_to_gloc_s == 14.581
    finally:
        shutil.rmtree(directory)


def test_bad_summary(tmp_path: Path) -> None:
    path = tmp_path / "summary"
    header = "T-GLOC T-RECON T-GREY T-BLACK dGz/dt Gz@C Gz@U Gz@B Gz@G minLife\n"
    for raw in ("", "123", "*" * 80, "     NaN" * 10):
        path.write_text(header + raw)
        with pytest.raises(ValueError):
            _parse_centrifuge_output(path)
    path.write_text(header + "1234.000" * 10)
    assert _parse_centrifuge_output(path).time_to_gloc_s == 1234
    path.write_bytes((header.replace("minLife", "min\r\n Life") + "1234.000" * 10).encode())
    assert _parse_centrifuge_output(path).centrifuge_rows[0].min_life_s == 1234
    path.write_text(header.replace("minLife", "min") + "1234.000" * 10)
    with pytest.raises(ValueError, match="Missing"):
        _parse_centrifuge_output(path)


def test_gaps_and_incompatible_inputs_fail_closed() -> None:
    with pytest.raises(ValueError, match="gap"):
        Signal((0, 1.1, 2), (90, 80, 90), max_gap_s=1).sample(2000, lower=0)
    with pytest.raises(ValueError):
        simulate_trace([0, 1], [1, 1], PilotConfig(who_profile=None, heart_response_tau_s=0.001))
    with pytest.raises(ValueError):
        simulate_trace([0, 1], [1, 1], PilotConfig(agsm_effectiveness=np.nan))
    with pytest.raises(ValueError):
        run_cgem_centrifuge(rampup=0.00001)
    with pytest.raises(ValueError):
        run_cgem_centrifuge(rampup=1, rampdown=0)


@pytest.mark.needs_cgem_binary
def test_fixed_return_is_distinct_from_onset(cgem_binary_available: bool) -> None:
    if not cgem_binary_available:
        pytest.skip("No native executable")
    result, folder = run_cgem_centrifuge(rampup=1, rampdown=3)
    try:
        (row,) = result.centrifuge_rows
        assert row.return_rate_g_per_s == 3
        assert row.time_to_gloc_s == 10.672
        assert row.recovery_after_hold_s != row.time_to_gloc_s
    finally:
        shutil.rmtree(folder)
