import type { FlightFrame } from "./types";

/** Linear crossing times match sampleFlight's interpolation of signed load. */
export function exposureStats(frames: Pick<FlightFrame, "gz" | "t_s">[]) {
  if (!frames.length) return null;
  let peak = frames[0],
    minimum = peak,
    above3 = 0,
    belowZero = 0;
  const positiveFraction = (a: number, b: number) => {
    if (a <= 0 && b <= 0) return 0;
    if (a >= 0 && b >= 0) return 1;
    return Math.max(a, b) / Math.abs(a - b);
  };
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1],
      b = frames[i];
    const dt = b.t_s - a.t_s;
    above3 += dt * positiveFraction(a.gz - 3, b.gz - 3);
    belowZero += dt * positiveFraction(-a.gz, -b.gz);
    if (b.gz > peak.gz) peak = b;
    if (b.gz < minimum.gz) minimum = b;
  }
  return { peak, minimum, above3, belowZero };
}
