# Interval calibration provenance (RF-002)

> Historical v1 results. The current service uses the [v2 grouped evaluation and physiology engines](physiology.md). Use commit `4192faa0` to replay v1.

The numerical prediction interval in `/predict` and `/sweep` now has per-target
`interval_calibration` metadata. The dashboard shows the effective scope and
finite-score count. Inspect this metadata rather than the top-level
`calibration_scope`, which is the unchanged request-classification field used
by older clients. This does not change the native `/run-cgem` response.

- `category`: scores are drawn from the requested maneuver category.
- `global`: a pooled quantile is used. Even if the input is a named maneuver,
  pooled calibration is not a category coverage guarantee. Inline descriptors
  use the pooled fallback.
- `unavailable`: no finite interval is emitted; both bounds are null.
  Counts are null where there is no fitted calibrator; they are not zeros.

`n_calibration` counts the finite scores in the effective score pool (or the
examined pooled count when a fitted rank is unavailable);
`category_n_calibration` counts finite scores in the requested category.
`nominal_coverage` is a target, not measured coverage. Continuous endpoints
use finite prediction–target residuals. Timing endpoints use only observed
event-positive time residuals, not zeros for non-events or an interval for
event probability or P × conditional time. The app retains its minimum of 30
finite timing scores overall before fitting any timing interval.

The 1-based split conformal order statistic is `ceil((n + 1) × (1 − alpha))`.
When this exceeds `n`, the pool cannot provide a finite interval at that level
and the rank is not clipped. A 95% interval requires at least 19 finite scores,
even if the configured category support threshold is lower. The helper is
shared by symmetric and conformalized-quantile regressors. See
[Romano, Patterson & Candès (2019)](https://proceedings.neurips.cc/paper_files/paper/2019/hash/5103c3584b063c431bd1268e9b5e76fb-Abstract.html)
for the underlying method and exchangeability assumptions.

## Reproduce the synthetic evaluation

From the checkout root with the ML/API dependencies installed:

```sh
python -m scripts.run_calibration_audit > calibration_audit.json
```

The script fingerprints the canonical 3,240-row synthetic Parquet and metadata,
refits the five production surrogates per split, and reports the planned test
eligibility, evaluated rows, covered rows, unique maneuvers and average width
overall and by actual scope and category. The seed is read from the sidecar;
the committed dataset's SHA-256 is
`a4814850b36069ade29d3bbb0f048443ada80e613ae73a00912e93cdbf95989f`.
No human or operational data are involved.

One run (seed 42, XGBoost 3.4.1) gave 2,267 / 486 / 487 rows and 72 / 72 / 72
maneuvers for the production split: all 72 maneuver IDs appeared in each
partition. The separate grouped sensitivity had 2,250 / 495 / 495 rows and
50 / 11 / 11 mutually disjoint IDs. It uses one deterministic partition within
category, not a guarantee for a new maneuver, person, or flight.

| Endpoint (units) | Refit on production row split: covered / evaluated (mean width) | Held-out maneuver sensitivity: covered / evaluated (mean width) |
|---|---:|---:|
| Greyout time (s) | 84/84 (4.50) | 80/80 (17.05) |
| Blackout time (s) | 58/58 (6.17) | Unavailable, 0/63 eligible evaluated |
| G-LOC time (s) | 31/36 (3.95) | Unavailable, 0/19 eligible evaluated |
| Min HLAP (mmHg) | 470/487 (0.24) | 454/495 (0.22) |
| Min consciousness bank (s) | 467/487 (3.17) | 463/495 (3.46) |

Across the three timing endpoints and four categories in the production
calibration split, 9/12 combinations used pooled scores and 3/12 used
category scores (all three were military ACM). In the grouped split only
21 event-positive calibration candidates were present for blackout and six
for G-LOC, below the app's threshold; neither is a zero-coverage result.
Greyout covered all 80 eligible test rows from six maneuver IDs, but its
mean interval was about 3.8 times as wide as on the production row split.
The held-out continuous endpoints fell below 95% empirical row coverage.
These row-weighted synthetic metrics are descriptive, not validation for
safety, clinical decisions, human performance or flight operations. A change
between splits also reflects split composition, not only dependence.
