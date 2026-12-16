"""Feature encoding for the CGEM OOD detector.

V2 uses 15 descriptors for inline summaries and 28 for complete profiles.
Physical inputs alone encode countermeasures. See docs/models/physiology.md.
The following list describes the historical 17-column v1 representation.

Numeric features (passed through):
    g_peak_abs                — max abs Nz from the maneuver profile
    dgdt_max_g_per_s          — max |dG/dt| from the maneuver profile
    profile_duration_s        — total maneuver duration
    dehydration_level         — 0.0 / 0.3 / 0.7
    g_tolerance_multiplier    — 0.85 / 1.00 / 1.15 (or 1.0 in standard arm)
    gsuit_max_psi             — countermeasure component
    gsuit_coverage_fraction   — countermeasure component
    agsm_effectiveness        — countermeasure component
    pbg_max_mmhg              — countermeasure component

Categorical features (one-hot, 7 indicator columns):
    who_profile               — {1, 2, 3, 4, 5, 6, custom}

Ordinal feature:
    cm_ordinal                — none=0, agsm=1, suit_agsm=2
                                kept alongside the numeric components so the
                                detector has a single scalar capturing
                                "countermeasure intensity"

"""

from __future__ import annotations

import pandas as pd

# ── Stable column ordering ─────────────────────────────────────────────

NUMERIC_FEATURES: tuple[str, ...] = (
    "g_peak_abs",
    "dgdt_max_g_per_s",
    "profile_duration_s",
    "dehydration_level",
    "g_tolerance_multiplier",
    "gsuit_max_psi",
    "gsuit_coverage_fraction",
    "agsm_effectiveness",
    "pbg_max_mmhg",
)

WHO_LEVELS: tuple[str, ...] = (
    "who_1", "who_2", "who_3", "who_4", "who_5", "who_6", "who_custom",
)

ORDINAL_FEATURES: tuple[str, ...] = ("cm_ordinal",)

FEATURE_COLUMNS: tuple[str, ...] = NUMERIC_FEATURES + WHO_LEVELS + ORDINAL_FEATURES


# ── Encoding helpers ──────────────────────────────────────────────────

_CM_ORDER = {"none": 0, "agsm": 1, "suit_agsm": 2}


def _encode_who(who: object) -> dict[str, float]:
    """One-hot encode ``who_profile`` into the 7-column WHO_LEVELS layout.

    ``None`` (custom subject) maps to ``who_custom = 1`` and the standard
    presets map to their ordinal slot.
    """
    out = {col: 0.0 for col in WHO_LEVELS}
    if who is None or (isinstance(who, float) and pd.isna(who)):
        out["who_custom"] = 1.0
        return out
    try:
        i = int(who)  # type: ignore[call-overload]
    except (TypeError, ValueError):
        out["who_custom"] = 1.0
        return out
    if 1 <= i <= 6:
        out[f"who_{i}"] = 1.0
    else:
        out["who_custom"] = 1.0
    return out


def _encode_cm(label: object) -> float:
    if isinstance(label, str) and label in _CM_ORDER:
        return float(_CM_ORDER[label])
    raise ValueError(
        f"Unknown countermeasures_label {label!r}; expected one of "
        f"{sorted(_CM_ORDER)}"
    )


# ── Public API ────────────────────────────────────────────────────────

EXPOSURE_COLUMNS = (
    "g_min", "g_max", "negative_s", "positive_area_g_s", "negative_area_g_s",
    *(name for level in (2, 4, 6, 8) for name in (f"s_at_least_{level}g", f"longest_{level}g_s")),
)


def extract_features(df: pd.DataFrame) -> pd.DataFrame:
    """Encode v2 exposures, v2 inline summaries or the frozen v1 schema.

    Input ``df`` must be a slice of the synthetic dataset produced by
    :func:`cgem_ext.data.generate_dataset.generate` (any subset of rows
    is fine; column dtypes follow the parquet).
    """
    required = {
        "g_peak_abs", "dgdt_max_g_per_s", "profile_duration_s",
        "dehydration_level", "g_tolerance_multiplier",
        "gsuit_max_psi", "gsuit_coverage_fraction",
        "agsm_effectiveness", "pbg_max_mmhg",
        "who_profile", "countermeasures_label",
    }
    missing = required - set(df.columns)
    if missing:
        raise KeyError(
            f"extract_features: input DataFrame is missing required columns: "
            f"{sorted(missing)}"
        )

    out = pd.DataFrame(index=df.index)
    for col in NUMERIC_FEATURES:
        out[col] = df[col].astype(float)

    who_records = [_encode_who(v) for v in df["who_profile"].tolist()]
    who_df = pd.DataFrame(who_records, index=df.index)
    for col in WHO_LEVELS:
        out[col] = who_df[col].astype(float).values

    out["cm_ordinal"] = df["countermeasures_label"].map(_encode_cm).astype(float).values

    if "input_kind" in df:
        # Profiles and inline descriptors use separate estimators. Never
        # impute an unobserved exposure history from a peak and duration.
        inline = df["input_kind"].eq("inline")
        if inline.any() and not inline.all():
            raise ValueError("Separate inline descriptors and full exposures")
        out = out.drop(columns=["g_tolerance_multiplier", "cm_ordinal"])
        out.loc[df["who_profile"].notna(), "dehydration_level"] = 0.0
        # With this API and training grid only, unmodified custom is preset 2.
        alias = df["who_profile"].isna() & df["dehydration_level"].eq(0)
        out.loc[alias, "who_2"] = 1.0
        out.loc[alias, "who_custom"] = 0.0
        if not inline.all():
            out = pd.concat([out, df.loc[:, list(EXPOSURE_COLUMNS)].astype(float)], axis=1)
        return out

    # Stable v1 column ordering
    return out[list(FEATURE_COLUMNS)]


__all__ = [
    "EXPOSURE_COLUMNS",
    "FEATURE_COLUMNS",
    "NUMERIC_FEATURES",
    "ORDINAL_FEATURES",
    "WHO_LEVELS",
    "extract_features",
]
