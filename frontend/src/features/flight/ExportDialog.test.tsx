import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FlightSimulationResponse } from "./types";
import { ExportDialog } from "./ExportDialog";

const mocks = vi.hoisted(() => ({
  canExportMp4: vi.fn(),
  exportMp4: vi.fn(),
  buildExportReceipt: vi.fn(),
}));
vi.mock("./video", () => ({
  canExportMp4: mocks.canExportMp4,
  exportMp4: mocks.exportMp4,
}));
vi.mock("./exportReceipt", () => ({
  buildExportReceipt: mocks.buildExportReceipt,
}));

const sim = { scenario: "loop", duration_s: 4 } as FlightSimulationResponse;
const url = URL;
let clicks: string[];
const showModal = Object.getOwnPropertyDescriptor(
  HTMLDialogElement.prototype,
  "showModal",
);

beforeEach(() => {
  vi.resetAllMocks();
  clicks = [];
  mocks.canExportMp4.mockResolvedValue(true);
  mocks.exportMp4.mockResolvedValue(new Blob(["video"], { type: "video/mp4" }));
  mocks.buildExportReceipt.mockResolvedValue({ schema: "test-receipt" });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  vi.stubGlobal(
    "URL",
    Object.assign(class extends url {}, {
      createObjectURL: vi.fn(() => "blob:test"),
      revokeObjectURL: vi.fn(),
    }),
  );
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    clicks.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (showModal)
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", showModal);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  vi.unstubAllGlobals();
});

async function setup() {
  render(
    <ExportDialog
      simulation={sim}
      options={{
        view: "chase",
        showForces: false,
        showTrail: false,
        baroHpa: 1013,
      }}
      rate={2}
      subject={1}
      agsm={0}
      onClose={() => {}}
    />,
  );
  const button = screen.getByRole("button", {
    name: "Render MP4",
  }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  return button;
}

describe("ExportDialog download handoff", () => {
  it("keeps MP4-only default and sends JSON only on its explicit click", async () => {
    const button = await setup();
    fireEvent.click(button);
    await waitFor(() => expect(clicks).toHaveLength(1));
    expect(mocks.buildExportReceipt).not.toHaveBeenCalled();
    await screen.findByText(/Video ready/);
    fireEvent.click(
      screen.getByRole("checkbox", { name: /provenance receipt/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Render MP4" }));
    const receipt = await screen.findByRole("button", {
      name: /Download receipt/,
    });
    expect(clicks).toHaveLength(2);
    fireEvent.click(receipt);
    expect(clicks.at(-1)).toBe(clicks[1].replace(/\.mp4$/, ".receipt.json"));
  });

  it("cancelling while the receipt is being built prevents either download", async () => {
    let resolve!: (value: object) => void;
    mocks.buildExportReceipt.mockReturnValueOnce(
      new Promise((ok) => {
        resolve = ok;
      }),
    );
    const button = await setup();
    fireEvent.click(
      screen.getByRole("checkbox", { name: /provenance receipt/ }),
    );
    fireEvent.click(button);
    await waitFor(() =>
      expect(mocks.buildExportReceipt).toHaveBeenCalledTimes(1),
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel export" }));
    resolve({ schema: "test-receipt" });
    await screen.findByText("Export cancelled. The lesson is unchanged.");
    expect(clicks).toEqual([]);
    expect(
      screen.queryByRole("button", { name: /Download receipt/ }),
    ).toBeNull();
  });

  it("hashing failure produces no download and MP4-only remains available", async () => {
    mocks.buildExportReceipt.mockRejectedValueOnce(
      new Error("Turn off the receipt to export MP4 only."),
    );
    const button = await setup();
    const option = screen.getByRole("checkbox", { name: /provenance receipt/ });
    fireEvent.click(option);
    fireEvent.click(button);
    await screen.findByText(/MP4 only/);
    expect(clicks).toEqual([]);
    fireEvent.click(option);
    fireEvent.click(screen.getByRole("button", { name: "Render MP4" }));
    await waitFor(() => expect(clicks).toHaveLength(1));
  });
});
