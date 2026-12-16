# Extra 300L flight dynamics

The CGEM flight lab integrates a rigid aircraft with three translational and three rotational degrees of freedom. In **Flight lab**, open the **6-DOF** strip and scrub through a roll. Compare body rates with angular attitude, control positions, moments and specific force. Then compare the aileron roll with **Push-over**. Inverted flight and negative normal load are different states.

[Installation and cockpit controls](cgem-dynamic/reproducibility.md) · [Equations](../cgem_ext/flight/rigid.py) · [Guidance and simulation](../cgem_ext/flight/simulator.py) · [Reproducible checks](../frontend/scripts/cgem/verify_flight.py)

## Evidence and assumptions

| Parameter | Value used | Evidence |
|---|---|---|
| Span, area and rated shaft power | 8.00 m, 10.84 m² and 224 kW | [EASA.A.362, issue 09, section C](https://www.easa.europa.eu/en/downloads/7174/en). The type certificate takes precedence over the older information manual's 10.7 m². |
| Cases | ACRO I, 820 kg, ±10 G and ACRO II, 870 kg, ±8 G | Two of the configurations in EASA section C. Fixed mass and CG throughout a run. |
| Mean aerodynamic chord and travel | 1.404 m. Aileron ±30°, elevator ±25°, rudder ±30° | [Extra 300L Information Manual, §§1.3.3–1.3.7](https://britishaerobaticacademy.com/wp-content/uploads/2024/10/POH_EXTRA300L.pdf#page=14). Uses nominal travel. |
| Flight envelope | 158 KIAS aerobatic maneuver speed, 220 KIAS VNE. Roll and loop entry checks use manual ranges. | [Information Manual, §§2 and 4](https://britishaerobaticacademy.com/wp-content/uploads/2024/10/POH_EXTRA300L.pdf#page=25). Compound figures, turns and the negative-load illustration use a software entry envelope. |
| Idle stall anchors | 55 and 57 KIAS at 1 G with forward CG | [Information Manual, §5.4](https://britishaerobaticacademy.com/wp-content/uploads/2024/10/POH_EXTRA300L.pdf#page=59). The two values set maximum lift for the two loadings. |
| Inertia, kg m² | Diagonal 780, 1110 and 1680, symmetric xz entry −46 at 820 kg. All scale with mass. | Engineering estimates. No measured tensor was available. |
| Aerodynamics and controls | Linear lift slope 5.2/rad, quadratic drag, lateral force and coupled stability, damping and control derivatives. Actuator lag 35 ms with 160/120/160°/s slew limits. | Illustrative coefficients in the source. No aircraft-specific derivative identification. |
| Propulsion | 80% efficiency, density power lapse, shaft reaction torque from power and RPM | Estimates. RPM depends on throttle. No separate governor dynamics or propeller precession. |

The manual is a historical information source. The modeled aircraft does not establish the equipment, mass properties or operating approval of a specific airframe.

## Equations and clocks

The solver follows the [Newton–Euler flight equations](https://ntrs.nasa.gov/api/citations/19860019445/downloads/19860019445.pdf#page=14) in flat, still air. NED means north, east and down. The body axes are forward, right and down. The unit quaternion maps body to NED with components ordered x, y, z, w.

- Position derivative is NED velocity. Velocity derivative is gravity plus the rotated external force divided by mass. The solver obtains angle of attack and sideslip from body velocity. The wind frame carries lift, drag and side force. Thrust acts along body forward.
- Angular acceleration is `I⁻¹ (M − ω × Iω)`. The quaternion derivative is half its Hamilton product with the pure body-rate quaternion. The integration normalizes attitude after every RK4 step. Euler angles are display outputs.
- A feedback controller requests rates and loads, then commands bounded aerodynamic surfaces. The actuator and throttle states evolve within the integration. Deflections generate moments, including adverse yaw. Neither Gz nor the attitude is assigned from a prescribed trajectory.
- The aircraft starts at the requested IAS with zero moments and +1 body Gz, with axial trim limited by available power. Signed Gz equals minus the body-down component of specific force divided by 9.80665 m/s². Only that signed trace drives the existing CGEM physiology adapter.
- The flight step is 10 ms, with a 5 ms verification mode. A pilot reference is updated once per step. The roll lesson requests at most 160°/s. Push-over requests up to −3 G for 2.8 s and then uses the positive recovery setting. These are synthetic lesson designs.
- Recorded fields include body rates in rad/s, moments in N·m, body specific force in m/s², sideslip in degrees and wind-axis side force in N. The provenance version is `extra300l-6dof-1.0`. Both flight sources and the pinned physics constants contribute to the parameter digest.

## Published comparisons

The 1 G anchors are inputs. For the remaining four points the comparison uses the steady, coordinated level-turn lift requirement of 1/cos(bank) and the model's maximum lift. These checks assess the **stall boundary**, independently of trajectory completion.

| Loading | Bank | Manual KIAS | Computed KIAS | Difference |
|---|---:|---:|---:|---:|
| Solo | 30° | 59 | 59.10 | +0.10 |
| Solo | 45° | 65 | 65.41 | +0.41 |
| Dual | 30° | 61 | 61.25 | +0.25 |
| Dual | 45° | 68 | 67.78 | −0.22 |

A separate, unguided one-second full-aileron numerical test starting at 158 KIAS and sea-level density reached 338.92°/s. [AOPA's Extra 300L article](https://www.aopa.org/news-and-media/all-news/2021/january/flight-training-magazine/ramp-appeal-extra-300l) quotes approximately 400°/s without matching conditions or timing. The modeled peak is lower. It would be misleading to treat that difference as a measured error or tune the derivatives until they match.

## Integration and maneuver checks

Run `python frontend/scripts/cgem/verify_flight.py` from the repository root. The script tests independent aileron, elevator and rudder inputs, force and moment balance, energy, quaternion increments, surface motion, flight envelope and recovery. Both 820 and 870 kg runs completed for every default lesson. The table shows the 820 kg cases and their final position change when halving the time step.

| Figure | Duration (s) | Exit heading | Gz range | Position difference (m) |
|---|---:|---:|---:|---:|
| Steep turn | 17.96 | 179.63° | 0.99 to 3.99 | 0.80 |
| Inside loop | 26.47 | 0.32° | 0.81 to 3.91 | 1.25 |
| Aileron roll | 12.55 | 1.55° | 0.14 to 1.99 | 0.86 |
| Immelmann | 19.79 | 177.91° | 0.15 to 3.91 | 0.52 |
| Split S | 16.92 | 181.17° | 0.12 to 4.09 | 0.72 |
| Cuban eight | 41.33 | 357.05° | 0.15 to 3.97 | 1.29 |
| Push-over | 15.27 | 359.89° | −3.06 to 4.04 | 2.51 |

At 10 ms, the largest trajectory-derived residuals across 14 runs were 0.000404 Gz, 0.0303 m/s², 0.00298 J/kg, 0.00106 rad/s and 303 N·m. The moment residual compares a finite difference of angular momentum against instantaneous torque, so it includes discretization across rapid control changes. The largest solo completion time difference was 25 ms. A low-entry Split S stopped at terrain. A 100 KIAS turn with a 4 G request reached 2.73 G.

No matching calibrated controls, angular rates, wind and inertial time histories were available to validate these seven maneuver trajectories. The checks measure implementation consistency and selected handbook agreement. The simulation assumes attached flow and terminates at modeled limits. It cannot establish spin behavior, stall recovery, real-aircraft handling, medical tolerance or operational safety.
