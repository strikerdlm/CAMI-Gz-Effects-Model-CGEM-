# Extra 300L guided educational model

The [six-degree-of-freedom solver](../extra-300l-6dof.md) couples a rigid body to the unchanged FAA CGEM binary. The simulation uses handbook anchors and estimated inertia, aerodynamic derivatives and guidance. It has no flight-test calibration. See [the equations](../../cgem_ext/flight/rigid.py) and [guidance](../../cgem_ext/flight/simulator.py) for the implementation.

## Sources and parameter classification

Verified 2026-09-07:

- [EASA type certificate A.362, Issue 09, 5 August 2026](https://www.easa.europa.eu/en/downloads/7174/en), **Section C: EA 300/L**, pp. 19–22: geometry, engine selection, loads, masses, speed/altitude limits and nominal control travel. This model selects the 224 kW AEIO-540 variant; the certificate also lists other engines. Downloaded PDF SHA256: `8c192c746413f4595f46339859a2243368b40c2b9810cf1b689b351126a66e18`.
- [Manufacturer Information Manual excerpt hosted by NTSB](https://data.ntsb.gov/Docket/Document/docBLOB?ID=16480049&FileExtension=pdf&FileName=Airplane+Information+Manual+Excerpts+Final+1-Rel.pdf), excerpted manual pp. 2-8 and 2-11: aerobatic loading and entry-speed information. The scanned pages were visually checked. Downloaded PDF SHA256: `7305f42a99460f29f452abb6e3bf5d549b12b7e6e79d7cdf4a59a752c5e8fad5`. The cover explicitly identifies this as a general information manual that is not kept current; it cannot replace an aircraft-specific approved POH.
- [Public Extra 300L manual mirror](https://www.manualslib.com/manual/1848391/Extra-300l.html), viewer p. 57: idle, forward-CG stall table supplied and verified during design research. The implementation's anchors are 55 KIAS at 820 kg and 57 KIAS at 870 kg. The attempt to re-fetch that page during implementation was blocked; these anchors retain the design-research provenance, rather than implying a second independent retrieval.

| Parameter | Value | Basis |
|---|---:|---|
| Span / length / height | 8.00 / 6.96 / 2.62 m | EASA Section C |
| Wing area | 10.84 m² | EASA |
| Selected rated engine power | 224 kW at 2700 rpm | EASA AEIO-540 variant |
| Solo / dual mass | 820 / 870 kg | Aerobatic I / II maxima; fixed simulated mass |
| Solo / dual load limit | ±10 / ±8 G | EASA aerobatic loading |
| VA and VNO / VNE | 158 / 220 KIAS | EASA |
| Maximum altitude | 16000 ft | EASA |
| Nominal aileron / elevator / rudder travel | ±30 / ±25 / ±30° | EASA; tolerances omitted |
| Lift-curve slope | 5.2/rad | Estimated symmetric attached-flow model |
| Zero-lift drag CD0 / induced coefficient k | 0.028 / 0.065 | Estimated; no measured polar |
| Propeller efficiency | 0.80 | Estimated |
| Engine density-lapse exponent | 0.85 | Estimated |
| Actuator lag and slew | 35 ms, 160/120/160° per second | Estimated aileron, elevator and rudder response |

The NTSB-hosted table gives loop entry 100–190 KIAS and aileron-roll entry 80–158 KIAS. Other bounds and the seven [entry defaults](../../cgem_ext/flight/simulator.py) are educational choices. The model checks the simulated envelope independently of the entry check.

## Mechanics and conventions

The state includes north/east/down (NED) position and velocity, a unit quaternion mapping the forward/right/down body axes to NED, angular rates, control surfaces and throttle. The fixed RK4 step is 10 ms. Tests can use a 5 ms step. The simulation uses SI units, still air and an ISA troposphere. IAS is approximated by equivalent airspeed. No calibration, position or compressibility correction is applied.

The wind axes carry lift, drag and lateral force. Body-axis thrust contributes power $T V \cos(\alpha)\cos(\beta)$ along velocity. Drag removes $DV$. The energy check includes kinetic and gravitational potential energy of the center of mass. Signed Gz is the negative body-down specific force divided by standard gravity. Normal acceleration can change sign independently of attitude.

## Maneuvers and stopping

Guidance commands bounded control surfaces and throttle to achieve loads and angular rates. Actual trajectory, surfaces, forces and rates are recorded at each step. The roll unloads during rotation. The push-over requests negative G before a positive recovery. The [comparison table](../extra-300l-6dof.md#integration-and-maneuver-checks) reports the final heading and sensitivity to the step size.

The simulator checks the attached-flow envelope, structural G, 220 KIAS, terrain at zero MSL, 16,000 ft and finite states. A violation returns the last inspected frame, a stopped status and a timed event. Failure to settle or complete by 120 s produces an incomplete flight. Invalid initial conditions return HTTP 422. The model does not simulate post-stall motion.

## Native CGEM coupling

`adapter.trace_to_ramps` converts the flight Gz timeline into continuous piecewise-linear EGP ramps. Durations are exact positive integer milliseconds, sum to the flight duration, and have no inserted one-millisecond steps. The first sample must be exactly t=0/Gnorm=1; the wrapper template's starting G is checked. The existing wrapper's subject/file preparation and executable resolution helpers are reused. This generated-trace path applies its own 15 s timeout, two concurrent subprocess slots, a bounded trace length and output-size checks. Temporary run directories are cleaned on success and failure. No legacy wrapper or Fortran code changes are required.

The parser follows unchanged `src/cgem.f`, `custom()`, lines 1498–1540:

- A normal periodic row has the next ordered integer-second timestamp and unchanged flags. It is written before that millisecond's integration, so its physiological time is `raw_seconds - 0.001`.
- A transition row changes one or more flags and has integer-millisecond time after integration. Its physiological time is `raw_ms / 1000`. Detection starts from `(0,0,0)`, so first-row and sub-second losses are captured.
- Duplicate times preserve the transition, with a later transition superseding an earlier one. Missing cadence, out-of-order data, non-finite fields, malformed flags or empty output make physiology unavailable; no zero-filled columns or synthetic t=0 row are fabricated.
- Output columns 5/6/7 (one-based) map to F_con / F_vis=FOG / F_bo=FON. Flags 0/1/2 mean normal/loss/recovery, including the unfortunately named legacy `Conscious` field (1 means loss of consciousness).

The CGEM payload retains the existing CGEMRunResponse contract and native sample cadence. Aircraft states remain inspectable if the binary or parser fails, using `physiology.status: unavailable` and a reason. CGEM is axial-only; no surrogate confidence interval applies to a newly generated flight. The approximately 10 G/s CGEM onset validation ceiling is separate from the aircraft's estimated envelope.

Provenance includes URLs, source-document hashes in assumptions, a parameter hash incorporating the physics/guidance implementation files and full request, the exact [integer ms, Gz] trace hash, and the binary hash. The parameter hash includes pilot settings as requested even where standard WHO physiology ignores custom-subject modifiers; assumptions explain that limitation.

## Reproduction and evidence

The generator writes the solo trajectories to [validation.json](validation.json) and the dual-loading summary to [dual-validation.json](dual-validation.json). Each record includes the flight model version and the exact load history hash. Only the solo records include the native comparison.

Run from the repository root:

```sh
python -m pytest tests/test_flight_physics.py tests/test_flight_scenarios.py tests/test_flight_adapter.py tests/test_flight_api.py
python frontend/scripts/cgem/verify_flight.py
python -c "import runpy; runpy.run_path('docs/extra300l/validate_model.py', run_name='__main__')"
python -m scripts.export_openapi
```

`validation.json` contains default trajectory extents, final attitudes/positions, G and IAS ranges, native CGEM success/cadence, binary/parameter/trace hashes, and trapezoidal full-flight mechanical-energy residuals. All seven defaults complete with the native binary on the recorded platform. These are synthetic trajectories. Loop closure error, Cuban-eight drift and heading overshoot are deliberately reported. The test suite also checks convergence, invalid configurations, the ground stop, millisecond ramp reconstruction, early and >100 s CGEM clocks, recovery flags, no-data failures, and temporary-directory cleanup on subprocess timeout.
