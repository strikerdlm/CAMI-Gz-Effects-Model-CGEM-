# Datasheet — `cgem_synthetic_v1`

> Historical v1 results. The current service uses the [v2 grouped evaluation and physiology engines](../models/physiology.md). Use commit `4192faa0` to replay v1.

A synthetic dataset of CAMI G-Effects Model (CGEM) outputs over a structured cross-product of aerobatic maneuvers and pilot configurations. Used to train and validate the surrogate emulator (`cgem_ext.surrogate`), the OOD detector (`cgem_ext.ood`), and the global sensitivity analysis (`cgem_ext.sensitivity`) shipped in the v0.1.0 ML extension layer.

This datasheet follows the framework of Gebru *et al.* (2018), [*Datasheets for Datasets*](https://arxiv.org/abs/1803.09010).

---

## Motivation

**For what purpose was the dataset created?** To enable rigorous benchmarking of an ML extension layer (surrogate, OOD detection, sensitivity analysis, conformal uncertainty quantification) on top of the FAA's validated CGEM Fortran model, *before* centrifuge validation against the lab's own subjects becomes available. The synthetic-only approach is a deliberate v1 boundary documented in `docs/publication/Q1_PAPER_PLAN.md`: paper 1 validates the framework against CGEM as ground truth; paper 2 extends to published external centrifuge data; paper 3 extends to own-centrifuge subjects.

**Who created the dataset?** Dr. Diego Malpica, MD (Direction of Aerospace Medicine, Colombian Aerospace Force, Aerospace Scientific Department). ORCID: 0000-0002-2257-4940.

**Who funded the creation?** Self-funded research; no external sponsorship.

---

## Composition

**What do the instances represent?** Each row represents one CGEM simulation run for a (maneuver, pilot configuration) pair. The maneuver is one of 72 registered aerobatic / military / extreme profiles; the pilot configuration combines a `who_profile` (FAA standard subject 1–6, or custom), a G-tolerance multiplier, a dehydration tier, and a countermeasures tier.

**How many instances?** 3,240 rows over the full grid:

| Arm | Cross-product | Rows / maneuver | Total |
|---|---|---|---|
| Standard | 6 `who_profile` × 3 countermeasures | 18 | 1,296 |
| Custom | 3 G-tolerance × 3 dehydration × 3 countermeasures | 27 | 1,944 |
| **Sum** | | **45** | **3,240** |

The standard arm uses six FAA presets. For custom subjects the wrapper adjusts selected pressures and flows according to the dehydration tier. These are programmed assumptions. The external-profile routine [`custom()`](../../src/cgem.f#L1379-L1547) reads the G-tolerance multiplier but leaves its outputs unchanged. Only the separate internal centrifuge summaries scale time to unconsciousness by that multiplier.

The 1,944 custom rows form **648 groups of three** after matching on maneuver, dehydration level, suit pressure and coverage, AGSM effectiveness and pressure breathing. Within every group all five surrogate targets agree across the three multiplier values, including censored events. These are repeated simulations of the same effective settings. The [model card](../models/emulator_card.md#repeated-custom-inputs) quantifies how often this places equivalent settings on both sides of the evaluation split.

**What does each instance consist of?** A flat row with the following column families:

- *Identification*: `row_id`, `maneuver`, `arm`, `who_profile`, `g_tolerance_multiplier`, `dehydration_label`, `dehydration_level`, `countermeasures_label`, `gsuit_max_psi`, `gsuit_coverage_fraction`, `agsm_effectiveness`, `pbg_max_mmhg`, `row_seed`.
- *Maneuver-summary features* (precomputed once per maneuver): `maneuver_category`, `aresti_family`, `catalog_onset_rate_g_per_s`, `g_peak_abs`, `g_min`, `g_max`, `dgdt_max_g_per_s`, `profile_duration_s`, `num_profile_samples`.
- *CGEM event-time scalars* (the regression targets): `time_to_greyout_s`, `time_to_blackout_s`, `time_to_gloc_s` (all nullable), and the matching binary flags `event_greyout`, `event_blackout`, `event_gloc`.
- *Time-series-derived statistics*: `{hlap, c_bank, bo_bank, f_con, f_vis, f_bo, g_eff}_{min,max,mean,final}`.
- *Status*: `status` ∈ {`ok`, `error`}; `error_msg`; `num_samples`.

### Interpreting retinal flow and time

The frozen v1 file contains a historical reversal in eight retinal flow columns. The native table follows [FAA CGEM User Guide, Appendix C](../OAM202305(User_Guide).md#appendix-c-sample-output-vertical-eight-maneuver) and [the native output statements](../../src/cgem.f#L1495-L1545). These flow variables incorporate the model's oxygen adjustment. The surrogate targets are independent of these column names.

| Physiological channel | Native column | Frozen v1 statistic prefix | New decoder prefix |
|---|---|---|---|
| Peripheral vision, onset of visual symptoms | `F_Vis` (FOG) | `f_bo_` | `f_vis_` |
| Central vision, blackout | `F_BO` (FON) | `f_vis_` | `f_bo_` |

Apply this mapping to `min`, `max`, `mean` and `final` only. The blackout bank and event flags retain their original meanings. The means weight native rows equally, including transition rows, so they depend on sampling cadence.

For catalog simulations the original generator adds a 1 ms step whenever the requested load changes. The feature `profile_duration_s` sums the specified hold times. The native API's `duration_s` includes the extra steps. CGEM emits the G and bank states just before it integrates each whole-second step, then emits any state transitions at their actual elapsed milliseconds. The last observation can precede the end of the exposure.

**Are there missing values?** Event-time scalars are `None` (parquet `null`) when the event did not occur during the maneuver. This is **not** missingness — it is right-censoring and is the rationale for the two-stage classifier-then-regressor pattern documented in `docs/architecture/ML_LAYER.md`.

**Is the dataset self-contained?** Yes. Maneuver definitions live in `Aerobatics_sample_inputs/*.txt`; the maneuver catalog (with category and Aresti metadata) lives in `maneuvers_catalog.py`. Both ship with this repo at the same commit as the dataset.

**Does the dataset contain confidential or sensitive content?** No. All maneuvers are publicly documented (Aresti CIVA catalogue, IAC programmes, ASEM/USAFSAM/NEDU literature). All pilot configurations are synthetic — no real subject's biometric data is included.

---

## Collection process

**How was the data acquired?** By executing the FAA-validated CGEM Fortran binary (`cgem` ELF / `cgem.exe`) once per row via the `cgem_wrapper.run_cgem_for_profile` Python wrapper. Each CGEM invocation receives the maneuver's `(Nz, duration_ms)` profile plus a `gloc_inp.dat` deck encoding the row's `PilotConfig`. The Fortran binary writes its output deck to a temporary directory; the wrapper parses it back into a `CGEMResult` dataclass; the dataset generator extracts the documented columns and writes them to parquet.

**What was the cross-product enumeration?** Implemented in `cgem_ext/data/generate_dataset.py:_enumerate_grid`. The generator yields a `RowSpec` per row; each `RowSpec` carries a deterministic per-row `seed` derived as `int.from_bytes(SHA256(f"{master_seed}|{row_id}").digest()[:4], "big")`. The master seed defaults to **42** and is recorded in the sidecar metadata.

**How was the data parallelised?** `multiprocessing.Pool` with `spawn` start method and `cpu_count - 1` workers. Each `run_cgem_for_profile` call creates its own `tempfile.mkdtemp` directory, so concurrent invocations are inherently isolated; no inter-worker locking is needed.

**Over what timeframe was the data collected?** The full grid generates in well under one minute on a modern multi-core CPU (~0.05 s/row × 3,240 rows ÷ N_workers). The dataset is regenerable at any time from the same seed with the same compiled binary.

**Was any preprocessing or filtering applied?** None at row generation time. Status-error rows (Fortran failures) are retained in the parquet and tagged via the `status` column; downstream ML code filters them at training time via `cgem_ext.data.splits.stratified_split(..., drop_status_error=True)`.

---

## Reproducibility

Reproduction depends on the following inputs.

1. The compiled CGEM binary, hashed by SHA-256 at generation time and written to `*.meta.json` (`binary_sha256` field).
2. The `aerobatic_profiles` and `maneuvers_catalog` modules at the same commit as the generator.
3. The master seed (default 42).
4. The package version (recorded as `cgem_ext.__version__`).
5. The tier definitions (`DEHYDRATION_LEVELS`, `COUNTERMEASURES_LEVELS`, `G_TOLERANCE_TIERS`, `WHO_PROFILES` — all written to `*.meta.json`).
6. The output decoder. New sidecars record `custom_output_decoder: custom-v2`. The archived v1 sidecar predates this field.

The following check replays the grid to a separate path and compares all values by row ID. Run it in the repository root. On Python 3.12.16, pandas 2.2.3 and the Linux binary with SHA-256 `a6f57c67616b78f5fee757cb066f356bd8ea9856cd1a941cc304c343334b7da7`, all 3,240 rows succeeded. The columns matched exactly after exchanging the eight historical retinal labels in memory. The frozen file remains unchanged.

```sh
python -m cgem_ext.data.generate_dataset --seed 42 --workers 3 --output replay.parquet
```

```python
import pandas as pd

frozen = pd.read_parquet("data/datasets/cgem_synthetic_v1.parquet").set_index("row_id").sort_index()
replay = pd.read_parquet("replay.parquet").set_index("row_id").sort_index()
rename = {
    f"{old}_{stat}": f"{new}_{stat}"
    for old, new in [("f_bo", "f_vis"), ("f_vis", "f_bo")]
    for stat in ("min", "max", "mean", "final")
}
pd.testing.assert_frame_equal(frozen, replay.rename(columns=rename)[frozen.columns], check_exact=True)
```

---

## Recommended uses

- Training the surrogate emulator (`cgem_ext.surrogate`) — Phase 3.
- Fitting the OOD detector envelope (`cgem_ext.ood`) — Phase 2.
- Driving global sensitivity analysis (`cgem_ext.sensitivity`) — Phase 4.
- As the in-distribution reference for OOD evaluation against held-out maneuver categories (leave-one-group-out via `cgem_ext.data.splits.leave_one_group_out`).

**Recommended _not-uses_**:

- Do **not** treat synthetic CGEM outputs as ground-truth physiological response of any specific real pilot. The synthetic-only validation strategy is documented in paper 1's Methods and Discussion; downstream consumers should respect that boundary.
- Do **not** use the dataset to fit a model and then claim centrifuge-validated performance — that's the explicit subject of paper 3, blocked on subject data.
- Do **not** mix this dataset with real centrifuge data without re-fitting the surrogate; the discrepancy term `δ(x) = real(x) − CGEM(x)` is the explicit subject of paper 2.

---

## Distribution

- **Repository**: `strikerdlm/CAMI-Gz-Effects-Model-CGEM-`, branch `feat/ml-layer-phase-0`.
- **Path**: `data/datasets/cgem_synthetic_v1.parquet` (full file in DVC; hash committed). Sidecar metadata at `data/datasets/cgem_synthetic_v1.meta.json` (committed).
- **Zenodo DOI**: TBD at paper-1 submission time (Phase 7).
- **License**: MIT (matches the rest of the repo).

---

## Maintenance

- **Versioning**: Frozen by name (`cgem_synthetic_v1`). Any change to the input grid, master seed, tier definitions, or the underlying compiled binary's SHA increments the version — `cgem_synthetic_v2`, etc. — and is **not** an in-place update.
- **Updates**: Tracked in `CHANGELOG.md` `[Unreleased]` block per phase.
- **Successor versions** will land alongside paper 2 (external-data discrepancy work) and paper 3 (own-centrifuge validation), each carrying its own datasheet.

---

## Limitations

- **Synthetic only** — the dataset reproduces a validated FAA model. It does **not** validate against centrifuge or in-flight physiological data. This is the explicit subject of paper 2 and paper 3 follow-ups.
- **Repeated custom settings** increase the number of rows per effective condition. Grouped evaluation helps assess transfer to unseen maneuver profiles.
- **Censored events** — many maneuver / pilot combinations do not trigger greyout/blackout/G-LOC. Each target's `event_*` flag identifies the observed events. Downstream models handle censoring via the two-stage pattern.
- **No instrumentation noise** — outputs are deterministic given inputs. Real centrifuge data carries noise that this dataset does not capture.
- **Six FAA presets only** — the custom arm exposes physiological variation but is bounded by the parameter ranges of `PilotConfig`. Out-of-range pilots (extreme age, unusual anthropometrics) are out of distribution and should be flagged by the OOD detector.

---

## Citation

> Malpica D. (2026). *cgem_synthetic_v1*: a synthetic CGEM dataset for ML-augmented G-LOC prediction. Repository `strikerdlm/CAMI-Gz-Effects-Model-CGEM-` v0.1.0. Zenodo DOI: *TBD at paper-1 submission*.

The underlying FAA CGEM model is cited separately:

> Copeland K. (2020). *Civil Aerospace Medicine Institute G-Effects Model (CGEM)*. Federal Aviation Administration Office of Aerospace Medicine, AAM-631.
