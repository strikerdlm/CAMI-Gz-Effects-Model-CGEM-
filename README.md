# CGEM — CAMI G-Effects Model and Python physiology

[![Python](https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white)](https://www.python.org)
[![Platform](https://img.shields.io/badge/Platform-Linux%20%7C%20macOS%20%7C%20Windows-lightgrey)](https://en.wikipedia.org/wiki/Cross-platform)
[![Frontend](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-3178C6?logo=react&logoColor=white)](https://react.dev)
[![API](https://img.shields.io/badge/API-FastAPI-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Software](https://img.shields.io/badge/Software-MIT-green)](pyproject.toml)

Software platform for modelling G-induced loss of consciousness (G-LOC) with the FAA CAMI G-Effects Model (CGEM) and an additive machine-learning extension layer. The original FAA Fortran physiology core (`src/cgem.f`) is preserved byte-for-byte. The Python extension (`cgem_ext/`) provides a surrogate emulator, out-of-distribution (OOD) detection, global sensitivity analysis, conformal uncertainty quantification, and a FastAPI service consumed by a Vite + React + TypeScript frontend.

Developed by **Dr. Diego Malpica** (Direction of Aerospace Medicine, Colombian Aerospace Force — Aerospace Scientific Department). Forked from the original [FAA AAM-631 CGEM project](https://doi.org/10.21949/1524439).

---

## Choose a workspace

| For this task | Start here | Evidence to keep |
|---|---|---|
| Replay a signed exposure | [Physiology guide](docs/models/physiology.md) | Input units, engine, subject, countermeasures and event clock |
| Compare FAA, CGEM-Dynamic and recorded heart MAP | [Browser replay and exports](docs/cgem-dynamic/reproducibility.md) | Original signals, clock, JSON receipt, model version and [validation limits](docs/cgem-dynamic/model-card.md) |
| Inspect the Extra 300L and vision demo | [Flight lab](frontend/FLIGHT_SIMULATOR.md) | Simulated duration, native availability and export receipt |
| Compare a catalog across pilots | [Batch and prediction](frontend/README.md#reading-the-results) | Named or inline input, envelope status, event probability and conditional timing |
| Integrate the lab into another application | [Embedded build](frontend/README.md#embedded-flight-lab) | Local host, pinned source, original input hashes and [aircraft provenance](frontend/public/models/README.md) |

**HumanPerformanceCalcs integration.** Atmospheric → CAMI G-Effects Model provides a separate TypeScript replay. Its companion runs this repository's flight lab, dashboard, prediction, sweep, analysis and settings locally. Only a catalog ID passes from replay to a matching view. Review the pilot and engine separately in each workspace.

Use these tools for research and education. Software agreement cannot establish individual G tolerance or fitness to fly.

## Python physiology and validation

**Release 0.2.0** adds a standalone reference calculation and a separately versioned research engine. Open **Prediction → Physiology engine** to choose native Fortran, Python reference or an experimental 5 s delay cap. Only the native executable runs the internal centrifuge controller. These are research simulations. Individual pilot risk remains unvalidated.

```python
from cgem_ext.physiology import Research, simulate_profile

reference = simulate_profile("outside_inside_vert8")
print(reference.transitions)
experimental = simulate_profile("outside_inside_vert8", research=Research(delay="capped"))
```

All **1,944 external-profile replays** matched the shipped Linux executable's printed event clocks and counters. The maximum absolute error across eight numeric fields was ≤0.0005 over 26,441 rows. The executable signaled IEEE_DENORMAL in every run. The checks cover emitted records only. See the [physiology guide](docs/models/physiology.md), [parity results](docs/validation/python_parity.json) and [held-out benchmarks](docs/validation/exposure_benchmark.json).

**Migration.** Seven original profiles contain signed rates in G/s. Loading them as rates changes their exposures and event times. The other 65 use held G levels. V2 keeps 1,944 native rows for replay and 1,728 distinct cases for fitting and testing. Entire maneuvers stay together. In 264 held-out simulations, the full waveform descriptors reduced conditional G-LOC timing error from 1.764 to 0.476 s compared with the inline summaries on 12 positives. Blackout occurrence error increased slightly. Blackout and G-LOC timing intervals are unavailable with the present calibration sample.

## Explore the flight lab

Open **Flight lab → Vision demo** for a half-speed steep turn with an external view and a cockpit view on the same clock. Select a modeled loss or return of function to inspect its native sample. Seven guided [Extra 300L flights](docs/extra-300l-6dof.md) use a six-degree-of-freedom rigid body with estimated coefficients. The [N251EC instruments](frontend/FLIGHT_SIMULATOR.md) and animated control stick follow the flight clock.

**Replay** runs locally in the browser. Choose a catalog maneuver, a default solo flight or a signed Gz trace. **Compare this flight in Replay** transfers the exact generated exposure from Flight lab. The FAA reference is the default on direct entry. The experimental regional circulation model allows an initial heart pressure fall, but compensates too early in a [published +3 G comparison](docs/cgem-dynamic/validation-results.md). Its results are ineligible for individual decisions.

[![Extra 300L in the CGEM flight lab](frontend/public/steep-turn.webp)](frontend/public/steep-turn.webm)

## Historical v1 emulator benchmarks

The metrics below were produced from `cgem_synthetic_v1` (3,240 rows × 60 columns; 72 aerobatic, military, and extreme-post-stall maneuvers; master seed 42). Reproduction checks are implemented in `tests/`.

**Interpretation.** The original row split includes all 72 maneuvers in each partition. In the custom arm, 250 of 283 test rows share effective inputs with training. The external-profile code reads the historical G-tolerance multiplier but leaves the native output unchanged. The [overlap audit](docs/models/emulator_card.md#repeated-custom-inputs) and the [held-out maneuver analysis](docs/models/interval_calibration_audit.md) quantify this limitation. These results describe emulation of synthetic CGEM outputs. Individual human prediction and operational use require separate validation.

**Data correction.** New runs use the FAA ordering of peripheral and central vision flows. For the frozen v1 Parquet, see the [eight affected columns and replay check](docs/data/datasheet.md#interpreting-retinal-flow-and-time). All five targets matched across the historical 3,240-row replay at commit `4192faa0`. Use that revision to reproduce these tables.

### Surrogate emulator

#### Continuous targets

| Target | Test R² | RMSE | RF baseline R² |
|---|---|---|---|
| `hlap_min` (minimum heart-level mean arterial pressure) | **1.000** | 0.008 mmHg | 1.000 |
| `c_bank_min` (consciousness reserve bank) | **0.938** | 0.950 s | 0.939 |

#### Event classifiers

| Target | Test AUROC |
|---|---|
| `time_to_greyout_s` — event flag | **0.996** |
| `time_to_blackout_s` — event flag | **0.999** |
| `time_to_gloc_s` — event flag | **0.996** |

#### Conditional regressors

| Target | Test R² | RMSE | RF baseline R² |
|---|---|---|---|
| `time_to_greyout_s` | **0.880** | 0.519 s | −0.835 |
| `time_to_blackout_s` | **0.903** | 0.458 s | −1.427 |
| `time_to_gloc_s` | **0.821** | 1.142 s | −1.029 |

The RandomForest baseline shows negative R² on censored targets because its `predict_expected_time = P(event) × E[time | event]` is heavily damped on high-event-rate test rows; XGBoost's monotonicity-constrained two-stage approach is not subject to this issue.

### Mondrian split-conformal coverage

The seed-42 [calibration refit](docs/models/interval_calibration_audit.md) with XGBoost 3.4.1 counts covered rows over evaluated rows at nominal 95% coverage. Timing intervals use only runs with the corresponding event.

| Target | Row split | Held-out maneuvers |
|---|---:|---:|
| Minimum heart-level MAP | 470/487 | 454/495 |
| Minimum consciousness reserve | 467/487 | 463/495 |
| Greyout onset | 84/84 | 80/80 |
| Blackout onset | 58/58 | Insufficient calibration events |
| G-LOC onset | 31/36 | Insufficient calibration events |

Mean greyout interval width grew from 4.50 s to 17.05 s on held-out maneuvers. Grouped blackout and G-LOC calibration had 21 and 6 events respectively, below the 30-event fitting minimum. The [model card](docs/models/emulator_card.md) retains the historical estimates.

### OOD detector calibration and discrimination

#### Calibration

| Detector | Test in-envelope rate |
|---|---|
| Mahalanobis + split-conformal abstention | **0.953** |

#### Leave-one-group-out discrimination

| Fold held out | Mahalanobis AUROC | IsolationForest AUROC |
|---|---|---|
| `championship` | 0.576 | 0.551 |
| `military_acm` | 0.659 | 0.594 |
| `extreme_post_stall` | 0.600 | 0.588 |
| `conceptual` | 0.527 | 0.540 |

The moderate AUROC values reflect overlap between maneuver categories in the continuous feature space; the categories are not cleanly separable by the nine input dimensions. Additional details are documented in `docs/models/ood_card.md`.

### Sensitivity analysis stability

First-order (S1) and total-order (ST) Sobol indices computed via the surrogate at n_base = 1,024 (102,000 evaluations), wall-clock ~38 s. Stability assessed via Spearman rank correlation across two independent Saltelli samples.

| Target | Top driver (S1 / ST) | Second driver | ST > S1 note |
|---|---|---|---|
| `time_to_greyout_s` | `g_peak_abs` (0.65 / 0.88) | `profile_duration_s` (0.08 / 0.28) | Interaction effect g_peak × duration |
| `time_to_blackout_s` | `g_peak_abs` (0.74 / 0.92) | `profile_duration_s` (0.02 / 0.20) | Same |
| `time_to_gloc_s` | `g_peak_abs` (0.68 / 0.94) | `profile_duration_s` (0.09 / 0.25) | Same |
| `hlap_min` | `dehydration_level` (1.00 / 1.00) | `profile_duration_s` (~0) | Deterministically dominated by dehydration |
| `c_bank_min` | `g_peak_abs` (0.74 / 0.79) | `profile_duration_s` (0.17 / 0.22) | Weaker interaction than time targets |

Total-order Spearman rank correlations range from 0.983 to 1.000 across the five targets. First-order correlations range from 0.466 to 0.983; near-zero S1 values are sensitive to small changes in features whose effects are primarily interaction-mediated.

### Evaluation speed

| Method | Time per row | Notes |
|---|---|---|
| Direct CGEM subprocess | ~9 ms | Single core, isolated tmpdir |
| XGBoost surrogate | ~50 µs | In-process, single core |
| **Speedup** | **~180×** | Vectorises across batches |

The surrogate reduces the per-row evaluation time used by large Sobol and Morris batches.

---

## Architecture

```
cgem-ext/
├── src/cgem.f                  # FAA Fortran core — NEVER MODIFIED
├── cgem_wrapper.py             # Subprocess wrapper; public API preserved
│
├── cgem_ext/
│   ├── exposure.py             # Canonical requested waveform
│   ├── physiology/             # Reference, experiments and pilot evaluation
│   ├── data/
│   │   ├── generate_dataset.py # Parallelized CGEM runner → parquet
│   │   └── splits.py           # Maneuver grouping and historical splits
│   ├── ood/
│   │   ├── features.py         # 28 named / 15 inline features, 17 for v1
│   │   ├── mahalanobis.py      # Historical MinCovDet detector
│   │   ├── exposure.py         # V2 standardized shrinkage covariance
│   │   ├── conformal.py        # Split-conformal abstention layer
│   │   └── baseline.py         # IsolationForest baseline
│   ├── surrogate/
│   │   ├── features.py         # Re-exports OOD feature space
│   │   ├── targets.py          # 5-target catalogue + monotonicity priors
│   │   ├── xgb.py              # XGBSurrogate + TwoStageXGBSurrogate
│   │   ├── baseline.py         # RFSurrogate + TwoStageRFSurrogate
│   │   └── conformal.py        # MondrianSplitConformal (per category)
│   ├── sensitivity/
│   │   ├── space.py            # 9-d Sobol problem definition
│   │   ├── sobol.py            # SobolAnalyzer (SALib Saltelli)
│   │   └── morris.py           # MorrisAnalyzer (elementary effects)
│   └── api/
│       ├── schemas.py          # Pydantic v2 wire contract (preserves
│       │                       #   pulse-sim CGEMRun JSON shape)
│       ├── state.py            # Lifespan-managed AppState model store
│       ├── main.py             # FastAPI application
│       └── Dockerfile          # python:3.12-slim + cgem binary baked in
│
├── frontend/                   # Vite 7 · React 19 · TS 5.9 · ECharts 5.6
├── legacy/streamlit/           # Deprecated Streamlit demos (still run)
├── data/
│   ├── datasets/               # Frozen v1 and v2 tables with manifests
│   └── results/sensitivity/    # Sobol + Morris CSVs + manifest
├── scripts/                    # run_sensitivity.py · export_openapi.py
├── tests/                      # Contract, model, API, and integration tests
└── docs/
    ├── api/openapi.json        # Auto-exported OpenAPI spec
    ├── models/                 # Model cards (Mitchell et al. 2019)
    └── data/                   # Datasheet (Gebru et al. 2018)
```

The original FAA Fortran binary is invoked unchanged through `cgem_wrapper.run_cgem_for_profile`, **and** the FastAPI `/run-cgem` response mirrors the v2.2.0 `CGEMRun` JSON shape that pulse-sim's `cgem_bridge.load_cgem_json` consumes. Both contracts are enforced by regression tests in `tests/test_contract.py` and `tests/test_api.py` on every push.

---

## Run the Web Application

The application has two processes: the Python API on port 8000 and the React frontend on port 5173. Keep both terminals open while using the app.

### Prerequisites

- Python 3.10–3.12.
- Node.js 20.19+ or 22.13+ (Node 22 LTS is recommended) and npm.
- Windows: the committed `cgem.exe` is used by the authoritative predictor.
- Linux: install the Fortran runtime with `sudo apt-get install -y libgfortran5` so the committed `cgem` binary can run.

### Windows PowerShell — step by step

1. Open PowerShell in the repository root and create the Python environment:

```powershell
cd path\to\CAMI-Gz-Effects-Model-CGEM-
py -3.12 -m venv .venv
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -e ".[ml,api,dev]"
```

If you already use a Conda environment, activate it instead of creating `.venv`, then run the two `python -m pip` commands above.

2. In the same terminal, start the API from the repository root:

```powershell
python -m uvicorn cgem_ext.api.main:app --host 127.0.0.1 --port 8000
```

Startup fits separate named and inline estimators with their OOD and calibration layers. Wait for Uvicorn startup to finish.

```text
Application startup complete.
```

`Waiting for application startup` means the API is not ready yet. Verify it from another PowerShell window:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/healthz
# Expected: status = ok
```

For automatic code reload during development, append `--reload` to the Uvicorn command.

3. Open a second PowerShell window, return to the repository, and start the frontend:

```powershell
cd path\to\CAMI-Gz-Effects-Model-CGEM-\frontend
npm install
npm run dev -- --host 127.0.0.1
```

4. Open [http://127.0.0.1:5173](http://127.0.0.1:5173). The CGEM API address shown in the UI should be `http://127.0.0.1:8000`.

### Linux or macOS

From the repository root:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -e ".[ml,api,dev]"
python -m uvicorn cgem_ext.api.main:app --host 127.0.0.1 --port 8000
```

In a second terminal, activate the environment, then run `cd frontend && npm install && npm run dev -- --host 127.0.0.1`. The authoritative Fortran call additionally requires a compatible `cgem` binary and runtime for the host OS.

### API service

The API exposes both physiology implementations, the emulator, OOD diagnostics, available prediction intervals and historical sensitivity estimates.

- API root: [http://127.0.0.1:8000](http://127.0.0.1:8000)
- Interactive API documentation: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)
- OpenAPI document: [http://127.0.0.1:8000/openapi.json](http://127.0.0.1:8000/openapi.json)

| Endpoint | Method | Purpose |
|---|---|---|
| `/`                       | GET  | Landing payload |
| `/healthz`                | GET  | Liveness probe |
| `/version`                | GET  | Package version + binary SHA-256 + dataset metadata |
| `/sensitivity/{target}`   | GET  | Archived v1 Sobol indices for one target |
| `/predict`                | POST | One-row prediction (surrogate + conformal prediction interval + OOD flag) |
| `/sweep`                  | POST | Batched predictions (1..10,000 rows) |
| `/simulate-flight`        | POST | Guided Extra 300L flight frames and original CGEM response to signed axial load |
| `/run-cgem`               | POST | Native Fortran subprocess preserving the v2.2.0 pulse-sim JSON format |
| `/simulate-python`        | POST | Python external reference or opt-in research simulation with all transitions |

A frozen OpenAPI spec is committed at [`docs/api/openapi.json`](docs/api/openapi.json) for frontend codegen.

### Docker

```bash
docker build -f cgem_ext/api/Dockerfile -t cgem-ext-api:0.2.0 .
docker run --rm -p 8000:8000 cgem-ext-api:0.2.0
# Single-stage python:3.12-slim image with libgfortran5, the cgem binary,
# the canonical dataset, and the precomputed sensitivity CSVs baked in.
# Healthcheck on /healthz with a 90 s start grace.
```

### React + TypeScript frontend

Flight generation and API-backed analyses use FastAPI. Replay computes in the browser. The default API URL is
`http://127.0.0.1:8000`; set `VITE_API_URL` before `npm run dev` if the API is elsewhere.

```bash
cd frontend
npm install
npm run dev
# → http://localhost:5173
```

### If the UI says “API unreachable”

1. Confirm the API terminal reached `Application startup complete.`
2. Open [http://127.0.0.1:8000/healthz](http://127.0.0.1:8000/healthz) and confirm `{"status":"ok"}`.
3. In the frontend **Settings** page, set the API base URL to `http://127.0.0.1:8000` or click **Default**.
4. Make sure port 8000 is not occupied by a stale process: `Get-NetTCPConnection -LocalPort 8000 -State Listen` in PowerShell.
5. Start Uvicorn with `python -m uvicorn ...` so it uses the same environment where the project dependencies were installed.

The historical v1 Sobol CSV is committed at `data/results/sensitivity/sobol_first_total.csv`, so the Global Sensitivity panel works as soon as the API is ready. To deliberately regenerate Sobol and Morris results, run `python -m scripts.run_sensitivity` from the repository root and restart the API afterward.

Frontend features:

- **Prediction** offers the v2 surrogate, the original executable and two Python modes. The selected engine and the experimental settings appear with the results.

See the [interval calibration audit](docs/models/interval_calibration_audit.md) for API fields, finite-score eligibility and synthetic held-out-maneuver results.
- **Batch page** — a single `POST /sweep` over all 72 maneuvers; sortable table with per-row OOD score and event probability.
- **Analysis page** — Sobol indices panel (S1 + ST bars) per target, served from the precomputed CSV via `/sensitivity/{target}`; the existing maneuver-explanation tree is preserved.
- **Dashboard** — `/version` status header showing package version + binary SHA + dataset seed.

### Legacy Streamlit demos (deprecated, still work)

```bash
streamlit run legacy/streamlit/enhanced_app.py
```

---

## Python API

### Standard use

```python
import shutil
from cgem_wrapper import run_cgem_for_profile, PilotConfig

cfg = PilotConfig(
    who_profile=2,
    gsuit_max_psi=5.0,
    gsuit_coverage_fraction=0.35,
    agsm_effectiveness=0.5,
    seat_tilt_deg=10.0,
)

result, run_dir = run_cgem_for_profile("hammerhead", config=cfg)
try:
    print(result.time_to_greyout_s, result.time_to_blackout_s, result.time_to_gloc_s)
finally:
    shutil.rmtree(run_dir)
```

### ML surrogate (fast prediction + uncertainty)

```python
import pandas as pd
from cgem_ext.data.splits import effective_grid, split_by_maneuver
from cgem_ext.surrogate import XGBSurrogate, TwoStageXGBSurrogate, MondrianSplitConformal

df = effective_grid(pd.read_parquet("data/datasets/cgem_synthetic_v2.parquet"))
train_df, val_df, test_df = (df.iloc[i] for i in split_by_maneuver(df, seed=42))

# Continuous target
xgb = XGBSurrogate("hlap_min").fit(train_df)
cp  = MondrianSplitConformal(alpha=0.05).fit(
    cal_predictions=xgb.predict(val_df),
    cal_targets=val_df["hlap_min"],
    cal_strata=val_df["maneuver_category"],
)
lo, hi = cp.predict_interval(test_predictions=xgb.predict(test_df), test_strata=test_df["maneuver_category"])

# Censored time target — classifier + conditional regressor
two = TwoStageXGBSurrogate("time_to_gloc_s").fit(train_df)
p_event  = two.predict_event_probability(test_df)   # P(G-LOC occurs)
t_cond   = two.predict(test_df)                      # E[t | G-LOC occurs]
```

### OOD detection

```python
from cgem_ext.ood import ConformalAbstention
from cgem_ext.ood.exposure import ExposureOOD

ood = ExposureOOD().fit(train_df)
abstain = ConformalAbstention(alpha=0.05).calibrate(ood.score(val_df))
in_envelope = abstain.is_in_envelope(ood.score(test_df))   # True → in-distribution
```

### FastAPI client

```python
import httpx

with httpx.Client(base_url="http://localhost:8000") as c:
    r = c.post("/predict", json={
        "maneuver": {"maneuver": "high_g_turn"},
        "pilot": {
            "who_profile": 2,
            "countermeasures_label": "agsm",
            "agsm_effectiveness": 0.6,
        },
    })
    out = r.json()
    print("OOD:", out["ood"], "score:", round(out["ood_score"], 1))
    for t in out["targets"]:
        interval = (t["lo"], t["hi"]) if t["lo"] is not None else "unavailable"
        print(t["target"], t["point"], t["event_probability"], interval)
```

---

## Maneuver Library

72 registered profiles across five categories, curated from Aresti/IAC catalogues, fighter-doctrine BFM manuals, and post-stall literature. Nominal descriptions live in `maneuvers_catalog.py`. Use the [versioned manifest](data/datasets/cgem_synthetic_v2.meta.json) and `cgem_ext.exposure` for quantitative work.

| Category | Count | Representative maneuvers |
|---|---|---|
| Championship (Aresti / IAC) | 35 | Hammerhead, loop, Cuban eight, outside loop, tailslide, snap roll (3 variants), hesitation roll (4-pt / 8-pt), Lomcovák, English bunt, torque roll |
| Military ACM / BFM | 22 | 9-G defensive break, sustained 9-G turn, corner velocity turn, high/low yo-yo, barrel roll, lag pursuit, scissors (flat/rolling), push-pull missile evasion, rate fight (8 G / 22 s) |
| Extreme / post-stall | 12 | Pugachev's Cobra, Kulbit, Herbst J-turn, Russian helicopter, falling leaf, snake-modulated falling leaf, inverted Cobra |
| Conceptual (push-pull stress) | 3 | Triple push-pull loop / Immelmann / split-S |

### Batch runner

```bash
# All 72 maneuvers × all pilot configs × all WHO presets
python run_cgem_batch.py --maneuvers all --who all --configs all

# Generate per-maneuver hemodynamic Markdown report
python tools/build_hemodynamics_report.py
# → docs/MANEUVER_HEMODYNAMICS.md
```

Available `--configs`: `no_countermeasures`, `gsuit_only`, `agsm_only`, `full_countermeasures`, `dehydrated`.

**Model caveats for high-onset maneuvers**

- The synthetic 1 ms steps can produce extreme numerical rates. They are encoding artifacts. Avoid interpreting these transitions as measured rates or evidence of tolerance.
- CGEM models ±Gz only. Lateral (Gy) and longitudinal (Gx) loads from flat spins and tumbling maneuvers are not represented; the +Gz time series understates physiological stress for those cases.

---

## Historical v1 global sensitivity analysis

SALib Sobol + Morris screening driven by the surrogate (102,000 evaluations, ~38 s).

```bash
python scripts/run_sensitivity.py
# Writes to data/results/sensitivity/: sobol_first_total.csv,
# sobol_second_order.csv, morris.csv, manifest.json
```

In this surrogate sensitivity experiment the dehydration input accounts for nearly all variation in minimum heart-level MAP (S1 and ST round to 1.0). This reflects the programmed assumptions and sampled input ranges. All time-to-event outputs are primarily driven by **g_peak_abs**, with a meaningful interaction with `profile_duration_s` (ST > S1). Countermeasures (AGSM, G-suit, pressure breathing) contribute ~5–10 % to total-order effects on the time-to-event targets. Full tables are in `data/results/sensitivity/`.

---

## Reproducibility

- **Fortran reference** and original inputs are pinned in the [validation record](docs/validation/python_parity.json) and [v2 manifest](data/datasets/cgem_synthetic_v2.meta.json).
- **Datasets** include the original v1 table and v2 replay. The generator defaults to v2 and protects v1 against overwrite.
- **Splits** use `effective_grid` followed by `split_by_maneuver` with seed 42. The historical v1 row split remains available for reproduction.
- **CI**: GitHub Actions matrix (Python 3.10/3.11/3.12) — `pytest`, `ruff`, `mypy`, plus a dedicated `pulse-sim-contract` job on every push.

---

## References

| Citation | DOI |
|---|---|
| Copeland & Whinnery (2023). *Gz-induced effects computer model* (DOT/FAA/AM-23/6) | [10.21949/1524446](https://doi.org/10.21949/1524446) |
| Copeland (2021). *CGEM User's Guide* (DOT/FAA/AM-23/5) | [10.21949/1524438](https://doi.org/10.21949/1524438) |
| Mitchell et al. (2019). *Model Cards for Model Reporting* | [arXiv:1810.03677](https://arxiv.org/abs/1810.03677) |
| Gebru et al. (2018). *Datasheets for Datasets* | [arXiv:1803.09010](https://arxiv.org/abs/1803.09010) |
| Romano et al. (2019). *Conformalized quantile regression* | [arXiv:1905.03222](https://arxiv.org/abs/1905.03222) |
| Whinnery & Forster (2015). *Neurologic state transitions*. Visual Neuroscience, 32, E008 | [10.1017/S095252381500005X](https://doi.org/10.1017/S095252381500005X) |
| Whinnery, Forster & Rogers (2014). *+Gz recovery of consciousness curve*. Extreme Physiology & Medicine, 3, 9 | [10.1186/2046-7648-3-9](https://doi.org/10.1186/2046-7648-3-9) |
| Eiken et al. (2017). *Intraocular pressure and cerebral oxygenation during prolonged headward acceleration*. European Journal of Applied Physiology, 117, 61–72 | [10.1007/s00421-016-3499-3](https://doi.org/10.1007/s00421-016-3499-3) |
| Eiken & Grönkvist (2013). *Supra-tolerance +Gz exposures*. Aviat Space Environ Med, 84(3), 196–205 | [10.3357/asem.3436.2013](https://doi.org/10.3357/asem.3436.2013) |
| Tripp et al. (2009). *Cerebral oxygen saturation and G-LOC*. Human Factors, 51(6), 775–784 | [10.1177/0018720809359631](https://doi.org/10.1177/0018720809359631) |
| Newman & Callister (2009). *Gz environment in F/A-18 ACM*. Aviat Space Environ Med | [10.3357/asem.2361.2009](https://doi.org/10.3357/asem.2361.2009) |
| Ryoo et al. (2004). *Consciousness monitoring with NIRS under +Gz*. Med Eng Phys | [10.1016/j.medengphy.2004.07.003](https://doi.org/10.1016/j.medengphy.2004.07.003) |
| Rossen, Kabat & Anderson (1943). *Acute arrest of cerebral circulation*. Arch Neurol Psychiatry | [10.1001/archneurpsyc.1943.02290230022002](https://doi.org/10.1001/archneurpsyc.1943.02290230022002) |

For historical FAA technical reports, see the [FAA Office of Aerospace Medicine portal](https://www.faa.gov/go/oamtechreports) and the [ROSA P repository](https://rosap.ntl.bts.gov).

---

## Attribution

- **Original FAA CGEM model**: Kyle Copeland and collaborators, FAA Civil Aerospace Medical Institute (CAMI), AAM-631. See source headers in `src/cgem.f`. Please retain attribution to the FAA CGEM model in derivative works.
- **This fork and ML extension layer**: Dr. Diego Malpica, MD — Direction of Aerospace Medicine, Colombian Aerospace Force, Aerospace Scientific Department.

AI assistants were used for code scaffolding and documentation editing. All commits are sole-authored by `strikerdlm`.

---

## Disclaimer

This toolkit is intended for research, education, and training support. It does not substitute for operational aeromedical guidance or certification. Not an official product of the FAA or the U.S. Department of Defense. All views are those of the contributors.
