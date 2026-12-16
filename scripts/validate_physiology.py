"""Compare every emitted row with Python, keeping both clocks and all counters."""

from __future__ import annotations

import argparse
import hashlib
import json
import platform
import shutil
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from itertools import pairwise
from pathlib import Path

import numpy as np
import pandas as pd

from aerobatic_profiles import PROFILES
from cgem_ext.data.generate_dataset import RowSpec, _enumerate_grid
from cgem_ext.physiology import REFERENCE, simulate_profile
from cgem_wrapper import PilotConfig, _resolve_cgem_executable, run_cgem_for_profile

ROOT = Path(__file__).resolve().parents[1]
FIELDS = ("g", "geff", "c_bank", "f_con", "f_vis", "f_bo", "bo_bank", "hlap")
# Native F*.3 rounding accounts for 0.0005. Allow an additional half of a
# printed unit for numerical differences. Event clocks and counters are exact.
ATOL = 0.001
EDGES = (0, 12, 19, 26, 34, 42, 50, 58, 66, 74, 78, 82, 86)


def read_table(path: Path) -> np.ndarray:
    lines = path.read_text().splitlines()
    start = next(i for i, line in enumerate(lines) if line.split()[:3] == ["Time", "G", "Geff"])
    return np.asarray(
        [
            [float(line[a:b]) for a, b in pairwise(EDGES)]
            for line in lines[start + 1 :]
            if line.strip()
        ]
    )


def compare(spec: RowSpec) -> dict:
    cfg = PilotConfig(
        who_profile=spec.who_profile,
        dehydration_level=spec.dehydration_level,
        gsuit_max_psi=spec.gsuit_max_psi,
        gsuit_coverage_fraction=spec.gsuit_coverage_fraction,
        agsm_effectiveness=spec.agsm_effectiveness,
        pbg_max_mmhg=spec.pbg_max_mmhg,
    )
    native, folder = run_cgem_for_profile(spec.maneuver, cfg)
    try:
        expected = read_table(folder / "output.out")
    finally:
        shutil.rmtree(folder)
    sim = simulate_profile(spec.maneuver, cfg)
    actual = sim.native_records()
    n = min(len(expected), len(actual))
    diff = np.abs(expected[:n, 1:9] - actual[:n, 1:9])
    clocks = (expected[:n, [0, 9, 10, 11]] != actual[:n, [0, 9, 10, 11]]).any(axis=1)
    wrong = np.flatnonzero(clocks | (~np.isfinite(diff) | (diff > ATOL)).any(axis=1))
    first = int(wrong[0]) if wrong.size else n
    issue = None
    if wrong.size or len(expected) != len(actual):
        issue = {
            "row_id": spec.row_id,
            "record_index": first,
            "fortran": expected[first : first + 1].tolist(),
            "python": actual[first : first + 1].tolist(),
        }
    return {
        "samples": len(expected),
        "warnings": [v for v in native.native_stderr.split() if v.startswith("IEEE_")],
        "clocks": not clocks.any() and len(actual) == len(expected),
        "error": diff.max(axis=0),
        "issue": issue,
        "targets": [
            native.time_to_greyout_s,
            native.time_to_blackout_s,
            native.time_to_gloc_s,
            min(native.c_bank_values or []),
            min(native.hlap_values or []),
        ],
        "events": list(expected[-1, 9:].astype(int)),
    }


def validate(workers: int) -> dict:
    data = ROOT / "data/datasets/cgem_synthetic_v2.parquet"
    df = pd.read_parquet(data).set_index("row_id")
    specs = list(_enumerate_grid(sorted(PROFILES), arms=("standard", "custom"), master_seed=42))
    if set(df.index) != {s.row_id for s in specs} or not df.index.is_unique:
        raise ValueError("Grid and dataset identifiers disagree")
    with ProcessPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(compare, specs, chunksize=8))
    issues = [r["issue"] for r in results if r["issue"]]
    fields = [
        "time_to_greyout_s",
        "time_to_blackout_s",
        "time_to_gloc_s",
        "c_bank_min",
        "hlap_min",
    ]
    truth = df.loc[[s.row_id for s in specs], fields].to_numpy(dtype=float)
    replayed = np.array([r["targets"] for r in results], dtype=float)
    targets = (truth == replayed) | (np.isnan(truth) & np.isnan(replayed))
    errors = np.max([r["error"] for r in results], axis=0)
    return {
        "version": REFERENCE,
        "scope": "all printed external rows, shipped executable, synthetic grid",
        "platform": f"{platform.system()} {platform.machine()}",
        "python": platform.python_version(),
        "numpy": np.__version__,
        "native_ieee_flags": dict(Counter(flag for r in results for flag in r["warnings"])),
        "v2_fields": fields,
        "sha256": {
            p.name: hashlib.sha256(p.read_bytes()).hexdigest()
            for p in (
                _resolve_cgem_executable(),
                ROOT / "src/cgem.f",
                ROOT / "gloc_inp.dat",
                data,
                data.with_name("cgem_synthetic_v1.parquet"),
            )
        },
        "runs": len(results),
        "printed_rows": sum(r["samples"] for r in results),
        "transition_totals_gloc_greyout_blackout": np.sum(
            [r["events"] for r in results], axis=0
        ).tolist(),
        "exact_clock_and_counter_runs": sum(r["clocks"] for r in results),
        "absolute_tolerance": ATOL,
        "max_errors": dict(zip(FIELDS, errors.tolist(), strict=True)),
        "v2_native_fields": int(targets.size),
        "v2_native_matches": int(targets.sum()),
        "failed_runs": len(issues),
        "first_divergence": issues[0] if issues else None,
        "passed": not issues and bool(targets.all()),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=2)
    result = validate(parser.parse_args().workers)
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["passed"] else 1)
