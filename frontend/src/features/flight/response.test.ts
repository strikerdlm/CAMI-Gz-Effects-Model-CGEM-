import { describe, expect, it, vi } from "vitest";
import { exposureStats } from "./exposure";
import { visualState, drawVisionCue } from "./vision";
import type { FlightSimulationResponse, SceneOptions } from "./types";
import { samplePhysiology } from "./timeline";
import turn from "../../../e2e/fixtures/turn.json";

const simulation = structuredClone(turn) as unknown as FlightSimulationResponse;
const result = simulation.physiology.result!;
Object.assign(result.data, {
  "Time(s)": [0.999, 1.123, 1.25, 1.601, 1.732, 1.947],
  Conscious: [0, 1, 1, 1, 2, 2],
  Greyout: [0, 0, 1, 1, 1, 2],
  Blackout: [0, 0, 0, 1, 2, 2],
});

describe("visual cues are conditional on the reported retinal states", () => {
  it("never presumes a warning sequence or a fixed G threshold", () => {
    expect(visualState(samplePhysiology(result, 0))).toBe("Awaiting sample");
    expect(visualState(samplePhysiology(result, 1.123))).toBe(
      "Baseline vision",
    );
    expect(visualState(samplePhysiology(result, 1.6))).toBe("Peripheral loss");
    expect(visualState(samplePhysiology(result, 1.601))).toBe("Blackout");
    expect(visualState(samplePhysiology(result, 1.732))).toBe(
      "Peripheral loss",
    );
    expect(visualState(samplePhysiology(result, 1.947))).toBe(
      "Vision recovered",
    );
  });
  it("clips loss to the cockpit and removes the mask on recovery or reverse seek", () => {
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      scale: vi.fn(),
      translate: vi.fn(),
      fillRect: vi.fn(),
      createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    } as unknown as CanvasRenderingContext2D;
    const options: SceneOptions = {
      view: "split",
      showForces: false,
      showTrail: false,
      baroHpa: 1013.25,
      showVision: true,
    };
    const draw = (t: number, changes: Partial<SceneOptions> = {}) =>
      drawVisionCue(ctx, 1600, 640, simulation, t, { ...options, ...changes });
    draw(1.601);
    expect(ctx.fillStyle).toBe("#000");
    expect(ctx.translate).toHaveBeenCalledWith(960, 0);
    expect(ctx.scale).toHaveBeenCalledWith(640, 640);
    draw(1.732);
    expect(ctx.createRadialGradient).toHaveBeenCalledOnce();
    draw(1.947);
    draw(1.123);
    draw(1.61, { showVision: false });
    draw(1.61, { view: "chase" });
    draw(1.61, { view: "orbit" });
    drawVisionCue(
      ctx,
      1600,
      640,
      {
        ...simulation,
        physiology: { ...simulation.physiology, status: "unavailable" },
      },
      1.61,
      options,
    );
    expect(ctx.fillRect).toHaveBeenCalledTimes(2);
    expect(ctx.restore).toHaveBeenCalledTimes(2);
  });
});

describe("signed flight exposure", () => {
  it("integrates irregular linear crossings and excludes time at the cutoff", () => {
    const frames = [
      { t_s: 0, gz: -1 },
      { t_s: 2, gz: 3 },
      { t_s: 4, gz: 3 },
      { t_s: 4.5, gz: 5 },
      { t_s: 5.5, gz: -3 },
    ];
    const stats = exposureStats(frames)!;
    expect(stats.peak.t_s).toBe(4.5);
    expect(stats.minimum.t_s).toBe(5.5);
    expect(stats.above3).toBeCloseTo(0.75);
    expect(stats.belowZero).toBeCloseTo(0.875);
  });
  it("keeps early peaks and respects flat negative and zero segments", () => {
    expect(exposureStats([])).toBeNull();
    expect(
      exposureStats([
        { gz: -1, t_s: 0 },
        { gz: -1, t_s: 3 },
        { gz: 0, t_s: 4 },
        { gz: 0, t_s: 8 },
      ]),
    ).toMatchObject({
      peak: { t_s: 4, gz: 0 },
      minimum: { t_s: 0, gz: -1 },
      above3: 0,
      belowZero: 4,
    });
  });
});
