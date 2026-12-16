# Sensitivity analysis

One change at a time around the standard 2 relaxed +3 G challenge. Windows begin at the 95% threshold. Values are simulated changes in mmHg. [Audit script](../../frontend/scripts/cgem/audit.ts) · [Full results](benchmark.json)

| Scenario | 0–5 s | 5–10 s | Nadir in 20 s |
|---|---:|---:|---:|
| FAA | 18.193 | 23.214 | 10.667 |
| A | -4.815 | 4.057 | -6.742 |
| B | -5.799 | 4.155 | -7.960 |
| half_step | -5.800 | 4.154 | -7.961 |
| quarter_step | -5.800 | 4.154 | -7.961 |
| open_loop | -17.593 | -28.818 | -30.279 |
| low_gain | -8.786 | -2.492 | -11.119 |
| high_gain | -2.932 | 8.584 | -5.334 |
| loss250 | -7.867 | -0.136 | -10.382 |
| water | -5.973 | 3.794 | -8.134 |
| effort | 11.932 | -2.559 | -49.123 |
| muscle | 11.747 | 15.490 | 5.818 |
| respiratory | 11.927 | -2.574 | -50.377 |

Open loop removes both feedback drives. Low and high gain use 0.75 and 1.25. Loss250 starts 250 mL below nominal central volume so the pre-ramp average includes equilibration. Water substitutes 1000 kg/m³ for a density sensitivity test. Effort, muscle and respiratory each use 0.5 effectiveness. Half and quarter steps refer to 0.5 and 0.25 ms circulation steps.

Feedback dominates the explored first-order perturbations. Both reduced gain and reduced starting volume flip the second sign while changing the first amplitude. This is evidence of ambiguity, not a justification for changing defaults after comparison. A common venous pole attenuates the initial fall. Pressure release makes phase alignment important. Using the ramp end in place of the 95% crossing changes B's second mean from +4.16 to +4.51 mmHg, leaving the sign unresolved.

The grid explores assumptions and mechanisms. Global variance fractions would require an input measure and dependencies that are unavailable. For a future bounded design, start with Morris screening across documented ranges. Check interaction and convergence before Sobol analysis, and separate dependent physiological parameters from independent scenario choices. Do not turn computational bounds into uniform priors.
