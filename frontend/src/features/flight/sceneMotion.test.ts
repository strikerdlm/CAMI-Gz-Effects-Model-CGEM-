import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { terrainGeometry } from "./landscape";
import { prepareMotion } from "./sceneMotion";
import { sampleFlight } from "./timeline";
import { nedToWorld } from "./sceneMath";
import type { FlightFrame } from "./types";
import turn from "../../../e2e/fixtures/turn.json";

const frames = [0, 2, 3.5].map((t, i): FlightFrame => {
  const original = turn.frames[0] as FlightFrame;
  return {
    ...original,
    t_s: t,
    controls: { ...original.controls, rpm: [2400, 1800, 1200][i] },
    position_m: [5 + 60 * t, 12 + 5 * t, -1200],
  };
});
const fixture = () => {
  const origin = new Vector3(12, 0, -5);
  const motion = prepareMotion(frames, origin);
  const seek = (t: number) => {
    const f = sampleFlight(frames, t)!;
    return motion.seek(f, nedToWorld(f.position_m).sub(origin));
  };
  return { path: motion.path, seek };
};

describe("absolute-time flight scene", () => {
  it("integrates varying RPM on complete and partial intervals, including after a seek", () => {
    const { seek, path } = fixture();
    expect(seek(0)).toBe(0);
    expect(seek(1)).toBeCloseTo(37.5);
    expect(seek(2)).toBeCloseTo(70);
    expect(seek(3.5)).toBeCloseTo(107.5);
    expect(seek(2.75)).toBeCloseTo(90.625);
    expect(seek(1)).toBeCloseTo(37.5);
    path.dispose();
  });
  it("clips the path to the displayed position and restores previous segments after scrubbing", () => {
    const { seek, path } = fixture();
    const end = (i: number) =>
      new Vector3()
        .fromBufferAttribute(path.getAttribute("instanceEnd"), i)
        .toArray();
    seek(0);
    expect(path.instanceCount).toBe(0);
    seek(2.5);
    expect(path.instanceCount).toBe(2);
    expect(end(1)).toEqual([12.5, 1200, -150]);
    seek(0.5);
    expect(path.instanceCount).toBe(1);
    expect(end(0)).toEqual([2.5, 1200, -30]);
    seek(3.5);
    expect(end(0)).toEqual([10, 1200, -120]);
    expect(end(1)).toEqual([17.5, 1200, -210]);
    path.dispose();
  });
  it("keeps the solver's zero-elevation ground under the whole flight and repeats the distant relief", () => {
    const radius = 9500;
    const a = terrainGeometry(radius),
      b = terrainGeometry(radius);
    const p = a.attributes.position;
    let peak = 0;
    let deviation = 0;
    for (let i = 0; i < p.count; i++) {
      if (Math.hypot(p.getX(i), p.getZ(i)) <= radius)
        deviation = Math.max(deviation, Math.abs(p.getY(i)));
      peak = Math.max(peak, p.getY(i));
    }
    expect(deviation).toBe(0);
    expect(peak).toBeGreaterThan(1000);
    expect(p.array.every((v, i) => v === b.attributes.position.array[i])).toBe(
      true,
    );
    a.dispose();
    b.dispose();
  });
});
