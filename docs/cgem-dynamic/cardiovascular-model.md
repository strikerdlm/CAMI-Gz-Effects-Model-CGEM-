# Model comparison and selection

| Candidate | Representation | What it can test | Main cost or ambiguity |
|---|---|---|---|
| FAA | Triggered exponential and reserve banks | Historical results and arithmetic | No filling state |
| A | Reduced state space with a common redistribution timescale | Whether aggregate pooling produces a transient dip | Shares a common pole across two tracked shifts. Without active clipping their sum closes as one state. |
| B | Separate nonlinear leg and abdominal storage, central and arterial balance, delayed feedback | Regional time constants and compression | More assumptions about geometry, gain and transient return |
| C | Mechanistic core plus a constrained residual | Potential remaining structure in out-of-study residuals | With two known windows and one different long-duration protocol it would learn protocol identity. No training or predictions. |

**Choice.** Keep FAA as the application default. Expose B as the initial experimental choice because its two transit times can be independently interrogated, the first transient error is smaller and its per-run execution cost is similar to A. A is effectively tied on the separate mild-G comparison. The first challenge was known. Neither candidate passed the early pressure criterion, so this choice establishes no predictive superiority.

### Source and simplification map

* [RCVSim parameters](https://physionet.org/content/rcvsim/1.0.0/bin/parameters.def), especially lines 120–158 and 217–230, supply systemic offsets, total volume, compliance and the LV pressure and volume scales. V1 applies venous compliance to the central reservoir. The source's 270 mL maximum chamber volume is a generous numerical upper bound, without validation as maximal stroke volume.
* [CVSim 21-compartment source](https://physionet.org/files/cvsim/1.0.0/cvsim/devel/C/21-comp-backend/main/initial.c), reflex and timing arrays, supplies saturation widths and delay/peak/end landmarks. Its venous peak default exceeds its listed maximum. Keep the nominal value and withhold that range. No probability distribution follows from a software range.
* [Díaz-Artiles et al.](https://doi.org/10.1152/japplphysiol.00314.2019), parameter tables and nonlinear vein equations, supply normalized pump and reflex scales and regional parameters. The original model resolves upper body, renal, splanchnic and leg beds, pulmonary flow and four heart chambers. V1 combines left and right filling with the pulmonary reservoir and upper body, represents arterial flow as a common compartment and derives cerebral/ocular outputs without charging the pump twice. It omits valve dynamics, pulse waves and pulmonary transit. It cannot predict SBP, DBP or pulse pressure.
* A [multiscale approach](https://doi.org/10.1113/JP287142) is valuable when coronary waveforms and ventricular energetics have measured comparators. That cost and complexity are difficult to justify for two heart-MAP differences and browser interaction. The [signed distributed model](https://doi.org/10.5281/zenodo.11357989) suggests future regional comparisons.

### Individual settings

The six FAA archetypes preserve original geometry, event thresholds, reservoir capacities and nominal pressure. `who_profile: null` enables custom geometry and BP midpoint. `dynamic.resting_map_mmHg` and `resting_hr_bpm` override starting pressure and rate for the research branch only. Omit these overrides to compare identical nominal baselines. A recorded pressure has its own baseline. `volume_loss_ml` removes central volume before integration without resetting feedback, so the pre-ramp segment can already be changing. It is an acute perturbation, not an equilibrated hydration phenotype.

Age, fitness, adaptation, mass, BSA, prior exposure and demographic coefficients lack transferable estimates here. No predictor is assigned on that basis. Sex coding selects inherited geometry. Existing custom dehydration changes the legacy flow reference. It does not convert automatically to lost mL. Hemoglobin and saturation contribute only through explicit oxygen telemetry.
