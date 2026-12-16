# CGEM-Dynamic validation protocol · v1

This replication uses the original 2026-12-16 comparison protocol. The two Stevenson outcomes were known before development. The model results were also known before this port. This is a reproducibility exercise with no new fitting or blinded validation.

## Units of analysis

* One paired-condition experiment, Stevenson (2016) chapter 9. Use the unpressurised arm for scoring. Subject 2, tilt 23°, 30 s at +1 G, linear ascent to +3 at 1 G/s, 30 s plateau. First threshold crossing at 2.85 G (31.850 s). Difference of the means in [0,5) and [5,10) s from the 30 s pre-ramp mean, on the 1 ms clock. Repeat anchored at the end of the ramp for the historical comparison. Recovery is descriptive in [10,15). Do not turn the pressurised arm into an AGSM contrast.
* Reserve Konishi et al. (2018), Table I, as a separate out-of-protocol transport check. Mean heart MAP vs pre-exposure, four consecutive five-minute epochs after a 60 s ramp to +1.5 G. Use the offline continuous solver, upright, subject 2. Do not splice short browser traces. No participant records, covariance or observed acceleration log are available. Compare heart pressure only. MCA velocity, pressure and bulk flow have different estimands.
* Reserve MacDougall et al. (1993) Fig. 4 for a qualitative component contrast. Flag mismatched effort, suit and breath assumptions. Never infer human event accuracy from pressure. Preserve all repeated windows as a single cluster per study. No confidence limits calculated by treating windows or simulated subjects as independent.

## Criteria

1. Numerical prerequisites are finite solutions throughout the matrix, volume balance within 1e-6 mL, stationary nominal +1 G to 1e-6 mmHg, and a 1 vs 0.5 ms difference below 0.1 mmHg in both challenge means. Require cross-language discrepancies below 0.01 mmHg for those means. Maintain all legacy tests.
2. Report signed error (prediction minus observation), MAE, RMSE, direction and relative error by window. A useful early response must have both signs correct and lower MAE than the reference. Separately mark agreement with both reported ±1 SE bands, and whether absolute residual pressure at 15 s is smaller than at 10 s. These are engineering checks, not equivalence tests.
3. Report nadir, time and baseline-deficit integral on the same interval. Peak, event and recovery timing errors require observed time series. Calibration, concordance, repeated-measures Bland–Altman, cluster resampling and interval coverage require independent records and a predictive distribution. Leave these unavailable when unsupported.
4. Re-run the 72 catalog and seven default solo guided profiles × six standards × three AGSM settings. Count any full-step HLAP below the subject's own resting proxy. Extend with suit, breathing and combined settings. Retain exact failure counts, follow-up and elapsed time. No bootstrapping synthetic runs as participants.
