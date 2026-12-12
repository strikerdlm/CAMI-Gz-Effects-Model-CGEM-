"""Native CGEM clock, flags and ramp reconstruction regression coverage."""

import numpy as np
import pytest


def row(t, flags=(0, 0, 0)):
    return f"{t} 2 1.9 7.1 41 31 21 5.04 120 {flags[0]} {flags[1]} {flags[2]}"


def test_continuous_ramps_preserve_exact_duration_and_values():
    from cgem_ext.flight.adapter import trace_to_ramps

    ramps = trace_to_ramps([0.0, 0.01, 0.03, 1.0], [1.0, 1.1, 0.9, -1.0])
    assert sum(ms for _, ms in ramps) == 1000
    assert [ms for _, ms in ramps] == [10, 20, 970]
    reconstructed = 1 + np.cumsum([rate * ms / 1000 for rate, ms in ramps])
    np.testing.assert_allclose(reconstructed, [1.1, 0.9, -1.0], atol=1e-12)


@pytest.mark.parametrize(
    "t,g", [([0, 0.0015], [1, 2]), ([0, 0.01], [0, 1]), ([0, 0], [1, 1]), ([0, 121], [1, 1])]
)
def test_invalid_trace_rejected(t, g):
    from cgem_ext.flight.adapter import trace_to_ramps

    with pytest.raises(ValueError):
        trace_to_ramps(t, g)


def test_mixed_timestamp_cadence_early_event_and_recovery(tmp_path):
    from cgem_ext.flight.adapter import parse_output

    path = tmp_path / "out"
    path.write_text(
        "\n".join([row(5, (0, 1, 0)), row(1, (0, 1, 0)), row(1000, (0, 2, 0)), row(2, (0, 2, 0))])
    )
    result = parse_output(path, "test", "custom", 2.0)
    assert result.data.Time_s == [0.005, 0.999, 1.0, 1.999]
    assert result.time_to_greyout_s == 0.005
    assert result.data.Greyout == [1, 1, 2, 2]
    assert result.data.F_vis_dl_per_min == [31] * 4
    assert result.data.F_bo_dl_per_min == [21] * 4


def test_periodic_rows_after_100_seconds_are_seconds(tmp_path):
    from cgem_ext.flight.adapter import parse_output

    path = tmp_path / "out"
    path.write_text("\n".join(row(i) for i in range(1, 121)))
    result = parse_output(path, "long", "custom", 120.0)
    assert result.data.Time_s[-1] == 119.999
    assert result.time_to_gloc_s is None


def test_later_transition_replaces_duplicate_time(tmp_path):
    from cgem_ext.flight.adapter import parse_output

    path = tmp_path / "out"
    path.write_text("\n".join([row(999, (1, 0, 0)), row(1, (1, 0, 0)), row(999, (1, 1, 0))]))
    result = parse_output(path, "test", "custom", 1.0)
    assert result.data.Time_s == [0.999]
    assert result.data.Greyout == [1]
    assert result.time_to_gloc_s == 0.999
    assert result.time_to_greyout_s == 0.999


def test_malformed_physiology_is_not_zero_filled(tmp_path):
    from cgem_ext.flight.adapter import parse_output

    path = tmp_path / "out"
    path.write_text("CGEM header only")
    with pytest.raises(ValueError):
        parse_output(path, "test", "custom", 1.0)


@pytest.mark.needs_cgem_binary
def test_real_binary_generated_ramps_and_native_clock(cgem_binary_available):
    if not cgem_binary_available:
        pytest.skip("CGEM binary unavailable")
    from cgem_ext.api.schemas import PilotConfigRequest
    from cgem_ext.flight.adapter import run_trace

    result = run_trace([0, 2, 10, 12, 20], [1, 6, 6, 1, 1], PilotConfigRequest(), "test")
    assert result.status == "available", result.reason
    assert result.binary_sha256 and len(result.binary_sha256) == 64
    data = result.result.data
    assert data.Time_s[0] > 0
    expected = np.interp(data.Time_s, [0, 2, 10, 12, 20], [1, 6, 6, 1, 1])
    np.testing.assert_allclose(data.G, expected, atol=0.003)
    assert result.result.time_to_greyout_s is not None


def test_truncated_native_cadence_is_unavailable(tmp_path):
    from cgem_ext.flight.adapter import parse_output

    path = tmp_path / "out"
    path.write_text(row(1))
    with pytest.raises(ValueError, match="periodic"):
        parse_output(path, "test", "custom", 2.0)


def test_subprocess_failure_cleans_run_directory(monkeypatch, tmp_path):
    import subprocess
    from pathlib import Path

    from cgem_ext.api.schemas import PilotConfigRequest
    from cgem_ext.flight.adapter import run_trace

    paths = []

    def timeout(*args, **kwargs):
        root = Path(kwargs["cwd"])
        paths.append(root)
        assert (root / "gloc_inp.dat").is_file()
        assert (root / "flight.egp").is_file()
        assert kwargs["timeout"] <= 20
        raise subprocess.TimeoutExpired(args[0], kwargs["timeout"])

    monkeypatch.setattr(subprocess, "run", timeout)
    result = run_trace([0, 1], [1, 2], PilotConfigRequest(), "test")
    assert result.status == "unavailable"
    assert "TimeoutExpired" in result.reason
    assert len(paths) == 1 and not paths[0].exists()


@pytest.mark.needs_cgem_binary
def test_who_preset_honors_agsm_in_native_generated_trace(cgem_binary_available):
    if not cgem_binary_available:
        pytest.skip("CGEM binary unavailable")
    from cgem_ext.api.schemas import PilotConfigRequest
    from cgem_ext.flight.adapter import run_trace

    times, gz = [0.0, 2.0, 10.0, 12.0, 20.0], [1.0, 6.0, 6.0, 1.0, 1.0]
    baseline = run_trace(
        times, gz, PilotConfigRequest(who_profile=2, agsm_effectiveness=0.0), "test"
    )
    protected = run_trace(
        times, gz, PilotConfigRequest(who_profile=2, agsm_effectiveness=0.5), "test"
    )
    assert baseline.status == protected.status == "available"
    assert baseline.result is not None and protected.result is not None
    base_data, protected_data = baseline.result.data, protected.result.data
    # Compare the native periodic sample during the same six-G plateau.
    bi = base_data.Time_s.index(7.999)
    pi = protected_data.Time_s.index(7.999)
    assert protected_data.G[pi] == base_data.G[bi]
    assert protected_data.HLAP_mmHg[pi] > base_data.HLAP_mmHg[bi] + 10
    assert protected_data.F_con_dl_per_min[pi] > base_data.F_con_dl_per_min[bi]


def test_catalog_and_flight_decode_the_same_native_rows(tmp_path):
    from cgem_ext.flight.adapter import parse_output
    from cgem_wrapper import _parse_cgem_output

    path = tmp_path / "out"
    # First event precedes the first periodic output. At .999 the event
    # takes precedence over the directly following periodic snapshot.
    path.write_text(
        "\n".join([
            row(5, (0, 1, 0)),
            row(999, (0, 1, 1)),
            row(1, (0, 1, 1)).replace("120", "121"),
            row(1000, (1, 1, 1)),
            row(2, (1, 1, 1)),
            row(2090, (2, 2, 2)),
        ])
    )
    catalog = _parse_cgem_output(path, duration_s=2.09)
    flight = parse_output(path, "test", "custom", 2.09)
    assert catalog.times_s == flight.data.Time_s == [0.005, 0.999, 1, 1.999, 2.09]
    assert catalog.last_time_s == catalog.duration_s == flight.duration_s == 2.09
    assert catalog.hlap_values == flight.data.HLAP_mmHg == [120] * 5
    assert catalog.f_vis_values == flight.data.F_vis_dl_per_min == [31] * 5
    assert catalog.f_bo_values == flight.data.F_bo_dl_per_min == [21] * 5
    assert catalog.time_to_greyout_s == flight.time_to_greyout_s == 0.005
    assert catalog.time_to_blackout_s == flight.time_to_blackout_s == 0.999
    assert catalog.time_to_gloc_s == flight.time_to_gloc_s == 1


def test_repeated_native_counters_use_parity_and_retain_first_onset(tmp_path):
    from cgem_ext.flight.adapter import parse_output

    path = tmp_path / "out"
    path.write_text("\n".join(row(100 * i, (i, i, i)) for i in range(1, 5)))
    result = parse_output(path, "test", "custom", 0.5)
    assert result.data.Time_s == [0.1, 0.2, 0.3, 0.4]
    assert result.data.Conscious == result.data.Greyout == result.data.Blackout == [1, 2, 1, 2]
    assert result.time_to_greyout_s == result.time_to_blackout_s == result.time_to_gloc_s == 0.1


@pytest.mark.parametrize(
    "bad_row",
    [
        row(1500, (0, 2, 0)),  # missing loss
        row(1500, (0, -1, 0)),
        row(1500, (0, 0.5, 0)),
        row(1400, (0, 1, 0)).replace("31", "********"),
        row(1400, (0, 1, 0)).replace("31", "nan"),
        row(1400, (0, 1, 0)).rsplit(" ", 1)[0],
        row(2),  # periodic sample beyond the run
        row(1600, (1, 0, 0)),  # event beyond the run
    ],
)
def test_malformed_transition_rows_fail_closed(tmp_path, bad_row):
    from cgem_ext.flight.adapter import parse_output

    path = tmp_path / "out"
    path.write_text(f"{row(1)}\n{bad_row}\n")
    with pytest.raises(ValueError):
        parse_output(path, "test", "custom", 1.5)


def test_fixed_width_adjacent_negative_g_columns(tmp_path):
    from cgem_ext.flight.adapter import parse_output

    path = tmp_path / "out"
    path.write_text(
        "        Time      G   Geff   C_Bank F_Con   F_Vis   F_BO    BO_Bank  HMAP    C   V   B\n"
        "           1-10.000-10.000   7.100  49.500  48.750  49.500   5.040 100.000   0   0   0\n"
    )
    result = parse_output(path, "test", "custom", 1.0)
    assert result.data.G == result.data.G_eff == [-10.0]
    assert result.data.HLAP_mmHg == [100.0]


@pytest.mark.needs_cgem_binary
def test_native_repeat_exposure_has_two_distinct_losses(cgem_binary_available):
    if not cgem_binary_available:
        pytest.skip("CGEM binary unavailable")
    from cgem_ext.api.schemas import PilotConfigRequest
    from cgem_ext.flight.adapter import run_trace

    times = [0, 2, 10, 12, 25, 27, 35, 37, 50]
    loads = [1, 6, 6, 1, 1, 6, 6, 1, 1]
    response = run_trace(times, loads, PilotConfigRequest(who_profile=2), "repeat")
    assert response.status == "available", response.reason
    result = response.result
    assert result is not None
    data = result.data
    assert data.Time_s == sorted(set(data.Time_s))
    for flags, onset in [
        (data.Conscious, result.time_to_gloc_s),
        (data.Greyout, result.time_to_greyout_s),
        (data.Blackout, result.time_to_blackout_s),
    ]:
        changes = [(t, flags[i]) for i, t in enumerate(data.Time_s) if i and flags[i] != flags[i - 1]]
        assert [state for _, state in changes] == [1, 2, 1, 2]
        assert onset == changes[0][0] < 25 < changes[2][0]


@pytest.mark.needs_cgem_binary
def test_external_profile_leaves_tolerance_multiplier_inactive(cgem_binary_available):
    if not cgem_binary_available:
        pytest.skip("CGEM binary unavailable")
    from cgem_ext.api.schemas import PilotConfigRequest
    from cgem_ext.flight.adapter import run_trace

    results = []
    for multiplier in (0.85, 1.0, 1.15):
        response = run_trace(
            [0, 2, 10, 12, 20], [1, 6, 6, 1, 1],
            PilotConfigRequest(who_profile=None, g_tolerance_multiplier=multiplier),
            "test",
        )
        assert response.result is not None, response.reason
        assert response.result.time_to_gloc_s is not None
        results.append(response.result)
    assert results[0] == results[1] == results[2]
