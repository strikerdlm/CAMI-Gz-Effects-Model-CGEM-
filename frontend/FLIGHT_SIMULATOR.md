# Extra 300L learning lab

Open `/simulator` for seven guided Extra 300L maneuvers with a shared aircraft, instrument and physiological timeline. Existing `/simulator?id=…` links open the catalog G-trace lessons. Unsupported maneuvers do not generate aircraft motion from G alone.

## Run

Use Node 22 or newer and the project's Python API environment. From the repository root, start the API:

```sh
python -m uvicorn cgem_ext.api.main:app --host 127.0.0.1 --port 8000
```

The existing API startup also initializes its surrogate models. The guided simulation calls the additive `/simulate-flight` endpoint and runs the original CGEM directly. It does not use surrogate confidence intervals.

The [flight model](../docs/extra-300l-6dof.md) integrates position, velocity, attitude and angular rates. Expand **6-DOF** for the body axes, surface deflections, sideslip, moments and specific forces. Compare **Push-over** with **Aileron roll** to see the difference between negative load and inverted attitude. Responses from older servers without these fields are marked as legacy flights.

From `frontend/`:

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```

Open `http://127.0.0.1:5173/simulator`. The API address follows the existing Settings preference or `VITE_API_URL`, with `http://127.0.0.1:8000` as the default. A missing CGEM binary produces an explicit unavailable-physiology state while leaving the flight inspectable.

## Lesson controls

- Choose a maneuver to generate its trajectory and G history. Playback starts paused. Play, restart, seek, phase buttons and 0.25/0.5/1/2× speeds use the same simulation time.
- Setup changes mass/loading, entry IAS, pressure altitude, pull target, subject or AGSM. Editing invalidates the old result. Generate lesson recomputes flight and physiology; superseded requests cannot overwrite the current selection.
- Solo defaults to 820 kg and ±10 G; dual uses 870 kg and ±8 G. These structural limits are distinct from the model's physiological event criteria. The selected subject defaults from Settings, with no suit, pressure breathing or AGSM. AGSM is an explicit modeled comparison.
- Chase, orbit, cockpit and split views show one trajectory. The physical model has no occupant. Force vectors and the flown path can be toggled. Aircraft motion and propeller phase derive from the sampled frame. The supplied GLB has integrated, static control surfaces; control commands remain available in the lesson telemetry. RPM responses are estimated visual proxies.
- The barometric setting changes indicated altitude on the instruments; it does not alter aircraft height or the CGEM prediction. ISA density affects dynamics. Altitude hypoxia is not part of this axial CGEM calculation.

## Replaying visual symptoms

**Vision demo** loads the default steep turn (140 KIAS, 6,000 ft, 820 kg, 4 G target) with FAA subject 3, relaxed. It switches to split view at 0.5× speed, enables the vision cue and pauses one simulation second before the first returned loss, bounded at zero. If the model returns no event, playback starts at zero. This example changes the open lesson only.

1. Select **Play**. Watch the moving cursor cross the peripheral vision, blackout and consciousness rows. The blank segment before the first CGEM report is unobserved.
2. Select any event button to inspect the state at that millisecond. Each channel holds the last reported state until the next change or run end. The totals cover the complete simulated exposure. Simultaneous losses contribute to each individual channel and only once to the dashboard’s **Any loss** duration.
3. Toggle **Vision cue** in cockpit or split view. Peripheral loss shades the edge of the cockpit pane. Blackout masks that pane. G-LOC has an independent indicator. Outside views, the separate teaching display and control bar stay readable. The mask is optional, including in MP4 exports. Darkness and field geometry are illustrative, with no quantitative mapping to visual angle or luminance.
4. Select **Peak** or **Min** to visit the first matching load extremum. The intervals above +3 G and below 0 G use linear crossings of the signed flight trace. These cutoffs describe load exposure. The model supplies the events independently. Amber dots are individual CGEM output samples.

![Split view at the onset of modeled peripheral loss with the signed Gz trace and three independent event timelines](../docs/extra300l/vision-demo.webp)

### Evidence behind the display

| Source and study design | Implication for playback |
|---|---|
| [Copeland, CGEM User’s Guide, Appendix C](https://www.faa.gov/sites/faa.gov/files/OAM202305.pdf#page=26) and [native custom output](../src/cgem.f#L1466-L1545) | Peripheral and central retinal flow have separate columns. The native counters alternate loss and restored function. The shared decoder preserves repeat episodes. |
| [Whinnery & Forster, 2015](https://doi.org/10.1017/S095252381500005X) compared ocular-pressure–induced retinal ischemia in 104 participants with prior acceleration data. | Changes in consciousness can occur without a preceding visual warning. Each flag drives its own channel. The study’s timing estimates are specific to its methods. |
| [Eiken et al., 2017](https://doi.org/10.1007/s00421-016-3499-3) studied four-minute centrifuge plateaus at 2–3 G and 4–5 G. | Eye-level arterial pressure partially recovered while cerebral oxygenation remained suppressed. The displayed heart-level MAP, modeled flow and reserve represent different quantities. The study measured different sites and longer exposures than these lessons. |
| [Tripp et al., 2009](https://doi.org/10.1177/0018720809359631) measured cerebral oxygenation, math and tracking performance in centrifuge runs. | Performance deficits persisted after oxygen saturation returned to baseline. “Recovered” labels a modeled function. Assessing flight-task recovery requires separate performance data. |

The landscape is fictional. The ground remains at the solver’s reference elevation along the entire flight, with distant relief for orientation. The trail ends at the interpolated aircraft position. Propeller angle integrates piecewise-linear estimated RPM by the trapezoidal rule. The translucent disc approximates motion blur. Seeking reconstructs the same pose from the simulation clock. Backgrounding a tab pauses playback.

## Reference instruments and geometry

The aircraft is the revision-03 Extra 300 asset from `strikerdlm/3d-physiology-webxr`, with its original red/white/navy livery, single cockpit and two-blade propeller. The self-contained GLB has an 8.00 m span and 6.613816 m mesh length. Its geometry and materials are retained, with a rigid transform into CGEM body axes and an animated propeller pivot. The cockpit camera and live panel are fitted presentation details. [Asset provenance](public/models/README.md) records the pinned source, checksum, dimensions and source rights notes. The flight dynamics retain their existing Extra 300L parameters, including solo/dual loading choices.

The viewport shows loading and failure states and redraws the current lesson time when the model becomes ready. A failed model load can be retried by reloading the page. Each viewport and exporter owns and disposes its geometry, materials and embedded textures, including assets arriving after navigation or cancellation.

**Cockpit → Pilot view** shows the forward view. Choose **Six-pack** for the primary instruments or **Full panel** for the N251EC analog panel and lower console. **Split** pairs a cockpit view with the aircraft. The separate electronic teaching display follows the same flight time. Playback and video use the same instrument renderer.

| Instrument | Signal and behavior |
|---|---|
| Accelerometer | Signed body-normal Gz drives the live hand. Two drag pointers show the lowest and highest loads since the start of this run. A hand stops at its printed limit. The underlying sample retains its value. |
| Airspeed | Indicated speed uses the photographed dial's uneven spacing. The flight model approximates IAS with equivalent airspeed from true speed and ISA density. |
| Attitude | A gimballed blue and brown sphere follows pitch and bank behind a fixed aircraft reference. The idealized gyro can follow a complete roll. |
| Altimeter | One revolution per 1,000, 10,000 and 100,000 ft. The pressure window shows inHg. The EFIS control accepts hPa. Pressure setting changes do not alter the trajectory. |
| Directional gyro and compass | Both use simulated true heading. The compass drum reads in reverse order. Near the vertical, above 86° absolute pitch, heading holds its last value and an HDG flag appears. No magnetic variation, compass errors or drift are modeled. |
| Turn coordinator | A quaternion increment gives body roll and yaw rates. The assumed 30° gyro cant admits roll during entry. A steady 3°/s yaw corresponds to the standard-rate mark, with an illustrative 0.32 s time constant. |
| Inclinometer | The ball responds to lateral specific force relative to positive normal load, with illustrative damping. It is hidden at or below +0.1 Gz. Sideslip and lateral force come from the integrated body dynamics. |
| Vertical speed | A 2.5 s first-order time constant gives about 95% response in 7.5 s. Compare the EFIS instantaneous value and the mechanical hand during entry and recovery. |
| Stick and tachometer | The display uses modeled surface positions and estimated RPM. There is no measured linkage or propeller governor model. |

The [FAA instrument handbook chapter](https://www.faa.gov/sites/faa.gov/files/10_phak_ch8.pdf) describes pitot-static instruments, gyro behavior, turn indications and conventional VSI response. The display dynamics are illustrative. They have not been measured on N251EC.

The photographed panel includes navigation, engine, fuel, electrical and radio equipment. The simulation supplies no navigation receiver, manifold pressure, fuel flow, tank quantities, oil or electrical telemetry. Those faces stay blank, flagged or unindicated. The switches and radio controls are visual details. An empty instrument does not mean zero.

## Cardiovascular comparison

Flight lab shows experimental heart MAP, cerebral perfusion pressure and heart rate alongside FAA event cues. Only the native channel drives the vision mask. The research readout can be absent for unsupported inputs or before the first sample. **Compare this flight in Replay** transfers the submitted 100 Hz signed Gz trace, standard subject, effort and trace identifier in browser navigation state. It does not substitute a default lesson for a customized flight. For seven fixed solo flights, [browser replay](../docs/cgem-dynamic/reproducibility.md) can also draw the instruments without an API.

## Electronic teaching display

Heading refers to the simulation's true/local north; magnetic variation is not modeled. IAS is approximated by equivalent airspeed as described in the backend model notes.

The [Garmin TXi Pilot's Guide, 190-01717-10 Rev U](https://static.garmin.com/pumac/190-01717-10_u.pdf) supplies the unusual-attitude declutter thresholds: pitch greater than +30° or less than −20°, or absolute bank greater than 65°. This is a reference-informed educational display, not certified avionics emulation. It has no AHRS-failure or synthetic-terrain database model. Actual TXi aerobatic installation/software requirements must be obtained from the relevant approved avionics documents.

The [TXi guide, Rev R, pp. 3-17 to 3-22](https://static.garmin.com/pumac/190-01717-10_r.pdf) informs pitch marks, chevrons, declutter and the true-airspeed-dependent standard-rate reference. The bank calculation uses the level, coordinated 3°/s relation in [FAA Order 8260.51, Appendix 2, §3](https://www.faa.gov/documentLibrary/media/Order/8260.51.pdf#page=49). The projection scale and heading/bank fade between 82° and 88° absolute pitch are teaching choices to avoid unstable Euler angles near vertical.

## Video

Export video generates silent H.264 MP4 at 1920 × 1080 and 30 fps. Select all or part of the lesson. A frame's presentation timestamp is `i / 30`; its simulation time is `start + i × playbackRate / 30`. The end is exclusive, with the final video duration rounded up to a whole frame. The current camera mode, barometric setting and overlays are preserved; orbit uses the reference camera angle.

The compositor includes the aircraft, live PFD, G trace, native CGEM sample values, the separate CGEM-Dynamic readout when available, phase description, subject/AGSM settings, model limitations and trace identifier. Export uses a separate scene so it cannot advance or corrupt the viewer's clock. It waits for local fonts and the aircraft model, then sends one image at a time to a dedicated encoding worker, awaiting acknowledgment for backpressure. Cancellation terminates the worker, including pending initialization or finalization, and releases the rendering resources. A browser with WebCodecs H.264 encoding at 1080p and OffscreenCanvas is required; unsupported browsers show a clear message. The completed MP4 is buffered locally before download, so long slow-motion exports use more memory.

To pair a clip with its simulation, select **Prepare a provenance receipt (JSON)** before rendering, then choose **Download receipt for last MP4**. MP4-only remains the default. Both payloads are prepared locally before the first download; the separate JSON click avoids browsers blocking automatic multiple downloads. If hashing is unavailable, turn the option off and render MP4 only. The receipt saves no subject inputs or local paths, and neither download uploads data.

The versioned receipt records the finalized MP4 byte count and SHA-256; this digest can verify a renamed video, for example with `Get-FileHash -Algorithm SHA256` or `sha256sum`. It also records the parameter digest, the rounded-millisecond signed-Gz trace digest, model version, and the native CGEM executable digest when available. The Gz digest does not cover attitude or physiological output. Requested clip bounds, playback rate, planned count/duration and the actual planner's first/last sample times are recorded separately. The receipt reports when a floating-point boundary puts the last planned sample at the requested exclusive end; it does not modify the existing planner. It documents an educational export, not validation.

### Overview preview

[The five-second preview](public/steep-turn.webm) is a silent, pre-rendered excerpt of the default steep turn, sampled at 30 fps over [1.5, 6.5) s. It is independent of the selected catalog record. To reproduce the clip and first-frame poster with the API and Vite running at the addresses above, install FFmpeg with VP9 and WebP support, then run `node scripts/render-preview.mjs` from `frontend/` with Playwright Chromium available. The signed-load trace digest was `211d51639f5e2172ec749b61e1adf31a73f7de745ef5f80c38e6fb86de429363`. Rendered pixels vary with browser and graphics drivers.

## Scientific scope and provenance

[Model documentation](../docs/extra300l/MODEL.md) describes the force equations, exact source revisions, estimated coefficients, actual trajectory drift, CGEM cadence and validation evidence. This is POH-checked education; the public information manual is not the current aircraft-specific approved POH, and the dynamics have not been calibrated with flight recordings. No spin, tumble, aerodynamic post-stall or unrestricted free-flight model is implied.

The renderer converts world NED to Three.js east/up/south. Body axes are forward/right/down; the xyzw quaternion rotates body into NED. The authoritative signed load is the body-normal projection of specific force, not roll angle or pitch rate. Physiological values retain actual CGEM cadence and are held between samples. API flags 0/1/2 mean baseline/loss/restored function, including the legacy `Conscious` field, whose value 1 means loss of consciousness. No synthetic t=0 physiological record is inserted.

## Verification

```sh
npm test
npm run lint:flight
npm run type-check
npm run build
npx playwright install chromium
npm run test:e2e
```

Browser tests use documented real-response fixtures isolated under `e2e/fixtures`; production does not import them. They cover playback, seeking, view selection, setup invalidation, stale responses, unavailable/error states, mobile layout, legacy trace routing and video validation/cancellation, model loading/failure/recovery and camera rendering with the imported model. The complete native flight/API/CGEM validation commands and numerical results are in the model documentation. To validate H.264 with an installed Chrome executable, set `CGEM_CHROME_PATH` for Playwright.
