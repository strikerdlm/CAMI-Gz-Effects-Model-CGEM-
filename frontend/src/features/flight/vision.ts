import { samplePhysiology } from "./timeline";
import type {
  FlightSimulationResponse,
  PhysiologySample,
  SceneOptions,
} from "./types";

/** Retinal flags only. A change of consciousness has its own indicator. */
export function visualState(sample: PhysiologySample | null) {
  if (!sample) return "Awaiting sample";
  if (sample.blackout === 1) return "Blackout";
  if (sample.greyout === 1) return "Peripheral loss";
  return sample.blackout === 2 || sample.greyout === 2
    ? "Vision recovered"
    : "Baseline vision";
}

/**
 * Illustrative mask, never applied to the external camera or teaching instruments.
 * CGEM reports discrete events, not visual angles or a luminance transfer function.
 * Draw in viewport-relative coordinates so the same instant survives arbitrary
 * seeks, split-screen and independent MP4 rendering.
 */
export function drawVisionCue(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  simulation: FlightSimulationResponse,
  time: number,
  options: SceneOptions,
) {
  if (
    !options.showVision ||
    (options.view !== "cockpit" && options.view !== "split") ||
    simulation.physiology.status !== "available"
  )
    return;
  const state = visualState(
    samplePhysiology(simulation.physiology.result, time),
  );
  if (state !== "Blackout" && state !== "Peripheral loss") return;
  const left = options.view === "split" ? Math.round(width * 0.6) : 0;
  ctx.save();
  ctx.translate(left, 0);
  ctx.scale(width - left, height);
  if (state === "Blackout") {
    ctx.fillStyle = "#000";
  } else {
    const mask = ctx.createRadialGradient(0.5, 0.5, 0.12, 0.5, 0.5, 0.52);
    mask.addColorStop(0, "rgba(10,12,15,0)");
    mask.addColorStop(0.52, "rgba(10,12,15,.45)");
    mask.addColorStop(1, "rgba(10,12,15,.96)");
    ctx.fillStyle = mask;
  }
  ctx.fillRect(0, 0, 1, 1);
  ctx.restore();
}
