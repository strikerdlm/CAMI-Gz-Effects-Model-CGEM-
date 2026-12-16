# CGEM-Dynamic v1

**Research status • Uncalibrated. The early heart-pressure criterion failed.** The application opens in FAA CGEM Reference. The new model is an opt-in scenario simulator for aerospace physiology education and method development. All experimental outputs have `decision_eligible=false`. No flight authorization, diagnosis, certified tolerance, countermeasure effectiveness or personal safety decision can be derived from them.

## Findings

The FAA external model's triggered pressure rise explains the absence of a below-rest heart pressure in 474 relaxed tests. Adding dependent venous storage, filling and delayed feedback allows a fall. In [Stevenson's +3 G experiment](scientific-review.md), measured mean changes in the first two five-second windows were −11 and −13 mmHg. B predicted −5.80 and +4.16, with a baseline crossing at 5.905 s. Increasing strain changes both pressure and filling. Release can exaggerate troughs. The separate mild-load study shows smaller descriptive pressure error than an analytic extension of the FAA equation, with both early signs still wrong.

## Components and strength

| Component | Classification | Evidence boundary |
|---|---|---|
| Hydrostatics and flow conservation | Established physiology and physical identities | Geometry, projection and reference height matter |
| Reduced return, effort and delayed compensation | Experimentally supported mechanisms | Magnitudes depend on condition |
| Compliance, reflex scales, reference thresholds | Literature-derived | Different source populations and endpoints |
| Reduced pump, combined compression, timing and fatigue | Exploratory | No calibrated effort transfer function |
| Heart trajectory, cerebral and retinal proxies and event times | Unvalidated for individuals | No external event labels |
| Calibrated parameters | None | No fit to human records |

## Delivery checklist

- [x] [FAA reference audit, literature screen](scientific-review.md), [extraction](evidence-table.csv), [title ledger](screening.csv) and [citations](references.bib)
- [x] [Model comparison](cardiovascular-model.md), [equations](mathematical-formulation.md) and [registry](parameter-registry.json)
- [x] [Effort and gear](agsm-model.md), [cerebral and ocular pathways](cerebral-hemodynamics.md), TypeScript implementation and measured replay
- [x] [Calibration feasibility and statistical design](calibration-protocol.md), [protocol](validation-protocol.md) and [independent study comparison](validation-results.md)
- [x] [Sensitivity](sensitivity-analysis.md), [uncertainty](uncertainty-analysis.md) and [limitations](limitations.md)
- [x] Browser integration, plots, batch comparison, cockpit, Flight Lab overlay, regression checks and [developer reproduction guide](reproducibility.md)
- [x] [Executable notebook](validation.ipynb), [benchmark results](benchmark.json), [replay guide](reproducibility.md)
- [ ] Fit to paired individual recordings, validate independent trajectories and test clinical event timing. Required records are unavailable.

Use the JSON simulation receipt as the archival record. Retain the original signal clocks, source units, posture, instrument model and quality masks under appropriate access controls. The simulation never authenticates whether an imported signal was truly measured.
