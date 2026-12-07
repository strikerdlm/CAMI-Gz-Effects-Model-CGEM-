import { exportFramePlan } from "./timeline";
import type { FlightSimulationResponse } from "./types";

export type ReceiptSimulation = Pick<
  FlightSimulationResponse,
  "scenario" | "status"
> & {
  provenance: Pick<
    FlightSimulationResponse["provenance"],
    "model_version" | "parameter_sha256" | "trace_sha256"
  >;
  physiology: Pick<
    FlightSimulationResponse["physiology"],
    "status" | "binary_sha256"
  >;
};

export interface ReceiptClip {
  start: number;
  end: number;
  rate: number;
}

/** A local record of one encode. The trace digest is not a renderer-input digest. */
export async function buildExportReceipt(
  video: Blob,
  simulation: ReceiptSimulation,
  { start, end, rate }: ReceiptClip,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const plan = exportFramePlan(start, end, rate);
  const digest = globalThis.crypto?.subtle;
  if (!digest) {
    throw new Error(
      "SHA-256 is unavailable here. Turn off the receipt to export MP4 only.",
    );
  }

  const bytes = await video.arrayBuffer();
  signal.throwIfAborted();
  const sha256 = Array.from(
    new Uint8Array(await digest.digest("SHA-256", bytes)),
  )
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  signal.throwIfAborted();

  const last = plan.simulationTime(plan.frameCount - 1);
  return {
    schema: "cgem-extra300l-export-receipt/v1",
    scope: "educational simulation; not flight-test or operational validation",
    video: { mime_type: "video/mp4", bytes: video.size, sha256 },
    clip: {
      requested_start_s: start,
      requested_end_exclusive_s: end,
      playback_rate: rate,
      fps: 30,
      planned_frame_count: plan.frameCount,
      planned_video_duration_s: plan.duration_s,
      first_sample_s: plan.simulationTime(0),
      last_sample_s: last,
      includes_requested_end: last >= end,
    },
    simulation: {
      scenario: simulation.scenario,
      status: simulation.status,
      model_version: simulation.provenance.model_version,
      parameters_sha256: simulation.provenance.parameter_sha256,
      rounded_ms_signed_gz_trace_sha256: simulation.provenance.trace_sha256,
      native_cgem_binary_sha256: simulation.physiology.binary_sha256,
      physiology_status: simulation.physiology.status,
    },
  };
}
