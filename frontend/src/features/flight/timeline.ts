import { Quaternion as ThreeQuaternion } from "three";
import type { CGEMRunResponse } from "../../services/types";
import type {
  FlightFrame,
  FlightSimulationResponse,
  PhysiologySample,
  Quaternion,
  Vec3,
} from "./types";

type FlightPhase = FlightSimulationResponse["phases"][number];

export function phaseForFrame(
  phases: FlightPhase[],
  frame: FlightFrame | null,
) {
  if (!frame) return undefined;
  // Metadata boundaries can precede the first frame of a new phase by one
  // integration step. Keep the briefing with the left-held sampled phase.
  let selected: FlightPhase | undefined;
  for (const phase of phases) {
    if (
      phase.name === frame.phase &&
      phase.start_s <= frame.t_s &&
      (!selected || phase.start_s >= selected.start_s)
    )
      selected = phase;
  }
  return selected;
}

export function phaseStartTime(
  frames: FlightFrame[],
  phase: FlightPhase,
): number | null {
  return (
    frames.find(
      (frame) =>
        frame.t_s >= phase.start_s &&
        frame.t_s <= phase.end_s &&
        frame.phase === phase.name,
    )?.t_s ?? null
  );
}

/** Rightmost sample at or before t. Native CGEM transitions remain discrete. */
function preceding(
  length: number,
  at: (i: number) => number,
  t: number,
): number {
  let lo = 0,
    hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (at(mid) <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
export function sampleFlight(
  frames: FlightFrame[],
  time: number,
): FlightFrame | null {
  if (!frames.length || !Number.isFinite(time)) return null;
  const i = preceding(frames.length, (k) => frames[k].t_s, time);
  if (i < 0) return frames[0];
  if (i >= frames.length - 1 || frames[i].t_s === time) return frames[i];
  const a = frames[i],
    b = frames[i + 1];
  const u = (time - a.t_s) / (b.t_s - a.t_s);
  const vec = (x: Vec3, y: Vec3): Vec3 =>
    x.map((v, k) => mix(v, y[k], u)) as Vec3;
  const q = new ThreeQuaternion(...a.quaternion)
    .slerp(new ThreeQuaternion(...b.quaternion), u)
    .normalize();
  // Body FRD -> world NED, matching the backend's rotation-matrix readouts.
  // Euler endpoints can change branch at vertical flight; never interpolate them.
  const { x, y, z, w } = q;
  const degrees = 180 / Math.PI;
  const heading =
    Math.atan2(2 * (x * y + w * z), 1 - 2 * (y * y + z * z)) * degrees;
  const pitch =
    Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - x * z)))) * degrees;
  const roll =
    Math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + y * y)) * degrees;
  const controls = { ...a.controls },
    forces = { ...a.forces_n };
  for (const k of Object.keys(controls) as (keyof typeof controls)[])
    controls[k] = mix(a.controls[k], b.controls[k], u);
  for (const k of Object.keys(forces) as (keyof typeof forces)[])
    forces[k] = mix(a.forces_n[k], b.forces_n[k], u);
  return {
    ...a,
    t_s: time,
    position_m: vec(a.position_m, b.position_m),
    velocity_mps: vec(a.velocity_mps, b.velocity_mps),
    quaternion: q.toArray() as Quaternion,
    controls,
    forces_n: forces,
    ias_kts: mix(a.ias_kts, b.ias_kts, u),
    tas_kts: mix(a.tas_kts, b.tas_kts, u),
    altitude_ft: mix(a.altitude_ft, b.altitude_ft, u),
    vertical_speed_fpm: mix(a.vertical_speed_fpm, b.vertical_speed_fpm, u),
    heading_deg: ((heading % 360) + 360) % 360,
    pitch_deg: pitch,
    roll_deg: roll,
    alpha_deg: mix(a.alpha_deg, b.alpha_deg, u),
    beta_deg:
      a.beta_deg == null || b.beta_deg == null
        ? undefined
        : mix(a.beta_deg, b.beta_deg, u),
    body_rates_rad_s:
      a.body_rates_rad_s && b.body_rates_rad_s
        ? vec(a.body_rates_rad_s, b.body_rates_rad_s)
        : undefined,
    moments_nm:
      a.moments_nm && b.moments_nm
        ? vec(a.moments_nm, b.moments_nm)
        : undefined,
    specific_force_body_mps2:
      a.specific_force_body_mps2 && b.specific_force_body_mps2
        ? vec(a.specific_force_body_mps2, b.specific_force_body_mps2)
        : undefined,
    gz: mix(a.gz, b.gz, u),
  };
}

export function samplePhysiology(
  result: CGEMRunResponse | null | undefined,
  time: number,
): PhysiologySample | null {
  if (!result || !Number.isFinite(time)) return null;
  const d = result.data,
    times = d["Time(s)"];
  const i = preceding(times.length, (k) => times[k], time);
  if (i < 0) return null;
  return {
    time_s: times[i],
    hlap: d["HLAP(mmHg)"][i],
    flow: d["F_con(dl/min)"][i],
    reserve: d["c_bank(s)"][i],
    conscious: d.Conscious[i],
    greyout: d.Greyout[i],
    blackout: d.Blackout[i],
  };
}

const EXPORT_FPS = 30;

// Treat Number's canonical decimal spelling as the requested value. Retain
// sub-centisecond native lesson endings and support scientific notation.
function decimal(value: number) {
  const [mantissa, exponent = "0"] = String(value).split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  return {
    coefficient: BigInt(whole + fraction),
    scale: fraction.length - Number(exponent),
  };
}

function predecessor(value: number) {
  // The validated endpoint is positive and finite.
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, value);
  bits.setBigUint64(0, bits.getBigUint64(0) - 1n);
  return bits.getFloat64(0);
}

export type ExportFramePlan = ReturnType<typeof exportFramePlan>;

export function exportFramePlan(start: number, end: number, rate: number) {
  if (
    ![start, end, rate].every(Number.isFinite) ||
    start < 0 ||
    end <= start ||
    rate <= 0
  )
    throw new RangeError("Choose a valid video interval and playback rate.");

  const values = [start, end, rate].map(decimal);
  const scale = Math.max(...values.map((v) => v.scale));
  const [startTicks, endTicks, rateTicks] = values.map(
    (v) => v.coefficient * 10n ** BigInt(scale - v.scale),
  );
  // Frames sample start + i * rate / fps strictly before end. The ceiling
  // happens in decimal integer arithmetic, not on a rounded binary ratio.
  const scaledSpan = (endTicks - startTicks) * BigInt(EXPORT_FPS);
  const count = (scaledSpan + rateTicks - 1n) / rateTicks;
  if (count > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError("The video interval contains too many frames.");
  const frameCount = Number(count);
  const upper = predecessor(end);
  return Object.freeze({
    start,
    end,
    rate,
    fps: EXPORT_FPS,
    frameCount,
    duration_s: frameCount / EXPORT_FPS,
    simulationTime(i: number) {
      if (!Number.isSafeInteger(i) || i < 0 || i >= frameCount)
        throw new RangeError("Video frame index is outside the clip.");
      // Rendering takes Numbers. If an included sample rounds to the boundary,
      // use the nearest representable time on the included side.
      return Math.min(upper, start + (i / EXPORT_FPS) * rate);
    },
  });
}
