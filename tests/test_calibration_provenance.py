"""RF-002: exact ranks, honest scopes, and disjoint evaluation groups."""
import numpy as np
import pandas as pd
import pytest

from cgem_ext.surrogate.conformal import MondrianCQR, MondrianSplitConformal


@pytest.mark.parametrize(("n", "expected"), [(10, None), (18, None), (19, 19), (20, 20), (40, 39)])
@pytest.mark.parametrize("cqr", [False, True])
def test_exact_finite_sample_order_statistic(n, expected, cqr):
    scores = np.arange(1, n + 1, dtype=float)
    zeros = np.zeros(n)
    common = dict(cal_targets=scores, cal_strata=np.repeat("known", n), min_per_stratum=1)
    fit = (MondrianCQR().fit(cal_q_lo=zeros, cal_q_hi=zeros, **common) if cqr
           else MondrianSplitConformal().fit(cal_predictions=zeros, **common))
    assert fit.fit_info.fallback_quantile == expected
    provenance = fit.interval_provenance("known")
    assert provenance.scope == ("unavailable" if expected is None else "category")
    assert provenance.n_calibration == n
    assert provenance.category_n_calibration == n


def test_fallback_uses_actual_finite_count_and_never_claims_category():
    cp = MondrianSplitConformal().fit(
        cal_predictions=np.r_[np.zeros(40), np.nan],
        cal_targets=np.arange(41),
        cal_strata=np.repeat(["thin", "supported"], [18, 23]),
        min_per_stratum=10,
    )
    for label, count in [("thin", 18), ("unregistered", 0)]:
        provenance = cp.interval_provenance(label)
        assert (provenance.scope, provenance.n_calibration, provenance.category_n_calibration) == (
            "global", 40, count,
        )
    assert cp.interval_provenance("supported").n_calibration == 22


def test_group_sensitivity_is_disjoint_complete_and_deterministic():
    from scripts.run_calibration_audit import split_by_maneuver

    frame = pd.DataFrame(
        [{"maneuver": f"{cat}{i}", "maneuver_category": cat}
         for cat in ["a", "b"] for i in range(12) for _ in range(3)]
    )
    split = split_by_maneuver(frame, seed=42)
    maneuver_ids = [set(frame.iloc[idx].maneuver) for idx in split]
    assert not any(maneuver_ids[i] & maneuver_ids[j] for i, j in [(0, 1), (0, 2), (1, 2)])
    assert sorted(np.concatenate(split).tolist()) == list(range(len(frame)))
    assert all(np.array_equal(a, b) for a, b in zip(split, split_by_maneuver(frame, seed=42), strict=True))


def test_custom_overlap_matches_inputs_before_checking_targets():
    from cgem_ext.surrogate import TARGETS
    from scripts.run_calibration_audit import custom_input_overlap

    base = {
        "arm": "custom", "maneuver": "loop", "dehydration_level": 0.0,
        "gsuit_max_psi": 0.0, "gsuit_coverage_fraction": 0.0, "agsm_effectiveness": 0.0,
        "pbg_max_mmhg": 0.0, "g_tolerance_multiplier": 1.0,
        **{spec.name: np.nan if spec.censored else 1.0 for spec in TARGETS},
    }
    train = pd.DataFrame([base, {**base, "maneuver": "roll", "arm": "standard"}])
    cal = pd.DataFrame([{**base, "g_tolerance_multiplier": 1.15}])
    test = pd.DataFrame([
        {**base, "g_tolerance_multiplier": 0.85},
        {**base, "agsm_effectiveness": 0.5},
        {**base, "maneuver": "roll"},
    ])
    result = custom_input_overlap(train, cal, test)
    assert result["custom_rows_train_calibration_test"] == [1, 1, 3]
    assert result["groups_with_multiple_multipliers"] == 1
    assert result["groups_with_discordant_targets"] == 0
    assert result["calibration_rows_matching_training_inputs"] == 1
    assert result["test_rows_matching_training_inputs"] == 1

    test.loc[0, "time_to_gloc_s"] = 5.0
    assert custom_input_overlap(train, cal, test)["groups_with_discordant_targets"] == 1
    test.loc[0, "dehydration_level"] = np.nan
    with pytest.raises(ValueError, match="complete settings"):
        custom_input_overlap(train, cal, test)
