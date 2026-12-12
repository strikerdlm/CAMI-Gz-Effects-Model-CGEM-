import { sampleFlight } from "./timeline";
import type { FlightSimulationResponse } from "./types";

/** Fixed axes within a lesson, with separate aircraft-envelope markers. */
export function drawTrace(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sim: FlightSimulationResponse,
  time: number,
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  const left = 38,
    right = width - 30,
    top = 15,
    bottom = height - 26;
  const extent = Math.max(
    sim.aircraft.g_limit + 1,
    ...sim.frames.map((f) => Math.abs(f.gz) + 1),
  );
  const x = (t: number) => left + (t / sim.duration_s) * (right - left);
  const y = (g: number) =>
    bottom - ((g + extent) / (2 * extent)) * (bottom - top);
  ctx.font = '11px "IBM Plex Mono", monospace';
  ctx.textBaseline = "middle";
  for (const g of [-sim.aircraft.g_limit, 0, 1, sim.aircraft.g_limit]) {
    ctx.strokeStyle =
      Math.abs(g) === sim.aircraft.g_limit ? "#bc796148" : "#34434c";
    ctx.lineWidth = 1;
    ctx.setLineDash(Math.abs(g) === sim.aircraft.g_limit ? [4, 5] : []);
    ctx.beginPath();
    ctx.moveTo(left, y(g));
    ctx.lineTo(right, y(g));
    ctx.stroke();
    ctx.fillStyle = "#9dabb9";
    ctx.textAlign = "right";
    if (g !== 0) ctx.fillText(`${g > 0 ? "+" : ""}${g}`, left - 8, y(g));
  }
  ctx.setLineDash([]);
  for (let i = 0; i <= 4; i++) {
    const t = (sim.duration_s * i) / 4;
    ctx.textAlign = "center";
    ctx.fillStyle = "#9dabb9";
    ctx.fillText(`${Number(t.toFixed(2))}s`, x(t), height - 10);
  }
  ctx.strokeStyle = "#6ddad5";
  ctx.lineWidth = 2;
  ctx.beginPath();
  // Preserve short peaks even when several flight states share one pixel.
  for (const f of sim.frames) ctx.lineTo(x(f.t_s), y(f.gz));
  ctx.stroke();
  ctx.lineTo(right, y(0));
  ctx.lineTo(left, y(0));
  ctx.closePath();
  ctx.fillStyle = "#6ddad51f";
  ctx.fill();
  const result = sim.physiology.result;
  if (result) {
    // The native values are infrequent snapshots and transition rows.
    // Joining them with lines would imply a second continuous G profile.
    ctx.fillStyle = "#ffca7b";
    result.data["Time(s)"].forEach((t, i) => {
      ctx.beginPath();
      ctx.arc(x(t), y(result.data.G[i]), 2.5, 0, 2 * Math.PI);
      ctx.fill();
    });
  }
  const current = sampleFlight(sim.frames, time);
  if (current) {
    ctx.beginPath();
    ctx.arc(x(time), y(current.gz), 4, 0, 2 * Math.PI);
    ctx.fillStyle = "#fff";
    ctx.fill();
  }
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x(time), top);
  ctx.lineTo(x(time), bottom);
  ctx.stroke();
  ctx.restore();
}
