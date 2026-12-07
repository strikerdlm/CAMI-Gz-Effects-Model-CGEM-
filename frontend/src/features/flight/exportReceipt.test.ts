// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { buildExportReceipt, type ReceiptSimulation } from "./exportReceipt";

const simulation = {
  scenario: "loop",
  status: "complete",
  provenance: {
    model_version: "fixture",
    parameter_sha256: "a".repeat(64),
    trace_sha256: "b".repeat(64),
  },
  physiology: { status: "available", binary_sha256: "c".repeat(64) },
  private_note: "unexported fixture field",
} satisfies ReceiptSimulation & { private_note: string };

const clip = { start: 10, end: 14, rate: 2 };
const video = () => new Blob(["abc"], { type: "video/mp4" });
const signal = () => new AbortController().signal;

describe("CGEM local MP4 provenance receipt", () => {
  it("fingerprints the exact MP4 bytes and records the actual planner", async () => {
    const receipt = await buildExportReceipt(
      video(),
      simulation,
      clip,
      signal(),
    );
    expect(receipt.video).toEqual({
      mime_type: "video/mp4",
      bytes: 3,
      sha256:
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    });
    const changed = await buildExportReceipt(
      new Blob(["abd"]),
      simulation,
      clip,
      signal(),
    );
    expect(changed.video.sha256).not.toBe(receipt.video.sha256);
    expect(receipt.clip).toMatchObject({
      requested_start_s: 10,
      requested_end_exclusive_s: 14,
      playback_rate: 2,
      fps: 30,
      planned_frame_count: 60,
      planned_video_duration_s: 2,
      first_sample_s: 10,
      includes_requested_end: false,
    });
    expect(receipt.clip.last_sample_s).toBeCloseTo(13.933333333333334);
    expect(receipt.simulation).toEqual({
      scenario: "loop",
      status: "complete",
      model_version: "fixture",
      parameters_sha256: "a".repeat(64),
      rounded_ms_signed_gz_trace_sha256: "b".repeat(64),
      native_cgem_binary_sha256: "c".repeat(64),
      physiology_status: "available",
    });
    expect(JSON.stringify(receipt)).not.toContain("unexported fixture field");
  });

  it("distinguishes requested decimal bounds from the legacy plan and keeps a true partial frame", async () => {
    const r = await buildExportReceipt(
      video(),
      simulation,
      { start: 0.2, end: 0.8, rate: 2 },
      signal(),
    );
    // Preserve and disclose the current renderer's floating-point edge here.
    expect(r.clip).toMatchObject({
      requested_end_exclusive_s: 0.8,
      planned_frame_count: 10,
      last_sample_s: 0.8,
      includes_requested_end: true,
    });
    const partial = await buildExportReceipt(
      video(),
      simulation,
      { start: 0, end: 4.01, rate: 2 },
      signal(),
    );
    expect(partial.clip).toMatchObject({
      planned_frame_count: 61,
      includes_requested_end: false,
    });
  });

  it("preserves a stopped run and unavailable native physiology", async () => {
    const r = await buildExportReceipt(
      video(),
      {
        ...simulation,
        status: "stopped",
        physiology: { status: "unavailable", binary_sha256: null },
      },
      clip,
      signal(),
    );
    expect(r.simulation).toMatchObject({
      status: "stopped",
      physiology_status: "unavailable",
      native_cgem_binary_sha256: null,
    });
  });

  it("handles unsupported hashing and cancellation before or during receipt creation", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      buildExportReceipt(video(), simulation, clip, controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    const mid = new AbortController();
    const v = video();
    vi.spyOn(v, "arrayBuffer").mockImplementation(async () => {
      mid.abort();
      return new ArrayBuffer(3);
    });
    await expect(
      buildExportReceipt(v, simulation, clip, mid.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    vi.stubGlobal("crypto", {});
    try {
      await expect(
        buildExportReceipt(video(), simulation, clip, signal()),
      ).rejects.toThrow(/MP4 only/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
