/** ISA pressure-altitude conversion. QNH is a display setting, not a flight input. */
export function indicatedAltitude(
  pressureAltitudeFt: number,
  qnhHpa: number,
): number {
  const pressure =
    1013.25 * (1 - (pressureAltitudeFt * 0.3048) / 44330.77) ** 5.25588;
  return (44330.77 * (1 - (pressure / qnhHpa) ** (1 / 5.25588))) / 0.3048;
}
/** Garmin TXi Pilot's Guide 190-01717-10 Rev U, unusual-attitude declutter. */
export function unusualAttitude(pitch: number, roll: number): boolean {
  return pitch > 30 || pitch < -20 || Math.abs(roll) > 65;
}

/**
 * Ideal rectilinear projection along the pitch meridian in 600×760 display
 * coordinates. Positive pitch moves the horizon down. A point in the rear
 * hemisphere must disappear instead of wrapping through the forward view.
 * The scale here is a teaching display choice, not a measured TXi field of view.
 */
export function pitchMarkY(pitch: number, mark: number): number | null {
  const offset = pitch - mark;
  return Math.abs(offset) < 90
    ? 340 * Math.tan((offset * Math.PI) / 180)
    : null;
}

/**
 * At vertical the horizontal projection of body-forward vanishes. Fade
 * heading/roll symbology out across the Euler branch change. The 82–88°
 * transition is a presentation choice, independent of TXi decluttering.
 */
export function directionalOpacity(pitch: number): number {
  return Math.min(1, Math.max(0, (88 - Math.abs(pitch)) / 6));
}

// Garmin TXi Pilot's Guide 190-01717-10 Rev R, pp. 3-17–3-22, non-SVT
// pitch graduations and horizon-facing chevrons between major marks.
export const pitchLadder = Array.from(
  { length: 73 },
  (_, i) => i * 2.5 - 90,
).filter(
  (p) =>
    p !== 0 &&
    (p % 10 === 0 || (p % 5 === 0 && p >= -25 && p <= 45) || Math.abs(p) <= 20),
);
export const chevronCenters = [-75, -65, -55, -45, -35, 55, 65, 75];

/**
 * Coordinated, level 3°/s turn reference, tan(bank) = TAS × rate / g.
 * FAA Order 8260.51 Appendix 2 §3 (rounded equivalent in knots).
 * The TXi Rev R p. 3-17 display suppresses it below 60 KTAS and holds
 * it at 30° from 210 KTAS. All modeled lessons are airborne.
 */
export function standardRateBank(tasKnots: number): number | null {
  if (!Number.isFinite(tasKnots) || tasKnots < 60) return null;
  if (tasKnots >= 210) return 30;
  const speed = tasKnots * (1852 / 3600);
  const turnRate = (3 * Math.PI) / 180;
  return Math.atan((speed * turnRate) / 9.80665) * (180 / Math.PI);
}
