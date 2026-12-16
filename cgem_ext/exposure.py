"""Requested exposure, independent of all physiology and model outcomes."""

import math
from collections.abc import Sequence
from itertools import pairwise

import numpy as np

from aerobatic_profiles import Sample, to_ramps


def trace_to_ramps(times_s: Sequence[float], gz: Sequence[float]) -> list[tuple[float, int]]:
    if len(times_s) != len(gz) or len(times_s) < 2:
        raise ValueError("A trace needs matching time and G arrays with at least two samples.")
    if not all(math.isfinite(v) for v in [*times_s, *gz]):
        raise ValueError("Trace values must be finite.")
    if times_s[0] != 0 or abs(gz[0] - 1.0) > 1e-8:
        raise ValueError("CGEM generated traces must start at t=0 with Gnorm=1 G.")
    if times_s[-1] > 120 or max(abs(g) for g in gz) > 15:
        raise ValueError("Generated trace exceeds the 120 s / ±15 G adapter resource envelope.")
    ms = [round(t * 1000) for t in times_s]
    if any(abs(t * 1000 - m) > 1e-7 for t, m in zip(times_s, ms, strict=True)):
        raise ValueError("CGEM trace times must be exact integer milliseconds.")
    if any(b <= a for a, b in pairwise(ms)):
        raise ValueError("Trace times must be strictly increasing.")
    return [
        (float(f"{(gz[i + 1] - gz[i]) * 1000 / (ms[i + 1] - ms[i]):.12g}"), ms[i + 1] - ms[i])
        for i in range(len(ms) - 1)
    ]


def rate_series(ramps: list[tuple[float, int]]) -> np.ndarray:
    """Per-ms input rate, t = 1 ... duration_ms."""
    rates, durations = zip(*ramps, strict=True)
    return np.repeat(np.asarray(rates, dtype=float), durations)


def requested_g(samples: list[Sample]) -> np.ndarray:
    """Post-step signed G at 1 ms, represented independently from engine precision."""
    return _integrate(rate_series(to_ramps(samples)))


def _integrate(rates: np.ndarray) -> np.ndarray:
    return np.round(1 + np.cumsum(rates) / 1000, 8)


def _integral(values: np.ndarray) -> float:
    """Sum in units of 1e-8 G × 1 ms to make reductions order independent.

    The waveform is already rounded to 8 decimals. Keep its precision until
    the single final conversion to G seconds across NumPy versions.
    """
    units = np.rint(values * 100_000_000).astype(np.int64)
    return int(units.sum(dtype=np.int64)) / 100_000_000_000


def descriptors(samples: list[Sample]) -> dict[str, float]:
    rates = rate_series(to_ramps(samples))
    z = _integrate(rates)
    features = {
        "g_peak_abs": float(np.max(np.abs(z))),
        "dgdt_max_g_per_s": float(np.max(np.abs(rates))),
        "profile_duration_s": len(z) / 1000,
        "g_min": float(z.min()),
        "g_max": float(z.max()),
        "negative_s": float(np.sum(z < 0)) / 1000,
        "positive_area_g_s": _integral(np.maximum(z - 1, 0)),
        "negative_area_g_s": _integral(np.maximum(-z, 0)),
    }
    for level in (2, 4, 6, 8):
        mask = z >= level
        edges = np.flatnonzero(np.diff(mask, prepend=False, append=False))
        widths = edges[1::2] - edges[::2]
        features[f"s_at_least_{level}g"] = float(mask.sum()) / 1000
        features[f"longest_{level}g_s"] = float(widths.max(initial=0)) / 1000
    return features
