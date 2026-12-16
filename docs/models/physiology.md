# CGEM physiology engines and validation

## Which result should I use?

The native executable is the numerical reference. The Python reference reproduces external-profile calculations on a 1 ms clock and exposes the states between native samples. Experimental models let investigators compare specific hypotheses. Every path produces simulator outputs. Individual tolerance, return to duty and operational decisions require independent evidence.

| Purpose | Interface | Output and limits |
|---|---|---|
| Reproduce the original external mode | `run_cgem_for_profile` or `POST /run-cgem` | Preserves the native executable, pulse-sim response and printed precision. Seven corrected inputs change results. |
| Inspect the 1 ms states | `simulate_profile`, `simulate_trace` or `POST /simulate-python` with `mode="reference"` | Independent Python implementation of the external routine. No executable required. |
| Compare a physiological hypothesis | Supply a `Research` object or select an experimental API mode | Double precision. Uncalibrated. Measure the effect of one change at a time relative to the cumulative research baseline. |
| Read the internal centrifuge experiment | `run_cgem_centrifuge` | Native code only. The wrapper now decodes its separate summary format. |
| Approximate the native endpoints | `/predict` and `/sweep` | XGBoost v2 uses simulated outcomes. It cannot establish clinical event probabilities. |

## Reproduce a simulation

Run from the repository root with the dependencies in `pyproject.toml`. The Python interface can run without the ML and API extras.

```python
from cgem_ext.physiology import Research, simulate_profile, simulate_trace
from cgem_wrapper import PilotConfig

subject = PilotConfig(who_profile=2)
ref = simulate_profile("outside_inside_vert8", subject)
print(ref.version, ref.transitions)
print(ref.first_loss_s("gloc"))  # None during this exposure
print(ref.reserve[:, 0].min())   # full 1 ms minimum
print(ref.native_records()[:, 3].min())  # native observation schedule

trace = simulate_trace([0, 1, 2], [1, 1.2, 1], subject)
experiment = simulate_profile(
    "outside_inside_vert8", subject,
    research=Research(delay="capped"),
)
```

The first array element is the state at 1 ms. The three columns of `flow`, `reserve`, `life` and `counters` correspond to consciousness, peripheral vision and central vision. The model's flow variable includes its oxygen weighting. Reserve is an accounting variable expressed in seconds. It cannot establish safe exposure time. Odd counters denote impairment, positive even values denote recovery. Transitions retain every change. No loss during follow-up yields a missing time.

For the dashboard, open **Prediction → Physiology engine**. It defaults to native Fortran. The other selections are the Python reference and an experimental 5 s cap. The research API also accepts `cumulative` and `recovering`. Use `recovery_tau_s` only with `recovering`. The optional `resistance_tau_s` and `signed_hydrostatics` apply only to research runs. See [OpenAPI](../api/openapi.json). The Python endpoint echoes the settings, engine version and full-resolution minimum reserve. To bound the display payload it returns 50 Hz samples plus both ends and every transition. Use the Python functions for complete arrays.

### Windows centrifuge records

The Windows executable can wrap the final `minLife` label after `min`. The reader accepts both complete headings and requires ten finite, fixed-width values per record. Check the binary hash and retain the hold duration alongside recovery time. The packaged internal controller can have uninitialized delay state. Treat these runs as diagnostic and check repeatability separately. External-profile replay evidence below does not cover that controller.

## Input provenance

The [original distribution](https://github.com/strikerdlm/CAMI-Gz-Effects-Model-CGEM-/blob/d4c5c3df089a745f17510e7a3b7c982cd809f505/ReadMe.txt) identifies seven standard inputs. The [FAA guide](https://www.faa.gov/sites/faa.gov/files/OAM202305.pdf) specifies the rate format in Appendix B. Each long filename matches a short original alias byte-for-byte after removal of the optional DOS end marker. The tests compare all seven pairs. The [v2 manifest](../../data/datasets/cgem_synthetic_v2.meta.json) records filenames, hashes, units, sources, starting G and interpolation rules.

| Input | Interpretation from +1 G |
|---|---|
| Seven original files | Rate in G/s and duration in ms. Integrate the signed rate and retain the duration. No extra transition. |
| 65 synthetic profiles | Target G and duration in ms. Each change consumes an additional 1 ms before the stated hold. This convention can generate very large artificial rates. |
| Timestamped trace | Seconds and signed Gz. Strictly increasing integer-ms timestamps starting at zero. Linear interpolation. Existing adapter limits are 120 s and ±15 G. |

The shared ramp representation drives native input, Python simulation, the dashboard and exposure features. The dashboard and descriptors use requested Gz. The two exposure integrals sum integer units of 10⁻⁸ G × 1 ms before conversion to G seconds, avoiding floating-point reduction differences across NumPy versions. Reference physiology integrates float32 numbers and can accumulate small offsets. The nominal catalog metadata and archived illustrations describe the original designs. Quantitative analyses should use the reconstructed waveform. The synthetic steps and the single Gz axis limit extrapolation to measured flight.

## Reference calculation and observed agreement

[The original Fortran file](../../src/cgem.f), executables, template, all 72 inputs and the v1 dataset remain unchanged. The Python reference follows the source's preset and custom inputs, geometry, heart-level pressure, shared vascular resistance, ocular and cerebral perfusion, oxygen factor and three reserve recurrences. It retains legacy details including absolute hydrostatic G, the BloodO2 angle constant, the external multiplier's lack of effect, the cumulative delay and the local pretest-strain assignment. The native pressure model uses the midpoint of the two pressures. Its quantities are model proxies.

The reference updates acceleration, timing, pressure, flow, then reserves and counters. Native periodic rows represent G and bank values at 999, 1999, … ms with pressure evaluated at the next clock tick. Transition rows use the actual post-step time in ms. The comparison keeps both rows when they coincide. It checks raw timestamps, channel counters, sequence length and all eight continuous fields. Clock and counter mismatches fail. The absolute tolerance for continuous fields was set to 0.001 in each field's units, with zero relative tolerance. The verifier reports the first divergent emitted record.

| Check | Result on the shipped Linux x86-64 executable |
|---|---|
| External grid | 1,944 of 1,944 runs agreed on all printed clocks and counters |
| Printed rows | 26,441, maximum absolute difference ≤0.0005, consistent with three-decimal output |
| Changes in state, including recovery | 174 consciousness, 595 peripheral, 377 central |
| Frozen v2 against native replay | 9,720 of 9,720 target values matched, including paired missing event times |
| Native diagnostic | IEEE_DENORMAL on all 1,944 runs. No failed comparison. Its origin and impact on unprinted states remain unresolved. |

[Machine-readable parity results](../validation/python_parity.json) pin the binary, source, template and dataset hashes. The binary reports CGEM 1.1.0.1. Its ELF comment identifies GCC 14.2.0 on Ubuntu. Exact historical compiler flags are unknown. No recompilation, Windows comparison or independent check of every internal millisecond was performed. These checks cannot establish universal equivalence.

**Vertical eight.** Appendix C, preset 2, gives greyout at 25.908 s and blackout at 28.770 s with no G-LOC during 42 s. Central vision returns at 34.537 s and peripheral vision at 38.232 s. The sampled minimum consciousness reserve is 0.377 s and the Python 1 ms minimum is about 0.115 s. The dense minimum is a Python result. The older held-level interpretation of the 32 rates produced neither visual loss. The separate [FAA research report](https://www.faa.gov/sites/faa.gov/files/OAM202306.pdf) gives 29.4 s for the average-male blackout example. Keep this estimate separate from the Appendix C regression target pending reconciliation.

**Internal mode.** `centrifuge_rows` is a tuple of 10F8.3 records. A singleton also supplies the three event scalars. A sweep has no single onset. The reported rate is the return rate, T-RECON excludes the programmed hold, and the native internal multiplier scales T-GLOC. The tests cover 16 preset/rate combinations, asymmetric rates, the 1,000-record sweep, fixed-width fields, missing rows and overflow. The Python engine does not emulate that experiment controller. Both native wrappers expose `native_stderr` and return a directory that callers should remove after inspection.

## Experimental mechanisms

All experimental runs use double precision and standard π. Start with `Research()` to separate numerical changes from mechanistic choices. No parameter was fitted to human data.

- **Push–pull.** The original code caps a timestamp while subtracting all accrued nonpositive-G time. The capped hypothesis limits that accumulated delay to 5 s. In the recovering hypothesis each nonpositive millisecond adds 1 ms and positive G reduces the outstanding delay by an exponential factor with a supplied time constant. [Banks et al.](https://pubmed.ncbi.nlm.nih.gov/7487803/) support investigating exposure duration. Their results do not identify either recovery law.
- **Resistance and geometry.** Optional first-order resistance follows the native resistance target with an exact exponential update at each step. Signed hydrostatics can replace the absolute G convention. This alternative does not represent negative-G congestion, dynamic intracranial pressure or a complete autoregulatory model. Compare against independent pressure and flow observations before adopting either option. See the [cerebral circulation review](https://pmc.ncbi.nlm.nih.gov/articles/PMC8576366/).
- **Measured inputs.** A synchronized heart-level MAP series replaces the pressure submodel. The arterial oxygen option uses (1.34 × Hb × SaO₂ + 0.003 × PaO₂) divided by a supplied reference content, replacing the native G-dependent oxygen factor. Hb is in g/dL, saturation is a fraction, PaO₂ in mmHg and content in mL O₂/dL. See [oxygen transport](https://www.ncbi.nlm.nih.gov/books/NBK538336/). Such runs are conditional reconstructions. Keep measured predictors separate from validation endpoints. Never substitute regional NIRS saturation for arterial saturation.

```python
from cgem_ext.physiology import Signal, Oxygen, Research, simulate_trace

# Synthetic demonstration of the data interfaces only
t = (0.0, 1.0, 2.0)
pressure = Signal(t, (93, 95, 94), max_gap_s=1.0)
oxygen = Oxygen(hb_g_dl=15, sao2_fraction=Signal(t, (.98, .98, .98)),
                pao2_mmhg=Signal(t, (99, 99, 98)), reference_ml_dl=20)
result = simulate_trace(t, (1, 1.2, 1), research=Research(
    heart_map_mmhg=pressure, oxygen=oxygen))
```

Signals require finite, ordered observations spanning the entire exposure. Synchronize clocks and specify a study-specific maximum gap before analysis. Linear interpolation cannot repair artifacts. The [six synthetic delay probes](../validation/push_pull.json) measure the first modeled MAP above 100.1 mmHg after a positive ramp starts. Following a 10 s negative plateau, the first periodic native crossing was 10.999 s. Dense Python crossings were 10.646 s for reference, 5.145 s for the cap and 3.882 s for recovery with an illustrative 4 s time constant. These differences motivate empirical evaluation. None establishes a physiological threshold.

## Emulator v2

The 72 × 27 replay grid retains all six presets and three custom hydration levels under three equipment settings. External multiplier variants are omitted. The default custom subject at zero dehydration duplicates preset 2 for every equipment setting. Tests compare all 216 matched pairs. `effective_grid` excludes those aliases by their inputs before partitioning. Named and inline predictions map that combination to preset 2. This equivalence applies to the restricted surrogate inputs only.

The 1,728 distinct cases are split into 50 training, 11 calibration and 11 test maneuvers by category with seed 42. No maneuver spans partitions. The two XGBoost models use the same splits. Inline requests provide three waveform summaries and 12 subject and equipment features. Named profiles add signed extrema, time below zero, two exposure integrals, and total and longest continuous time at or above 2, 4, 6 and 8 G. Outcomes never enter feature construction. The v2 OOD score uses standardized descriptors and shrinkage covariance with a calibration-set threshold. Outlying inputs and synthetic step rates warrant caution. The threshold cannot establish physiological safety.

### XGBoost on 264 held-out cases

Smaller errors are better. Timing errors concern event-positive simulations only. Both models were evaluated on the same exposures.

| Endpoint | Events | Brier, inline → full | Conditional mean absolute error, inline → full |
|---|---:|---:|---:|
| Greyout | 52 | 0.07335 → 0.05469 | 1.409 → 1.031 s |
| Blackout | 35 | 0.02226 → 0.02290 | 1.500 → 0.589 s |
| G-LOC | 12 | 0.00747 → 0.00306 | 1.764 → 0.476 s |

Blackout occurrence error increased slightly. Twelve G-LOC cases limit precision. Calibration had 42 greyout, 12 blackout and 6 G-LOC events. The existing minimum of 30 event-positive calibration scores leaves blackout and G-LOC timing intervals unavailable. Observed coverage for the nominal 95% intervals was 100% for conditional greyout, 91.7% for sampled minimum pressure and 96.2% for sampled minimum consciousness reserve. Within-maneuver dependence limits interpretation of nominal row-level coverage. The legacy `expected_time_s` is probability multiplied by conditional time. Use the separate occurrence score and conditional time for interpretation.

### Separate exposure feature comparison

The [benchmark output](../validation/exposure_benchmark.json) includes the exact split, software versions and a second analysis using Extra Trees. Leaving each of 72 maneuvers out once gave 123 G-LOC events among 1,728 rows. The Brier score fell from 0.02797 to 0.01413, AUROC rose from 0.9416 to 0.9777 and average precision rose from 0.7781 to 0.9274. The paired change in Brier score was −0.01385 with a 95% percentile interval from −0.02193 to −0.00742. The bootstrap resampled entire maneuvers 10,000 times with predictions fixed. Of the 72 maneuvers, 45 improved, 15 tied and 12 worsened. The comparison assesses emulation only and excludes uncertainty from refitting. The historical Sobol analyses and publication tables remain labeled v1.

## Independent pilot validation

The [study protocol](../validation/2026-08-21_pilot_centrifuge_fighter_physiology_validation_protocol.md) remains prospective. The 23 archived aggregate summaries cannot supply participant-level event clocks, synchronized trajectories or independent pilot identifiers. No new human records were used.

Use `cgem_ext.physiology.validation.evaluate_pilots(records, development_pilots=..., horizon_s=...)` on a pseudonymized pandas frame for one frozen model. Each row requires `pilot_id`, `run_id`, `endpoint` (gloc, greyout or blackout), `follow_up_s`, `observed_s`, `probability` at the prespecified horizon and `predicted_s`. Missing observed time denotes censoring at follow-up. Supply a missing prediction for a predicted non-event. Retain adjudicated observations, rejected runs and signal quality reasons outside the repository.

The evaluator rejects overlapping development and test pilots. It reports Brier score, mean probability minus incidence, paired timing error, bias and pilot-clustered bootstrap intervals. Early censoring without a recorded event yields unknown status and an explicit count. This complete-case diagnostic can be biased by informative withdrawal. A prespecified censoring model and separate validation of risk probabilities are still necessary. The timing analysis includes pairs with both events by the horizon. Always report the denominator alongside the occurrence metrics.

## Reproduction

```sh
python -m pip install -e '.[dev,ml,api]'
python -m pytest -q
python -m scripts.validate_physiology --workers 4
python -m scripts.compare_push_pull
python -m scripts.benchmark_exposures
python -m cgem_ext.data.generate_dataset --workers 4 --output /tmp/cgem-replay.parquet
```

The native validations require the shipped Linux binary and libgfortran5. The Python-only test subset uses `python -m pytest -m "not needs_cgem_binary"`. See [frontend testing](../../frontend/README.md). Use the [historical revision](https://github.com/strikerdlm/CAMI-Gz-Effects-Model-CGEM-/tree/4192faa0ba120a4267b003a533a01139a88ede73) to reproduce the v1 interpretation in a separate checkout. V2 generation refuses to replace the original dataset.
