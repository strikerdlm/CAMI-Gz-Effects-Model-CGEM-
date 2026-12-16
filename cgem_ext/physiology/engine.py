"""One-millisecond external-profile model. See src/cgem.f custom(), bankbal(), eyebbal()."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from aerobatic_profiles import load_profile, to_ramps
from cgem_ext.exposure import rate_series, trace_to_ramps
from cgem_wrapper import PilotConfig

from .research import Research

REFERENCE = "cgem-1.1.0.1-python-v1"
EXPERIMENTAL = "physiology-research-v1"
CHANNELS = ("gloc", "greyout", "blackout")


@dataclass(frozen=True)
class Transition:
    time_ms: int
    endpoint: str
    impaired: bool


@dataclass(frozen=True)
class Simulation:
    """Arrays are post-step. Index zero represents the end of millisecond one.

    Columns of flow, reserve, life and counters are brain, peripheral, central.
    Flow is oxygen-weighted, as in the reference. Counters alternate loss and return.
    """

    version: str
    research: Research | None
    g: np.ndarray
    hlap: np.ndarray
    cpp: np.ndarray
    resistance: np.ndarray
    oxygen_ratio: np.ndarray
    flow: np.ndarray
    reserve: np.ndarray
    life: np.ndarray
    counters: np.ndarray
    periodic_hlap: np.ndarray

    @property
    def transitions(self) -> list[Transition]:
        changes = np.diff(self.counters, axis=0, prepend=0)
        return [
            Transition(int(t + 1), CHANNELS[k], bool(self.counters[t, k] % 2))
            for t, k in zip(*np.nonzero(changes), strict=True)
        ]

    def first_loss_s(self, endpoint: str) -> float | None:
        hits = np.flatnonzero(self.counters[:, CHANNELS.index(endpoint)])
        return (int(hits[0]) + 1) / 1000 if hits.size else None

    def native_records(self) -> np.ndarray:
        """Recreate both output clocks including coincident transition/periodic rows."""
        periodic = np.arange(998, len(self.g) - 1, 1000)
        transitions = np.flatnonzero(np.diff(self.counters, axis=0, prepend=0).any(axis=1))
        idx = np.concatenate([transitions, periodic])
        order = np.argsort(idx, kind="stable")
        raw_time = np.concatenate([transitions + 1, (periodic + 2) // 1000])
        hmap = np.concatenate([self.hlap[transitions], self.periodic_hlap])
        return np.column_stack(
            (
                raw_time,
                self.g[idx],
                np.abs(self.g[idx]),
                self.reserve[idx, 0],
                self.flow[idx],
                self.reserve[idx, 2],
                hmap,
                self.counters[idx],
            )
        )[order]


@dataclass(frozen=True)
class Subject:
    male: bool
    height: float
    normal: float
    conscious: float
    living: float
    tau: float
    reserve: float
    life: float
    rest: float
    maximum: float


def _subject(cfg: PilotConfig) -> Subject:
    # Quantize custom inputs just as _prepare_gloc_inp writes them.
    who = cfg.who_profile
    if who is not None:
        if type(who) is not int or who not in range(1, 7):
            raise ValueError("Choose a preset 1..6 or None for custom")
        i = (who - 1) % 3
        return Subject(
            who <= 3,
            (162.5, 179, 195.6)[i],
            (54, 49.5, 45)[i],
            18 + i,
            8 + i,
            2 + 0.5 * i,
            (15, 7.1, 5)[i],
            180,
            (110, 100, 80)[i],
            (155.5, 128.5, 103, 140, 116.5, 95.5)[who - 1],
        )

    def q(v: float | None, fallback: float, digits: int = 1) -> float:
        x = round(fallback if v is None else v, digits)
        if x <= 0:
            raise ValueError("Custom subject parameters must remain positive after rounding")
        return x

    def pressure(s: float | None, d: float | None, default_s: float) -> float:
        systolic = q((default_s if s is None else s) - 10 * dehydration, default_s)
        diastolic = q((80 if d is None else d) - 5 * dehydration, 80)
        if systolic <= diastolic:
            raise ValueError("Systolic pressure must exceed diastolic pressure")
        return (systolic + diastolic) / 2

    if cfg.male not in (None, 0, 1):
        raise ValueError("The custom reference accepts sex codes 0 or 1")
    dehydration = cfg.dehydration_level
    return Subject(
        cfg.male != 0,
        q(cfg.height_cm, 179),
        q(49.5 * (1 - 0.1 * dehydration), 49.5),
        19,
        9,
        q(cfg.heart_response_tau_s, 2.5, 2),
        q(cfg.conbank_s, 7.1),
        q(cfg.lifebank_s, 180),
        pressure(cfg.baseline_systolic_bp, cfg.baseline_diastolic_bp, 120),
        pressure(cfg.max_systolic_bp, cfg.max_diastolic_bp, 177),
    )


def _bank(flow: np.ndarray, s: Subject, eye: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Order matters. Life refills first. Loss and recovery have distinct thresholds."""
    f = flow.dtype.type
    capacity = f(5.04 if eye else s.reserve)
    full = f(180 if eye else s.life)
    bc, bl = capacity, full
    fc, fl, dt, zero = f(s.conscious), f(s.living), f(0.001), f(0)
    factor = fl / (fc - fl)
    refill = f(5.04) / f(2.74) if eye else f(1)
    dpc = dt * np.maximum(flow - fl, zero) / (fc - fl) - dt
    dpl = dt * flow / fl - dt
    reserve, life = np.empty_like(flow), np.empty_like(flow)
    counts = np.empty(len(flow), dtype=np.int32)
    count = 0
    for i, x in enumerate(flow):
        impaired = count % 2
        if x < fl:
            bc = max(zero, bc - dt)
            bl += dpl[i]
        elif impaired and x < fc:
            bl = min(full, bl + dpl[i])
        elif bl < full:
            bl += dpl[i]
            extra = max(zero, bl - full)
            bl = min(bl, full)
            gain = extra * refill * factor if impaired else extra * factor * refill
            bc = min(capacity, bc + gain - dt)
            if impaired or x < fc:
                bc = max(zero, bc)
        elif x < fc:
            bc = max(zero, bc + dpc[i])
        elif bc < capacity:
            bc = min(capacity, bc + dpc[i] * refill)
        if (not impaired and x < fc and bc <= zero) or (impaired and x >= fc and bc >= capacity):
            count += 1
        reserve[i], life[i], counts[i] = bc, bl, count
    return reserve, life, counts


def _pressure(
    g: np.ndarray, cfg: PilotConfig, s: Subject, cover: float, psi: float, research: Research | None
) -> tuple[np.ndarray, np.ndarray]:
    f = g.dtype.type
    periodic = np.arange(998, len(g) - 1, 1000)
    if research and research.heart_map_mmhg is not None:
        measured = research.heart_map_mmhg.sample(len(g), lower=0)
        return measured, measured[periodic + 1]
    t = np.arange(1, len(g) + 1, dtype=g.dtype)
    elapsed = t - np.maximum.accumulate(np.where(g <= f(1.4), t, f(0)))
    delay = research.delay_ms(g) if research else np.cumsum(g <= 0, dtype=g.dtype)
    # AGCME writes a local osp, not the COMMON variable read by HLBP.
    agsm = f(round(cfg.agsm_effectiveness, 2)) * f(130) * f(0.75)
    span = np.clip(g - f(1), f(0), f(8))
    support = np.maximum(agsm, psi * f(3) * cover * span / f(8))
    support += f(round(cfg.pbg_max_mmhg, 1)) * span / f(8)
    support[g < f(1)] = 0
    slope = f(-1.5) if psi == 0 else f(2.5) * cover
    rise = f(s.maximum) - f(s.rest) + support + slope * g
    drug = f(round(cfg.drug_delay_s, 1)) * f(1000)
    limit = f(min(50, round(cfg.non_agsm_tensing_limit_mmhg, 1)))
    inv = f(1) / (f(s.tau) * f(1000))

    def hmap(idx: slice | np.ndarray, offset: int) -> np.ndarray:
        held = elapsed[idx] + f(offset)
        strain = np.minimum(f(50) * held / f(30000), limit)
        strain[support[idx] > strain] = 0
        adj = np.maximum(held - drug - delay[idx], f(0))
        exp = np.exp((-inv * adj).astype(np.float64)).astype(g.dtype)
        return f(s.rest) + rise[idx] * (f(1) - exp) + strain

    return hmap(slice(None), 0), hmap(periodic, 1)


def _simulate(
    ramps: list[tuple[float, int]], cfg: PilotConfig, research: Research | None
) -> Simulation:
    if not all(math.isfinite(x) for x in vars(cfg).values() if x is not None):
        raise ValueError("Configuration must be finite")
    if not (
        0 <= cfg.dehydration_level <= 1
        and 0 <= cfg.agsm_effectiveness <= 1
        and 0 <= cfg.gsuit_coverage_fraction <= 1
        and 0 <= cfg.pbg_max_mmhg <= 60
        and min(cfg.gsuit_max_psi, cfg.drug_delay_s, cfg.non_agsm_tensing_limit_mmhg) >= 0
    ):
        raise ValueError("Configuration outside the supported envelope")
    s = _subject(cfg)
    f = np.float64 if research else np.float32
    rates = rate_series(ramps).astype(f)
    # Include G0 *inside* the single-precision accumulation.
    g = np.cumsum(np.r_[f(1), rates * f(0.001)], dtype=f)[1:]
    psi = f(min(15, round(cfg.gsuit_max_psi, 1)))
    coverage = f(round(cfg.gsuit_coverage_fraction, 2))
    cover = min(f(2), coverage / f(0.35))
    hmap, periodic = _pressure(g, cfg, s, cover, psi, research)
    tilt = f(round(cfg.seat_tilt_deg, 1))
    cos = f(math.cos(tilt * f(2) * f(math.pi if research else 3.141592) / f(360)))
    reduction = psi * f(0.6) if coverage > 0 else f(0)
    if s.male:
        brain, eye, neck, heart, scale = (
            f(164.3),
            f(166.9),
            f(156.2),
            f(134.1),
            f(s.height) / f(176),
        )
    else:
        brain = (f(156.4) + f(163) * f(316) / f(348)) / f(2)
        eye, neck, heart, scale = f(156.4), f(149), f(128.2), f(s.height) / f(163)
    hb = scale * (brain - neck + (neck - heart) * cos) - reduction * cos
    he = scale * (eye - neck + (neck - heart) * cos) - reduction * cos
    effective = g if research and research.signed_hydrostatics else np.abs(g)
    cpp = np.maximum(f(0), hmap + hb * f(-0.7335) * effective - f(9))
    # CVR picks the largest hundredth of resistance supporting fnorm.
    # Check the two adjacent grid points using the original division at ties.
    normal = f(s.normal)
    r = np.clip(np.floor(cpp / normal * f(100)) + f(1), f(40), f(160))
    r = np.where(cpp / (r / f(100)) < normal, np.maximum(r - f(1), f(40)), r)
    resistance = np.where(effective <= f(1.4), f(1.6), r / f(100))
    if research:
        resistance = research.resistance(resistance)
    if research and research.oxygen is not None:
        oxygen = research.oxygen.ratio(len(g))
    else:
        # Preserve the distinct BloodO2 pi literal in reference mode.
        projected = g * f(math.cos(tilt * f(math.pi if research else 3.12415926) / f(180)))
        oxygen = np.clip(f(100) * (f(13.5) - projected) / f(9), f(0), f(100)) / f(100)
    pressures = np.column_stack(
        (
            cpp,
            hmap + (he + f(1.6)) * f(-0.7335) * effective - f(22),
            hmap + he * f(-0.7335) * effective - f(11),
        )
    )
    flow = np.clip(pressures / resistance[:, None], f(0), normal) * oxygen[:, None]
    banks = [_bank(flow[:, i], s, i != 0) for i in range(3)]
    reserve, life, counts = (np.column_stack(cols) for cols in zip(*banks, strict=True))
    return Simulation(
        EXPERIMENTAL if research else REFERENCE,
        research,
        g,
        hmap,
        cpp,
        resistance,
        oxygen,
        flow,
        reserve,
        life,
        counts,
        periodic,
    )


def simulate_profile(
    profile_id: str, config: PilotConfig | None = None, *, research: Research | None = None
) -> Simulation:
    """Use the catalog without invoking the native binary."""
    return _simulate(to_ramps(load_profile(profile_id)), config or PilotConfig(), research)


def simulate_trace(
    times_s: Sequence[float],
    gz: Sequence[float],
    config: PilotConfig | None = None,
    *,
    research: Research | None = None,
) -> Simulation:
    """Linearly interpolate a signed, timestamped trace on the same grid as flight."""
    return _simulate(trace_to_ramps(times_s, gz), config or PilotConfig(), research)
