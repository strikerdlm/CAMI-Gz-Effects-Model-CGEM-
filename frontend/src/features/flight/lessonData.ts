import type {
  ScenarioId,
  FlightSimulationRequest,
  PhysiologySample,
} from "./types";
import { DEFAULT_PILOT_CONFIG } from "../../services/types";
import { readUserPrefs } from "../../state/useUserPrefs";

export const LESSONS: {
  id: ScenarioId;
  name: string;
  subtitle: string;
  entry: number;
  lesson: string;
}[] = [
  {
    id: "coordinated_turn",
    name: "Steep turn",
    subtitle: "Sustained positive G",
    entry: 140,
    lesson:
      "Bank redirects lift into the turn. Maintaining altitude requires more lift than weight, increasing the load along the body axis. Compare a brief pull with sustained exposure.",
  },
  {
    id: "loop",
    name: "Inside loop",
    subtitle: "Energy & changing load",
    entry: 180,
    lesson:
      "A pull bends the flight path upward. Speed converts to altitude during the climb and returns during descent. Aircraft attitude alone does not tell you the G load.",
  },
  {
    id: "aileron_roll",
    name: "Aileron roll",
    subtitle: "Attitude versus G",
    entry: 120,
    lesson:
      "A rolling aircraft can pass through inverted attitudes without sustaining negative G. Follow the signed load and changing flight path together; roll angle is not a G meter.",
  },
  {
    id: "immelmann",
    name: "Immelmann",
    subtitle: "Climb & reversal",
    entry: 180,
    lesson:
      "A half loop trades speed for altitude, followed by a half roll toward upright flight. Observe how the load changes between the pull and the roll.",
  },
  {
    id: "split_s",
    name: "Split-S",
    subtitle: "Descent & recovery",
    entry: 120,
    lesson:
      "A half roll precedes a descending half loop. The aircraft gains kinetic energy as it descends. Watch IAS, available height, and normal load through recovery.",
  },
  {
    id: "cuban_eight",
    name: "Cuban eight",
    subtitle: "Repeated exposure",
    entry: 180,
    lesson:
      "Two looping arcs and rolling descending lines create repeated G exposures. CGEM carries its physiological state across the entire sequence, including recovery intervals.",
  },
  {
    id: "push_over",
    name: "Push-over",
    subtitle: "Negative G",
    entry: 130,
    lesson:
      "A brief push commands negative load, capped at −3 G, before a positive-load recovery. Compare body load with bank in the aileron roll. Negative G alone cannot establish that redout occurred.",
  },
];
export const initialConfiguration = (): FlightSimulationRequest => ({
  scenario: "coordinated_turn",
  entry_ias_kts: null,
  altitude_ft: 6000,
  loading: "solo",
  intensity_g: 4,
  pilot: {
    ...DEFAULT_PILOT_CONFIG,
    who_profile: readUserPrefs().defaults.who_profile,
  },
});
export const flagLabel = (flag: number | undefined) =>
  flag === 0
    ? "Baseline"
    : flag === 1
      ? "Loss"
      : flag === 2
        ? "Recovered"
        : "Awaiting sample";
export function physiologyCaption(sample: PhysiologySample | null): string {
  if (!sample) return "Awaiting the first native CGEM sample.";
  if (sample.conscious === 1)
    return "CGEM predicts loss of consciousness at this point in the exposure.";
  if (sample.blackout === 1)
    return "CGEM reports blackout. Check the separate consciousness channel to see when its state changes.";
  if (sample.greyout === 1)
    return "CGEM reports a loss of peripheral vision. The central vision and consciousness channels remain separate.";
  if ([sample.conscious, sample.blackout, sample.greyout].includes(2))
    return "CGEM reports a return of function in at least one channel. Flight-task performance requires a separate assessment.";
  return "Compare heart-level mean arterial pressure with flow and the remaining consciousness reserve. The reserve is expressed in seconds of normal flow.";
}
