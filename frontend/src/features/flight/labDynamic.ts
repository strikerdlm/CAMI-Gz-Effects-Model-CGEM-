/** The live panel and video share the same submitted 100 Hz flight frames. */
import { simulateCgemDynamic } from "../../calculators/cgemDynamic";
import type { FlightSimulationResponse } from "./types";

export function flightResearch(sim: FlightSimulationResponse, subject: number | null, agsm: number) {
  if (subject === null || sim.frames.length < 2) return null;
  const trace = { time_s: sim.frames.map(f => f.t_s), gz: sim.frames.map(f => f.gz) };
  try {
    const run = simulateCgemDynamic({ trace, pilot: { who_profile: subject, agsm_effectiveness: agsm },
      sampleInterval_ms: 10 });
    return (time: number) => {
      let lo = 0, hi = run.samples.length - 1;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (run.samples[mid].time_ms <= time * 1000) lo = mid;
        else hi = mid - 1;
      }
      return time < 0.001 ? null : run.samples[lo];
    };
  } catch {
    // Unsupported flight endpoints must never suppress the native replay.
    return null;
  }
}
