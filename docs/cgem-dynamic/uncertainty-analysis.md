# Uncertainty and discrepancy

| Source | What can be quantified here |
|---|---|
| Group sampling | Stevenson reported −11 ± 4 and −13 ± 3 mmHg as mean ± SE for 11 men. If these are ordinary subject-level SEs, approximate marginal 95% t intervals $m\pm2.228\,SE$ are [−19.91, −2.09] and [−19.68, −6.32] mmHg. B falls inside only the first. These intervals describe group means. |
| Between and within people | Konishi Table I gives absolute MAP SDs of 8.0, 8.9, 8.3, 8.3 and 9.6 mmHg. $\mathrm{Var}(Y-B)=\mathrm{Var}(Y)+\mathrm{Var}(B)-2\mathrm{Cov}(Y,B)$. Paired covariance is unavailable. Leave the change SD and repeated-window covariance missing. |
| Measurement | Finger reconstruction, radial tonometry, reference height, filtering, actual load and onset differ. The 0.15 s anchor shift is an alignment scenario. No calibration uncertainty is published here for reconstruction of the individual trace. |
| Parameter | At reflex gain 0.75–1.25 the second mean ranges from −2.49 to +8.58 mmHg in the tested configurations. There is no population interpretation of this envelope. |
| Structure | A and B differ by about 0.98 mmHg in the first mean. Both share the same closed-loop simplifications and miss the second sign. B's second discrepancy is +17.16 mmHg. |
| Numerical | Window changes on step refinement are below 0.002 mmHg, far smaller than observed discrepancies. This comparison covers the relaxed benchmark. Abrupt effort edges, threshold timing and extrapolated states require separate checks. |

There are no calibrated clinical limits or model credible bands. Subject-level repeated observations, instrumentation uncertainty, withdrawal reasons and exposure alignment must be available before uncertainty can be partitioned. Plotting the group SE as a prediction band, sampling an invented population or bootstrapping the two time windows would be misleading.
