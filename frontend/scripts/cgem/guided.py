"""Freeze default solo flight traces and compare the two FAA implementations.

Run with the CAMI test environment from this checkout. Start with --profiles-only
when the native calibration executable is unavailable.
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2]))
from cgem_ext.flight.simulator import DEFAULT_IAS, simulate  # noqa: E402
from cgem_ext.flight.schemas import FlightRequest  # noqa: E402
from cgem_ext.flight.adapter import run_trace  # noqa: E402
from cgem_ext.api.schemas import PilotConfigRequest  # noqa: E402
from cgem_ext.physiology.engine import simulate_trace  # noqa: E402
from cgem_wrapper import PilotConfig  # noqa: E402


def main():
    catalog = {}
    instruments = {}
    for name in DEFAULT_IAS:
        flight = simulate(FlightRequest(scenario=name, loading="solo"))
        if flight.status != "complete":
            raise ValueError(name)
        clock = [round(f.t_s * 1000) for f in flight.frames]
        if clock != list(range(0, clock[-1] + 1, 10)):
            raise ValueError(f"Expected a regular 10 ms flight clock for {name}")
        catalog[name] = [f.gz for f in flight.frames]
        # Keep the 100 Hz load separately. Store control and attitude anchors
        # at 10 Hz plus the exact endpoint for browser instrument replay.
        instruments[name] = [
            [clock[i], *(round(x, 7) for x in (
                *f.quaternion, *f.velocity_mps, f.heading_deg, f.roll_deg,
                f.pitch_deg, f.vertical_speed_fpm, f.ias_kts, f.controls.aileron_deg,
                f.controls.elevator_deg, f.controls.rpm, f.altitude_ft,
            ))]
            for i, f in enumerate(flight.frames) if i % 10 == 0 or i == len(clock) - 1
        ]
        print(name, clock[-1], catalog[name][0], flush=True)
    out = HERE.parents[1] / "src/calculators/cgemGuided.json"
    out.write_text(json.dumps(catalog, allow_nan=False, indent=1) + "\n", encoding="utf8")
    panel = HERE.parents[1] / "src/features/flight/cockpit/guided.json"
    panel.write_text(json.dumps(instruments, allow_nan=False, separators=(",", ":")) + "\n", encoding="utf8")

    if "--profiles-only" in sys.argv:
        return
    trace = ([0, 30, 32, 62], [1, 1, 3, 3])
    pilot = dict(who_profile=2, seat_tilt_deg=23)
    native = run_trace(*trace, PilotConfigRequest(**pilot), "benchmark")
    curve = simulate_trace(*trace, PilotConfig(**pilot)).hlap.astype(float)
    print("Python 1 ms means relative to baseline",
          [curve[i - 1:i + 4999].mean() - curve[:29999].mean() for i in (31850, 36850, 41850)])
    if native.result is None:
        raise RuntimeError(str(native))
    print("native", native.binary_sha256)
    data = native.result.data.model_dump(by_alias=True)
    rows = list(zip(data["Time(s)"], data["HLAP(mmHg)"]))
    print("Native printed samples", [(t, v) for t, v in rows if 30 <= t <= 43])


if __name__ == "__main__":
    main()
