import { describe, expect, it } from "vitest";
import {
  chevronCenters,
  directionalOpacity,
  pitchLadder,
  pitchMarkY,
  standardRateBank,
} from "./instrumentMath";
import { drawPfd } from "./instruments";
import type { FlightFrame } from "./types";

describe("reference flight instruments", () => {
  it("projects the horizon along the pitch meridian and excludes aft rays", () => {
    expect(pitchMarkY(0, 0)).toBe(0);
    expect(pitchMarkY(45, 0)).toBeCloseTo(340);
    expect(pitchMarkY(-45, 0)).toBeCloseTo(-340);
    expect(pitchMarkY(63, 63)).toBe(0);
    expect(pitchMarkY(90, 0)).toBeNull();
    expect(pitchMarkY(-90, 0)).toBeNull();
    expect(pitchMarkY(70, -80)).toBeNull();
  });

  it.each([-1, 1])("masks the Euler branch through the %i pole", (sign) => {
    expect(directionalOpacity(sign * 82)).toBe(1);
    expect(directionalOpacity(sign * 85)).toBeCloseTo(0.5);
    expect(directionalOpacity(sign * 88)).toBe(0);
    expect(directionalOpacity(sign * 90)).toBe(0);
    expect(pitchMarkY(sign * 90, sign * 90)).toBe(0);
    expect(pitchMarkY(sign * 90, -sign * 90)).toBeNull();
  });

  it("keeps TXi non-SVT graduations and inserts chevrons only between major marks", () => {
    expect(pitchLadder.filter((p) => p % 10 === 0)).toHaveLength(18);
    expect(pitchLadder).toEqual(
      expect.arrayContaining([-90, -25, -17.5, 2.5, 17.5, 45, 90]),
    );
    expect(pitchLadder).not.toContain(0);
    expect(pitchLadder).not.toContain(22.5);
    expect(pitchLadder).not.toContain(-35);
    expect(chevronCenters).toEqual([-75, -65, -55, -45, -35, 55, 65, 75]);
    for (const p of chevronCenters) expect(pitchLadder).not.toContain(p);
  });

  it("uses true airspeed and the TXi display limits for the standard-rate reference", () => {
    expect(standardRateBank(59.9)).toBeNull();
    expect(standardRateBank(NaN)).toBeNull();
    for (const knots of [60, 100, 120, 180, 209.9]) {
      // Check against the independent rounded FAA Order 8260.51 coefficient.
      const reference = Math.atan(knots * 0.00275) * (180 / Math.PI);
      expect(Math.abs(standardRateBank(knots)! - reference)).toBeLessThan(0.05);
    }
    expect(standardRateBank(210)).toBe(30);
    expect(standardRateBank(230)).toBe(30);
  });
});

// Capture the actual canvas labels, including data retained during declutter.
// No synthetic navigation source, timing state or browser rasterizer required.
function readouts(pitch: number, roll: number): string[] {
  const labels: string[] = [];
  const noop = () => undefined;
  const ctx = {
    save: noop,
    restore: noop,
    setTransform: noop,
    translate: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    rect: noop,
    arc: noop,
    clip: noop,
    stroke: noop,
    fill: noop,
    fillRect: noop,
    strokeRect: noop,
    moveTo: noop,
    lineTo: noop,
    fillText: (s: string) => labels.push(s),
    createLinearGradient: () => ({ addColorStop: noop }),
  } as unknown as CanvasRenderingContext2D;
  const frame = {
    ias_kts: 140,
    tas_kts: 153,
    altitude_ft: 6000,
    heading_deg: 359.99,
    pitch_deg: pitch,
    roll_deg: roll,
    vertical_speed_fpm: -11240,
    gz: -1.125,
  } as FlightFrame;
  drawPfd(ctx, 600, 760, frame, { baroHpa: 1013.25 });
  return labels;
}

describe("air data visibility", () => {
  it("keeps heading, load and off-scale vertical speed during declutter", () => {
    const normal = readouts(0, 0);
    expect(normal).toContain("TAS 153");
    expect(normal).toContain("1013.25");
    const inverted = readouts(0, 180);
    expect(inverted).toContain("DECLUTTER");
    expect(inverted).toContain("000°");
    expect(inverted).toContain("-11240");
    expect(inverted).toContain("-1.13");
    expect(inverted).not.toContain("TAS 153");
    expect(inverted).not.toContain("1013.25");
  });

  it("shows vertical pitch in place of the indeterminate heading", () => {
    const vertical = readouts(-90, 0);
    expect(vertical).toContain("NEAR VERTICAL");
    expect(vertical).toContain("-90.0°");
    expect(vertical).not.toContain("000°");
    expect(vertical).toContain("-11240");
  });
});
