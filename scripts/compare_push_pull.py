"""Numerical sensitivity experiment on synthetic traces. No participant data."""

from __future__ import annotations

import json

import numpy as np

from cgem_ext.api.schemas import PilotConfigRequest
from cgem_ext.flight.adapter import run_trace
from cgem_ext.physiology import Research, simulate_trace


def compare() -> list[dict]:
    variants = {
        "python_reference": None,
        "research_cumulative": Research(),
        "research_capped": Research(delay="capped"),
        "research_recovering_tau_4s": Research(delay="recovering", recovery_tau_s=4),
    }
    rows = []
    for length in (1, 3, 5, 7, 10, 12):
        t = [0, 1, 1.5, 1.5 + length, 2 + length, 3 + length, 17 + length]
        gz = [1.0, 1, -1, -1, 1, 4, 4]
        start = 2 + length
        exposure = run_trace(t, gz, PilotConfigRequest(), "synthetic delay probe")
        if exposure.result is None:
            raise RuntimeError(exposure.reason)
        samples = exposure.result.data
        native = next(
            round(x - start, 3)
            for x, h in zip(samples.Time_s, samples.HLAP_mmHg, strict=True)
            if x > start and abs(x % 1 - 0.999) < 1e-6 and h > 100.1
        )
        row = {"plateau_s": length, "native_periodic_s": native}
        for name, options in variants.items():
            trial = simulate_trace(t, gz, research=options)
            if options is None:
                printed = (np.flatnonzero(trial.periodic_hlap > 100.1)[0] + 1) * 1000 - 1
                if round(printed / 1000 - start, 3) != native:
                    raise AssertionError("Periodic reference mismatch")
            after = trial.hlap[start * 1000 :]
            row[name + "_dense_s"] = float((np.flatnonzero(after > 100.1)[0] + 1) / 1000)
        rows.append(row)
    return rows


if __name__ == "__main__":
    print(json.dumps(compare(), indent=2))
