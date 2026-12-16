"""Explicit, uncalibrated alternatives. All time constants are investigator inputs."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

import numpy as np
from scipy.signal import lfilter


@dataclass(frozen=True)
class Signal:
    """A synchronized series on the exposure clock, with no extrapolation."""

    time_s: tuple[float, ...]
    values: tuple[float, ...]
    max_gap_s: float | None = None

    def sample(self, n: int, *, lower: float, upper: float = np.inf) -> np.ndarray:
        t = np.asarray(self.time_s, dtype=float)
        v = np.asarray(self.values, dtype=float)
        if (
            t.ndim != 1
            or t.shape != v.shape
            or len(t) < 2
            or not np.isfinite([t, v]).all()
            or (np.diff(t) <= 0).any()
            or t[0] > 0
            or t[-1] < n / 1000
            or v.min() < lower
            or v.max() > upper
        ):
            raise ValueError(
                "Require finite, ordered, in-range telemetry covering the entire exposure"
            )
        if self.max_gap_s is not None and (
            not np.isfinite(self.max_gap_s)
            or self.max_gap_s <= 0
            or np.diff(t).max() > self.max_gap_s + 1e-12
        ):
            raise ValueError("Telemetry exceeds the study sampling gap")
        return np.interp(np.arange(1, n + 1) / 1000, t, v)


@dataclass(frozen=True)
class Oxygen:
    """Arterial oxygen content, mL O2/dL, relative to a supplied reference."""

    hb_g_dl: float
    sao2_fraction: Signal
    pao2_mmhg: Signal
    reference_ml_dl: float

    def ratio(self, n: int) -> np.ndarray:
        if (
            not np.isfinite([self.hb_g_dl, self.reference_ml_dl]).all()
            or min(self.hb_g_dl, self.reference_ml_dl) <= 0
        ):
            raise ValueError("Hemoglobin and reference oxygen content must be positive")
        sat = self.sao2_fraction.sample(n, lower=0, upper=1)
        pa = self.pao2_mmhg.sample(n, lower=0)
        return (1.34 * self.hb_g_dl * sat + 0.003 * pa) / self.reference_ml_dl


@dataclass(frozen=True)
class Research:
    """Select mechanisms explicitly, without inferring parameters from outcomes."""

    delay: Literal["cumulative", "capped", "recovering"] = "cumulative"
    recovery_tau_s: float | None = None
    resistance_tau_s: float | None = None
    signed_hydrostatics: bool = False
    heart_map_mmhg: Signal | None = None
    oxygen: Oxygen | None = None

    def __post_init__(self) -> None:
        if self.delay not in ("cumulative", "capped", "recovering"):
            raise ValueError("Unknown delay hypothesis")
        if (self.delay == "recovering") != (self.recovery_tau_s is not None):
            raise ValueError("Specify recovery_tau_s only for the recovering hypothesis")
        for tau in (self.recovery_tau_s, self.resistance_tau_s):
            if tau is not None and (not np.isfinite(tau) or tau <= 0):
                raise ValueError("Time constants must be finite positive seconds")
        if self.heart_map_mmhg is not None and self.delay != "cumulative":
            raise ValueError("Measured MAP bypasses the pressure response and its delay")

    def delay_ms(self, g: np.ndarray) -> np.ndarray:
        if self.recovery_tau_s is None:
            debt = np.cumsum(g <= 0)
            return np.minimum(debt, 5000) if self.delay == "capped" else debt
        # Each nonpositive ms adds one ms of delay. Positive G clears
        # outstanding delay exponentially, including between successive pushes.
        decay = np.exp(-0.001 / self.recovery_tau_s)
        out = np.empty(len(g))
        state = 0.0
        for i, x in enumerate(g):
            state = state + 1 if x <= 0 else state * decay
            out[i] = state
        return out

    def resistance(self, target: np.ndarray) -> np.ndarray:
        if self.resistance_tau_s is None:
            return target
        # Exact first-order response for a piecewise constant target.
        gain = -np.expm1(-0.001 / self.resistance_tau_s)
        result, _ = lfilter([gain], [1, gain - 1], target, zi=[(1 - gain) * 1.6])
        return result
