# Validation results · CGEM-Dynamic v1

Generated with [validation.py](../../frontend/scripts/cgem/validation.py). [Protocol](validation-protocol.md) · [Machine-readable results](benchmark.json) · [Reproduction](reproducibility.md) · [Limitations](limitations.md)

## Known challenge

Stevenson Ch 9 Fig 9-4A, 11 men, uninflated trousers, +3 Gz at 1 G/s, seat 23°. Group ΔMAP was −11 ± 4 and −13 ± 3 mmHg (SE). Threshold time 31.850 s. The model uses standard 2 and the pre-ramp mean over 1–29,999 ms. Reported mean recovery toward baseline by about 15 s is qualitative.

![Early and sustained heart pressure comparisons](pressure-comparison.svg)

A shows simulations every 50 ms and measured five-second means with horizontal window spans. Shading indicates the ramp. B offsets markers horizontally for visibility. Change SD was unavailable. A and B models nearly coincide at +1.5 Gz, so only B is drawn there.

| Model | 0–5 | 5–10 | 10–15 | 15–20 | MAE | RMSE | Bias | Signs | Within 1 SE | Joint criterion |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| FAA | +18.19 | +23.21 | +23.89 | +23.99 | 32.70 | 32.89 | +32.70 | 0/2 | 0/2 | baseline |
| A | -4.81 | +4.06 | +9.12 | +8.30 | 11.62 | 12.83 | +11.62 | 1/2 | 0/2 | **fail** |
| B | -5.80 | +4.16 | +9.42 | +8.26 | 11.18 | 12.68 | +11.18 | 1/2 | 0/2 | **fail** |

Only the first two windows enter scoring. Errors are prediction minus observation in mmHg. Relative error divides by absolute observed change. Each pair describes one study.

| Model | Error 1 | Error 2 | Relative 1 (%) | Relative 2 (%) | End-ramp anchor 1 | End-ramp anchor 2 |
|---|---:|---:|---:|---:|---:|---:|
| FAA | +29.19 | +36.21 | +265.39 | +278.57 | +18.53 | +23.26 |
| A | +6.19 | +17.06 | +56.23 | +131.21 | -4.82 | +4.38 |
| B | +5.20 | +17.16 | +47.28 | +131.96 | -5.80 | +4.51 |

### Simulated landmarks

Over [0,20) s from 95% peak. Minima and changes are relative to the simulated pre-ramp mean. A dash indicates no below-baseline return. The recovery check asks whether the absolute deviation at 15 s is smaller than that at 10 s.

| Scenario | Min (mmHg) | Time (s) | Deficit (mmHg·s) | Return (s) | At 10 s | At 15 s | Smaller |
|---|---:|---:|---:|---:|---:|---:|---|
| FAA | +10.67 | 0.000 | 0.00 | — | +23.75 | +23.97 | False |
| A | -6.74 | 2.568 | 24.99 | 5.795 | +8.49 | +8.85 | False |
| B | -7.96 | 2.576 | 30.34 | 5.905 | +8.97 | +8.92 | True |
| effort | -49.12 | 17.710 | 170.44 | 18.551 | +8.88 | +8.75 | True |
| muscle | +5.82 | 0.000 | 0.00 | — | +13.82 | +13.31 | True |
| respiratory | -50.38 | 17.760 | 172.01 | 18.551 | +8.86 | +8.82 | True |

The weak recovery check can pass during an overshoot. It does not establish correct timing. The last three rows impose half effort and have no matching human arm. Release troughs warrant caution. Only the relaxed arms are eligible for the pressure comparison.

![Synthetic, timed half effort versus relaxed](effort-comparison.svg)

## Separate study

Konishi 2018 Table I, n=13, +1.5 G, four successive 5 min epochs relative to 75.4 mmHg. Changes were −0.30, −1.30, +0.70 and +2.50 mmHg. These are repeated summaries. Offline standard 2 assumes a uniform axial field and 60 s ramp, with no radial correction. The long exposure exceeds the browser trace limit. FAA uses continuous Eq. 3 and the external slope after 12 s above 1.4 G at plateau onset. It is an analytic extension. A and B use 5 ms Python steps.

| Model | 0–5 | 5–10 | 10–15 | 15–20 min | MAE | RMSE | Bias | Signs |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| FAA_equation | +26.25 | +26.25 | +26.25 | +26.25 | 25.850 | 25.888 | +25.850 | 2/4 |
| A | +2.11 | +2.11 | +2.11 | +2.11 | 1.906 | 2.214 | +1.713 | 2/4 |
| B | +2.11 | +2.11 | +2.11 | +2.11 | 1.906 | 2.214 | +1.713 | 2/4 |

The dynamic models produce nearly constant changes after the initial transition and miss both early signs. Absolute pressure, individual trajectories, adaptation and MCA velocity were outside this transfer check. The lower descriptive error is insufficient to claim external predictive superiority.

## Numerical checks and throughput

Maximum A/B TypeScript vs independent Python Euler discrepancy over the two early means 1.08e-12 mmHg. B vs 0.5 and 0.25 ms refinements 0.00137 mmHg. Python Euler vs Heun volume update across four windows 0.00018 mmHg, same delayed drive. All numerical window and volume checks passed. Separate regression tests cover equilibrium.

Counts are runs with any 1 ms pressure below their own starting proxy by more than 1e−8 mmHg, out of 474 per condition. Blank cells indicate unrun arms. Each row uses 72 catalog and seven solo guided traces across six standard subjects. Partial and full mean 0.5 and 1.0. Suit is 5 psi at 60% coverage, breathing 30 mmHg and combined includes both plus 0.5 effort.

| Engine | Runs | Steps | Relaxed | Partial | Full | Suit | Breathing | Combined | Max imbalance (mL) | Wall (s) | ms/run | Peak KiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| FAA | 1422 | 20196648 | 0 | 0 | 0 |  |  |  | — | 28.91 | 20.33 | 853856 |
| A | 1422 | 20196648 | 371 | 450 | 450 |  |  |  | 3.82e-11 | 40.44 | 28.44 | 862924 |
| B | 2844 | 40393296 | 344 | 448 | 448 | 150 | 397 | 444 | 4e-11 | 129.78 | 45.63 | 862924 |

5,688 of 5,688 matrix runs completed, 0 numerical failures. Process high-water RSS includes preceding dense 1 kHz analyses and shared allocations. Timings use sparse output in one Node process. These counts combine onset, release, unloading and other phases. No incidence inference is possible.

The [source audit](scientific-review.md) and [replication notes](reproducibility.md) distinguish native Fortran, Python and browser TypeScript. No predictive interval, event-level validation, individual agreement, nadir timing error or calibration slope is estimable from these summaries.
