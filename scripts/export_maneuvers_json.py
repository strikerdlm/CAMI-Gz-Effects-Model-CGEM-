"""Export `maneuvers_catalog.CATALOG` + Aerobatics_sample_inputs/*.txt
to a single JSON manifest consumed by the frontend at build time.

Output: frontend/src/data/maneuvers.json
Run:    python3 scripts/export_maneuvers_json.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(REPO_ROOT))
sys.path.insert(0, str(SCRIPTS_DIR))

from attitude_synthesis import attach_attitude_to_samples  # noqa: E402

from aerobatic_profiles import PROFILES, RATE_SOURCES, load_profile, to_ramps  # noqa: E402
from maneuvers_catalog import CATALOG  # noqa: E402

OUTPUT = REPO_ROOT / "frontend" / "src" / "data" / "maneuvers.json"


def main() -> None:
    if set(CATALOG) != set(PROFILES):
        raise ValueError("Catalog and profile identifiers differ")
    records: list[dict] = []
    for identifier, meta in sorted(CATALOG.items()):
        filename = PROFILES[identifier][0]
        samples: list[dict[str, float]] = []
        g = 1.0
        ramps = to_ramps(load_profile(identifier))
        for rate, ms in ramps:
            end = round(g + rate * ms / 1000, 8)
            samples.append({"start_nz": g, "nz": end, "duration_ms": ms})
            g = end
        enriched_samples = attach_attitude_to_samples(
            meta.identifier,
            meta.category.value,
            meta.aresti_family,
            meta.description,
            samples,
        )
        records.append({
            "id": meta.identifier,
            "filename": filename,
            "category": meta.category.value,
            "description": meta.description,
            "aircraft": meta.aircraft,
            "input_kind": "rate_g_per_s" if identifier in RATE_SOURCES else "held_g",
            "peak_pos_gz": max(s["nz"] for s in samples),
            "peak_neg_gz": min(0, min(s["nz"] for s in samples)),
            "onset_rate_g_per_s": max(abs(rate) for rate, _ in ramps),
            "total_duration_s": sum(ms for _, ms in ramps) / 1000,
            "aresti_family": meta.aresti_family,
            "aresti_code": meta.aresti_code,
            "sustained_gz": meta.sustained_gz,
            "sustained_duration_s": meta.sustained_duration_s,
            "hemodynamic_concern": meta.hemodynamic_concern,
            "source": meta.source,
            "tags": list(meta.tags),
            "samples": enriched_samples,
        })

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(records, indent=2, ensure_ascii=False), encoding='utf-8')

    print(f"wrote {len(records)} maneuvers to {OUTPUT}")


if __name__ == "__main__":
    main()
