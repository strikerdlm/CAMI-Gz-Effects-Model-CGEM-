# CGEM flight lab and dashboard

The React frontend lets you replay a guided maneuver, inspect the response of the original FAA CAMI G-Effects Model and compare synthetic predictions across the maneuver catalog.

## Run locally

Use the [Python setup](../README.md) and Node 22.13+ in the 22.x series or Node 24+. Start the API from the repository root in the Python environment with the API and ML dependencies installed.

```sh
python -m uvicorn cgem_ext.api.main:app --host 127.0.0.1 --port 8000
```

From a second terminal in `frontend/`, run the following commands.

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```

Open [Flight lab](http://127.0.0.1:5173/simulator), select **Vision demo** and press **Play**. The demo uses the local CGEM executable for event timing. With the executable unavailable, you can still inspect the trajectory and instruments. Configure the API address in Settings or through `VITE_API_URL`.

[Open Replay](http://127.0.0.1:5173/replay?lesson=loop) to compare the FAA calculation, experimental circulation and recorded MAP. The solver, seven default flights, instruments and six-subject comparison work without the API. Choose **Compare this flight in Replay** in Flight lab to analyze a customized simulation. See the [replay guide](../docs/cgem-dynamic/reproducibility.md) and [model limitations](../docs/cgem-dynamic/model-card.md).

## Reading the results

- **Flight lab** synchronizes the aircraft, instruments, signed Gz trace and native CGEM states. The [flight lab guide](FLIGHT_SIMULATOR.md) covers controls, scientific sources, modeling assumptions and MP4 export.
- **Dashboard** shows time histories for a catalog profile. Loss and recovery are independent for peripheral vision, central vision and consciousness. “Any loss” counts overlapping time once. Use the JSON export to inspect samples.
- **Prediction** defaults to native Fortran. Select Python reference or the experimental 5 s delay cap to inspect the corresponding series. Changing the engine clears the previous simulation. The Python display retains all transitions and uses 50 Hz samples between them.
- **Prediction** and **Batch** also use a v2 emulator trained on simulated outcomes. See [validation and limits](../docs/models/physiology.md). Individual human tolerance requires independent validation.
- **Analysis** shows archived v1 sensitivity indices and explains the catalog maneuvers. **About** lists the FAA reports and human studies that informed the interface.

## Embedded flight lab

The optional build serves the same React screens from a subdirectory alongside FastAPI. Install the Python dependencies as above and run the following commands from the repository root.

```sh
npm --prefix frontend ci
npm --prefix frontend run build:embedded
python -m uvicorn cgem_ext.api.lab:create_lab --factory --host 127.0.0.1 --port 8766
```

Wait for model initialization, then check [the host identifier](http://127.0.0.1:8766/lab/info) and [open the lab](http://127.0.0.1:8766/lab/#/simulator). A top-level window retains navigation. Inside a frame the host provides navigation. Use `/lab/#/` for Overview or append `simulator`, `replay`, `prediction`, `dashboard`, `batch`, `analysis`, `settings` or `about`. Replay, Prediction, Dashboard and Analysis accept a catalog ID, for example [Hammerhead](http://127.0.0.1:8766/lab/#/prediction?id=hammerhead). An ID selects an exposure only. The host never needs to put a trace or pilot measurements in a URL.

The embedded build defaults to its own origin and keeps separate preferences. The ordinary development server retains path routing. Use a trusted local host. Review the [aircraft asset notice](public/models/README.md) before distributing a build. Preserve the original file bytes when exporting profiles. The v2 training manifest checks SHA-256 before fitting and will reject a line-ending conversion.

## Development

```sh
npm run type-check
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The build regenerates `src/data/maneuvers.json` from the Python catalog and sample inputs. Run `npm run regen:maneuvers` to refresh it separately. The Playwright suite serves its own app and uses fixed response fixtures. Set `CGEM_REQUIRE_H264=1` to require the MP4 test on a browser with H.264 encoding.

The optional overview clip uses the actual flight renderer. With the API and Vite on the ports above, Playwright Chromium installed and FFmpeg on the path, run `node scripts/render-preview.mjs` to regenerate the five-second WebM and poster. The script records 150 fixed simulation times and prints the signed Gz trace hash.

See the [aircraft asset provenance](public/models/README.md).

To test the engine selector against an already running local API, run `CGEM_LIVE_API=1 npx playwright test e2e/physiology.spec.ts`. The default uses fixtures.
