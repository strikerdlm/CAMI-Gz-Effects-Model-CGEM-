"""Rebuild compact TypeScript inputs and native test vectors from a verified CGEM checkout."""

import hashlib
import json
import sys
from pathlib import Path

import pandas as pd

root = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(root))
from aerobatic_profiles import PROFILES, load_profile, to_ramps
from maneuvers_catalog import CATALOG

target = Path(__file__).resolve().parents[2] / "src" / "calculators"
catalog = target / "cgemProfiles.json"
names = {
    key: data["name"] for key, data in json.loads(catalog.read_text("utf-8")).items()
}
parquet = root / "data/datasets/cgem_synthetic_v2.parquet"
meta = json.loads(parquet.with_suffix(".meta.json").read_text("utf-8"))


def verify(file, sha):
    if hashlib.sha256(file.read_bytes()).hexdigest() != sha:
        raise ValueError(f"Source bytes differ from v2 manifest: {file}")


def dump(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


verify(parquet, meta["parquet_sha256"])
profiles = {}
for key, (filename, _) in sorted(PROFILES.items()):
    spec = meta["profiles"][key]
    verify(root / "Aerobatics_sample_inputs" / filename, spec["sha256"])
    profiles[key] = {
        "name": names[key],
        "category": CATALOG[key].category,
        "sha256": spec["sha256"],
        "kind": "held_g" if spec["source"] == "synthetic" else "rate_g_per_s",
        "ramps": to_ramps(load_profile(key)),
    }
catalog.write_text(
    "{\n"
    + ",\n".join(f"  {dump(k)}: {dump(v)}" for k, v in profiles.items())
    + "\n}\n",
    encoding="utf-8",
    newline="\n",
)

# Group identical input configurations, retaining even redundant multiplier cases.
rows = pd.read_parquet(parquet)
if len(rows) != 1944 or set(rows.status) != {"ok"}:
    raise ValueError("Expected all 1,944 successful CGEM v2 replays")
inputs = [
    "who_profile",
    "dehydration_level",
    "g_tolerance_multiplier",
    "gsuit_max_psi",
    "gsuit_coverage_fraction",
    "agsm_effectiveness",
    "pbg_max_mmhg",
]
targets = [
    "time_to_greyout_s",
    "time_to_blackout_s",
    "time_to_gloc_s",
    "hlap_min",
    "c_bank_min",
]
vectors = []
for values, group in rows.groupby(inputs, dropna=False):
    pilot = dict(zip(inputs, (None if pd.isna(v) else v for v in values), strict=True))
    ordered = group.set_index("maneuver").loc[list(profiles)]
    vectors.append(
        dump(
            {
                "pilot": pilot,
                "targets": json.loads(ordered[targets].to_json(orient="values")),
            }
        )
    )
(target / "fixtures").mkdir(exist_ok=True)
(target / "fixtures/cgem-v2.json").write_text(
    "[\n" + ",\n".join(vectors) + "\n]\n", encoding="utf-8", newline="\n"
)
