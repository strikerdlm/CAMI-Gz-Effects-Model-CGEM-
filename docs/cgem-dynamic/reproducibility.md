# Reproduce cardiovascular replay

[Model card](model-card.md) · [Equations](mathematical-formulation.md) · [Validation report](validation-results.md) · [Flight dynamics](../extra-300l-6dof.md)

## Start in the browser

Use the locked dependencies and Node 22.13+ in the 22.x series or Node 24+. In `frontend` run

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```

Open [Replay with an inside loop](http://127.0.0.1:5173/replay?lesson=loop). The default is **FAA CGEM Reference**. Choose **CGEM-Dynamic Research**, expand **3D cockpit**, seek along the plot and select **Full panel**. Compare the heart, cerebral and retinal channels. Select a countermeasure to inspect its assumptions. With modeled strain enabled the comparator also computes a relaxed run. **Compare six subjects** runs the same exposure and countermeasures with each of the six presets. It excludes recorded pressure from both synthetic arms.

![Extra 300L N251EC panel in browser replay during a simulated inside loop](inside-loop.png)

The application header can query service health. All Replay calculations and the seven fixed solo flights run in the browser without a Python service. WebGL is optional for the numerical results. For another catalog profile open [Hammerhead](http://127.0.0.1:5173/replay?id=hammerhead). For the [embedded build](../../frontend/README.md#embedded-flight-lab) use `/lab/#/replay?lesson=loop` or `/lab/#/replay?view=batch`.

## Custom traces and measured signals

Choose **Custom Gz trace**. Enter two CSV columns, seconds and signed axial G. The example below is synthetic.

```csv
time_s,gz
0,1
1,1
3,3
5,3
```

Times must increase strictly on an integer millisecond grid. Start at 0 s and +1 G. The input envelope is ±15 G and 120 s. Gz is interpolated linearly. The 72 catalog profiles separately retain the original distinction between held loads and signed rates.

In measured mode paste a heart-level mean arterial pressure (MAP) signal in mmHg. The optional paired box accepts a second JSON object with its own clock. For example, this **synthetic** input covers the CSV above.

```json
{"heart_map_mmhg":{"time_s":[0,1,2,3,4,5],"values":[94,94,92,86,85,87],"max_gap_s":1}}
```

Use a justified gap limit and full coverage. Without a gap limit the software interpolates between supplied points. Check missingness, alignment and the measurement site before import. A missing endpoint is never filled by extrapolation. An imposed pressure suppresses estimated pump channels. The separate prediction uses the exposure and effort without measured signals. The cerebral, ocular and reserve outputs remain simulations. The software cannot verify the origin of recordings.

The JSON download retains the inputs, overlay runs, parameters, revision and clocks. Dynamic CSV uses a long table with a metadata receipt on each series' first row. SVG captures the selected plot. Exports can include the original recordings. Keep identifiable data and exports outside this repository.

## Editable aircraft and native CGEM

Use the [Flight lab setup](../../frontend/FLIGHT_SIMULATOR.md) to enable adjustable aircraft conditions. Choose **Push-over**, change the setup, generate a lesson and select **Compare this flight in Replay**. The link passes the exact returned times and signed loads, standard subject and effort using browser history state. The JSON includes the solver version, scenario and source trace SHA-256 until the trace is edited. A replay setting can change independently of the original flight. The fixed solo instrument track is only shown for its own matching guided exposure.

The API supplies the aircraft, native samples and event flags. The browser separately computes dynamic MAP, CPP and heart rate for playback, and MAP and CPP for video. The experimental model cannot generate native event cues when the executable is absent. A missing executable and a missing flight API have separate availability states.

## TypeScript interface

The browser modules expose [simulateCgem](../../frontend/src/calculators/cgem.ts), [simulateCgemDynamic](../../frontend/src/calculators/cgemDynamic.ts) and [input types](../../frontend/src/calculators/cgemInput.ts). From a TypeScript module in `frontend/src` the following compares the same protocol.

```ts
import { simulateCgem } from './calculators/cgem'
import { simulateCgemDynamic } from './calculators/cgemDynamic'

const input = {
  trace: { time_s: [0, 30, 32, 62], gz: [1, 1, 3, 3] },
  pilot: { who_profile: 2, seat_tilt_deg: 23, agsm_effectiveness: 0 },
  sampleInterval_ms: 10,
}
const reference = simulateCgem(input)
const regional = simulateCgemDynamic({ ...input, dynamic: { model: 'B' } })
const pooled = simulateCgemDynamic({ ...input, dynamic: { model: 'A' } })
```

Choose exactly one of `maneuver` and `trace`. Supplying `research` to the reference function selects experimental arithmetic. For measured replay supply `research.delay` and `research.heart_map_mmhg` to the dynamic function. Optional oxygen data require hemoglobin, saturation fraction, arterial oxygen pressure and reference oxygen content. Output spacing does not change the 1 ms integration clock. Every measurement and event has explicit units. Inspect `warnings`, `transitions`, `decision_eligible` and the dynamic `summary` before interpreting results. The browser API adds no new inference endpoint. The existing [OpenAPI contract](../api/openapi.json) includes the expanded flight response.

In **Measured Physiological Replay → Heart MAP**, circles mark supplied primary measurements and diamonds mark supplied paired measurements. Each marker uses its original exposure-relative timestamp and pressure, including timestamps between replay ticks. The lines and cursor show emitted replay samples, which use linear interpolation between supplied measurements. Seeking moves the cursor to the nearest emitted sample; it does not retime the source markers. The SVG preserves both sets of markers and their legend. Change from baseline and CPP are derived or modeled channels, respectively, and have no measured MAP markers. CSV/JSON retain their previous schemas and clocks. This visualization does not validate the measurements or the physiological model.


## Rebuild and verify

From the repository root, install the Python development, API and ML extras as in the [project setup](../../README.md) with a working native binary for full comparisons. Use `pyarrow` for the Parquet fixtures. Confirm the input bytes match the v2 manifest before accepting any fixture changes.

```sh
python -B frontend/scripts/cgem/fixtures.py
python -B frontend/scripts/cgem/guided.py
python -B frontend/scripts/cgem/verify_flight.py
python -m pytest tests -q
python -m ruff check cgem_ext tests
python -m mypy cgem_ext tests
```

The guided script writes the default signed loads at 100 Hz and instrument anchors at 10 Hz plus the precise terminal frame. Add `--profiles-only` to omit the native comparison. The trajectory checks cover both masses, refinement to 5 ms, separate control inputs and envelope stops. Small changes in math libraries can alter the last digits of floating-point traces. Reconcile source files, environment, units and tolerances before accepting a new digest.

From `frontend` after `npm ci` run

```sh
npm run type-check
npm run lint
npm test -- --maxWorkers=2
npm run build
npm run build:embedded
npx playwright install chromium
npm run test:e2e -- --workers=1
npm run audit:cgem -- ../audit.json
```

Use a separate analysis environment with Python 3.12, Matplotlib 3.10.3, nbformat, nbclient and ipykernel. From `frontend` run

```sh
python -B scripts/cgem/dynamic_reference.py
python -B scripts/cgem/validation.py ../audit.json ../audit-report
```

Omit the destination to regenerate the tracked [benchmark](benchmark.json), figures and report. The [notebook](validation.ipynb) repeats the calculations in a temporary directory. Each matrix digest hashes newline-delimited compact JSON arrays of the maneuver ID, standard subject, condition, pressure minimum, reserve minimum and transitions in catalog order. Runtime and peak memory depend on host load. The development run used Windows, Node 24.18.0 and Python 3.12.9.

## Cross-checks and interpretation

The TypeScript and Python reference calculations gave +18.193231 and +23.213965 mmHg relative to baseline in the first two five-second windows anchored at 95% of +3 G. The local native executable (SHA-256 `bd387e0876572b660c75c2314b4e2d8977b628f60c1162f72876f7d5e280dffd`) printed 105.449, 111.351, 115.521, 118.316 and 120.190 mmHg at 30.999 through 34.999 s. Its printed schedule cannot recover exact millisecond window means. Synthetic native fixtures cover 1,944 replays. The separate Python reconstruction covers relaxed challenge conditions and does not implement the full UI, effort or event logic.

The full 5,688-run comparison reproduced the initial model implementation's three matrix digests, pressure curves and summary values. The challenge outcomes were known before this port. The [scientific review](scientific-review.md), [screening ledger](screening.csv) and [evidence table](evidence-table.csv) document the original review. No new participant data, parameter fit or independent clinical validation was added here.
