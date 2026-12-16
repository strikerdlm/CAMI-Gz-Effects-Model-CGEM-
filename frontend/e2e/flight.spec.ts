import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import turn from "./fixtures/turn.json" with { type: "json" };
import loop from "./fixtures/loop.json" with { type: "json" };

async function mockFlight(page: Page) {
  await page.route("**/simulate-flight", async (route) => {
    const request = route.request().postDataJSON() as { scenario: string };
    await route.fulfill({ json: request.scenario === "loop" ? loop : turn });
  });
}
test("play, seek, cameras and setup use one lesson state", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockFlight(page);
  await page.clock.install();
  await page.goto("/simulator");
  await expect(
    page.getByRole("heading", {
      name: "Extra 300L flight lab",
    }),
  ).toBeVisible();
  await expect(page.locator(".flight-scene")).toBeVisible();
  await expect(page.locator(".flight-scene-error")).toHaveCount(0);
  // Drive animation frames explicitly so a slow worker cannot finish the
  // lesson between observing the timestamp and clicking Pause.
  const beforePlayback = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(beforePlayback + 5_000);
  const play = page.getByRole("button", { name: "Play lesson", exact: true });
  const pause = page.getByRole("button", { name: "Pause lesson", exact: true });
  const timestamp = page.locator(".flight-time strong");
  const seconds = async () => Number(await timestamp.textContent());

  await play.click();
  await expect(pause).toBeVisible();
  await page.clock.runFor(320);
  await expect.poll(seconds).toBeGreaterThan(0.2);

  await pause.click();
  await expect(play).toBeVisible();
  const held = await timestamp.innerText();
  expect(Number(held)).toBeGreaterThan(0.2);
  expect(Number(held)).toBeLessThan(turn.duration_s);
  const cockpit = page.getByRole("button", { name: "Cockpit", exact: true });
  await cockpit.click();
  await expect(cockpit).toHaveAttribute("aria-pressed", "true");
  await page.clock.runFor(1_000);
  await expect(timestamp).toHaveText(held);

  await play.click();
  await expect(pause).toBeVisible();
  await expect(timestamp).toHaveText(held);
  await page.clock.runFor(320);
  await expect.poll(seconds).toBeGreaterThan(Number(held) + 0.2);
  expect(await seconds()).toBeLessThan(Number(held) + 0.36);
  await pause.click();
  await expect(play).toBeVisible();
  await page.clock.resume();
  await page
    .getByRole("slider", { name: "Lesson time", exact: true })
    .press("End");
  await expect(page.locator(".flight-time strong")).toHaveText(
    turn.duration_s.toFixed(2),
  );
  await page.getByRole("button", { name: "Restart lesson" }).click();
  await expect(page.locator(".flight-time strong")).toHaveText("0.00");
  await expect(page.locator(".flight-physiology-values")).toContainText("—");
  for (const name of ["Orbit", "Split", "Chase"])
    await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "Forces", exact: true }).click();
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await page.getByLabel("Entry IAS · kt", { exact: true }).fill("135");
  await expect(page.locator(".flight-scene")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Export video" }),
  ).toBeDisabled();
  const request = page.waitForRequest("**/simulate-flight");
  await page
    .getByRole("button", { name: "Generate lesson", exact: true })
    .first()
    .click();
  expect((await request).postDataJSON().entry_ias_kts).toBe(135);
  await expect(page.locator(".flight-scene")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a slow superseded request cannot replace the latest lesson", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/simulate-flight", async (route) => {
    const body = route.request().postDataJSON() as { scenario: string };
    requests++;
    if (body.scenario === "coordinated_turn")
      await new Promise((resolve) => setTimeout(resolve, 500));
    await route
      .fulfill({ json: body.scenario === "loop" ? loop : turn })
      .catch(() => undefined);
  });
  await page.goto("/simulator");
  await expect.poll(() => requests).toBeGreaterThan(0);
  await page.getByRole("button", { name: /Inside loop/ }).click();
  await expect(page.locator(".flight-time")).toContainText(
    loop.duration_s.toFixed(2),
  );
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await expect(page.getByLabel("Entry IAS · kt", { exact: true })).toHaveValue(
    "180",
  );
});

test("errors and unavailable physiology have explicit states", async ({
  page,
}) => {
  await page.route("**/simulate-flight", (route) =>
    route.fulfill({
      status: 422,
      json: { detail: "Entry speed is outside the maneuver envelope." },
    }),
  );
  await page.goto("/simulator");
  await expect(
    page.getByText("Entry speed is outside the maneuver envelope."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Export video" }),
  ).toBeDisabled();
  await page.unroute("**/simulate-flight");
  await page.route("**/simulate-flight", (route) =>
    route.fulfill({
      json: {
        ...turn,
        physiology: {
          status: "unavailable",
          result: null,
          reason: "CGEM binary unavailable.",
          binary_sha256: null,
        },
      },
    }),
  );
  await page
    .getByRole("button", { name: "Generate lesson", exact: true })
    .click();
  await expect(page.locator(".flight-scene")).toBeVisible();
  await expect(
    page.getByText("CGEM binary unavailable.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".flight-physiology-values")).toHaveCount(0);
});

test("mobile is usable and legacy traces never invent aircraft attitude", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockFlight(page);
  await page.goto("/simulator");
  await expect(page.locator(".flight-scene")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Setup", exact: true }).click();
  await expect(page.getByLabel("Aircraft loading")).toBeVisible();
  await page.getByRole("button", { name: "Close setup" }).click();
  await page
    .getByRole("link", { name: "Open the full G-trace lesson library" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Maneuver exposure lessons" }),
  ).toBeVisible();
  await expect(page.locator(".flight-scene")).toHaveCount(0);
  await expect(
    page.getByText(/This catalog trace does not define aircraft attitude/),
  ).toBeVisible();
  await expect(page.getByText("ATTITUDE · VISUAL PROXY")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("video interval validation and cancellation preserve the viewer", async ({
  page,
}) => {
  await mockFlight(page);
  await page.goto("/simulator");
  await page.getByRole("button", { name: "Export video" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Start · simulation seconds").fill("8");
  await dialog.getByLabel("End · simulation seconds").fill("2");
  await expect(
    dialog.getByRole("button", { name: "Render MP4" }),
  ).toBeDisabled();
  await dialog.getByLabel("Start · simulation seconds").fill("0");
  await dialog
    .getByLabel("End · simulation seconds")
    .fill(String(turn.duration_s));
  // CI Chromium may lack a licensed H.264 encoder; unsupported capability is a tested UI state.
  await expect
    .poll(
      async () =>
        await dialog.getByText("Checking H.264 encoding support…").count(),
      { timeout: 20_000 },
    )
    .toBe(0);
  if (await dialog.getByRole("button", { name: "Render MP4" }).isEnabled()) {
    await dialog.getByRole("button", { name: "Render MP4" }).click();
    await expect
      .poll(
        async () =>
          Number(await dialog.getByRole("progressbar").getAttribute("value")),
        { timeout: 30_000 },
      )
      .toBeGreaterThan(0);
    await dialog.getByRole("button", { name: "Cancel export" }).click();
    await expect(
      dialog.getByText("Export cancelled. The lesson is unchanged."),
    ).toBeVisible();
  } else
    await expect(
      dialog.getByText(/H.264 encoding at 1080p is unavailable/),
    ).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".flight-time strong")).toHaveText("0.00");
  await expect(page.locator(".flight-scene-error")).toHaveCount(0);
});

test("aircraft loading preserves a seek and recovers after an asset failure", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockFlight(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/models/Extra-300-r03.glb", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/simulator");
  await expect(page.locator(".flight-scene-status")).toBeVisible();
  await page
    .getByRole("slider", { name: "Lesson time", exact: true })
    .press("End");
  release();
  await expect(page.locator("canvas.flight-scene")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(page.locator(".flight-time strong")).toHaveText(
    turn.duration_s.toFixed(2),
  );
  for (const name of ["Chase", "Cockpit", "Split", "Orbit"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.locator(".flight-scene-error")).toHaveCount(0);
  }
  await page.unroute("**/models/Extra-300-r03.glb");
  await page.route("**/models/Extra-300-r03.glb", (route) =>
    route.fulfill({ status: 503, body: "Unavailable" }),
  );
  await page.reload();
  await expect(page.getByRole("alert")).toContainText(
    "Extra 300 model could not load",
  );
  await page.unroute("**/models/Extra-300-r03.glb");
  await page.reload();
  await expect(page.locator("canvas.flight-scene")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(page.locator(".flight-scene-error")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("navigation during aircraft loading releases the retired view", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockFlight(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let completed!: () => void;
  const responseSent = new Promise<void>((resolve) => {
    completed = resolve;
  });
  await page.route("**/models/Extra-300-r03.glb", async (route) => {
    const response = await route.fetch();
    await gate;
    await route.fulfill({ response });
    completed();
  });
  await page.goto("/simulator");
  await expect(page.locator(".flight-scene-status")).toBeVisible();
  await page
    .getByRole("link", { name: "Open the full G-trace lesson library" })
    .click();
  await expect(page.locator("canvas.flight-scene")).toHaveCount(0);
  release();
  await responseSent;
  await page.unroute("**/models/Extra-300-r03.glb");
  await page.getByRole("link", { name: /Open Extra 300L simulation/ }).click();
  await expect(page.locator("canvas.flight-scene")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(page.locator(".flight-scene-error")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("MP4 and optional receipt share an exact decimal frame plan and preserve cancellation", async ({
  page,
}, testInfo) => {
  await mockFlight(page);
  await page.goto("/simulator");
  await expect(page.locator("canvas.flight-scene")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await page.getByLabel("Playback speed").selectOption("2");
  await page.getByRole("button", { name: "Export video" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Start.*simulation seconds/).fill("0.20");
  await dialog.getByLabel(/End.*simulation seconds/).fill("0.80");
  await expect(dialog.getByText(/2× playback · 0\.30 s video/)).toBeVisible();
  await expect(
    dialog.getByText("Checking H.264 encoding support…"),
  ).toHaveCount(0, { timeout: 20_000 });
  const render = dialog.getByRole("button", { name: "Render MP4" });
  if (process.env.CGEM_REQUIRE_H264) await expect(render).toBeEnabled();
  if (!(await render.isEnabled())) {
    await expect(
      dialog.getByText(/H.264 encoding at 1080p is unavailable/),
    ).toBeVisible();
    return;
  }
  await dialog.getByRole("checkbox", { name: /provenance receipt/ }).check();
  let downloadCount = 0;
  page.on("download", () => {
    downloadCount += 1;
  });
  const receiptButton = dialog.getByRole("button", {
    name: /Download receipt/,
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let completed!: () => void;
  const responseSent = new Promise<void>((resolve) => {
    completed = resolve;
  });
  await page.route("**/models/Extra-300-r03.glb", async (route) => {
    await gate;
    await route.continue();
    completed();
  });
  const requested = page.waitForRequest("**/models/Extra-300-r03.glb");
  await render.click();
  await requested;
  await expect(dialog.getByRole("progressbar")).toHaveAttribute("value", "0");
  await dialog.getByRole("button", { name: "Cancel export" }).click();
  await expect(
    dialog.getByText("Export cancelled. The lesson is unchanged."),
  ).toBeVisible();
  release();
  await responseSent;
  await page.unroute("**/models/Extra-300-r03.glb");
  expect(downloadCount).toBe(0);
  await expect(receiptButton).toHaveCount(0);
  const download = page.waitForEvent("download");
  await render.click();
  const video = await download;
  expect(await video.failure()).toBeNull();
  await expect(dialog.getByText(/Video ready/)).toBeVisible();
  const sidecarDownload = page.waitForEvent("download");
  await receiptButton.click();
  const sidecar = await sidecarDownload;
  expect(sidecar.suggestedFilename()).toBe(
    video.suggestedFilename().replace(/\.mp4$/, ".receipt.json"),
  );
  const videoPath = await video.path();
  const videoBytes = await readFile(videoPath);
  if (process.env.CGEM_REQUIRE_H264)
    await video.saveAs(testInfo.outputPath("rf012-decimal.mp4"));
  const receipt = JSON.parse(await readFile(await sidecar.path(), "utf8"));
  expect(receipt.video).toEqual({
    mime_type: "video/mp4",
    bytes: videoBytes.length,
    sha256: createHash("sha256").update(videoBytes).digest("hex"),
  });
  expect(receipt.clip).toMatchObject({
    requested_start_s: 0.2,
    requested_end_exclusive_s: 0.8,
    playback_rate: 2,
    planned_frame_count: 9,
    planned_video_duration_s: 0.3,
    includes_requested_end: false,
  });
  expect(receipt.clip.last_sample_s).toBeCloseTo(0.7333333333333333, 14);
  expect(receipt.simulation.rounded_ms_signed_gz_trace_sha256).toBe(
    turn.provenance.trace_sha256,
  );
  expect(downloadCount).toBe(2);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator(".flight-time strong")).toHaveText("0.00");
  await expect(page.locator(".flight-scene-error")).toHaveCount(0);
});

test("cockpit vision follows exact independent native transitions when seeking", async ({
  page,
}) => {
  // Synthetic counter sequence with a G-LOC before blackout and recurrent visual loss.
  const lesson = structuredClone(turn);
  const result = lesson.physiology.result;
  Object.assign(result.data, {
    "Time(s)": [0.999, 1.137, 1.231, 1.504, 1.784, 1.916, 2.223],
    Greyout: [0, 0, 1, 1, 1, 2, 1],
    Blackout: [0, 0, 0, 1, 2, 2, 2],
    Conscious: [0, 1, 1, 1, 2, 2, 2],
  });
  await page.route("**/simulate-flight", (route) =>
    route.fulfill({ json: lesson }),
  );
  await page.goto("/simulator");
  const canvas = page.locator("canvas.flight-scene");
  await expect(canvas).toHaveAttribute("aria-busy", "false");
  await page.getByRole("button", { name: "Cockpit", exact: true }).click();
  const cue = page.getByRole("button", { name: "Vision cue", exact: true });
  await expect(cue).toHaveAttribute("aria-pressed", "false");
  await cue.click();
  await page.getByRole("button", { name: /G-LOC · loss/ }).click();
  await expect(page.locator(".flight-cue-label")).toContainText(
    "Baseline vision",
  );
  await expect(page.locator(".flight-loc-label")).toContainText("G-LOC");
  await page.getByRole("button", { name: /Blackout · loss/ }).click();
  await expect(page.getByRole("slider", { name: "Lesson time" })).toHaveValue(
    "1.504",
  );
  await expect(page.locator(".flight-cue-label")).toContainText("Blackout");
  // Read the center of the actual WebGL output, not the text overlay.
  const center = () =>
    canvas.evaluate((el) => {
      const c = el as HTMLCanvasElement;
      const gl = c.getContext("webgl2")!;
      const pixel = new Uint8Array(4);
      gl.readPixels(
        c.width >> 1,
        c.height >> 1,
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixel,
      );
      return pixel[0] + pixel[1] + pixel[2];
    });
  await expect.poll(center).toBe(0);
  await page.getByRole("button", { name: /Greyout · recovered/ }).click();
  await expect.poll(center).toBeGreaterThan(0);
  await expect(page.locator(".flight-cue-label")).toContainText(
    "Vision recovered",
  );
  await page.getByRole("button", { name: /Greyout · loss · 2.223/ }).click();
  await expect(page.locator(".flight-cue-label")).toContainText(
    "Peripheral loss",
  );
  await page.getByRole("button", { name: /Greyout · loss · 1.231/ }).click();
  await expect(page.getByRole("slider", { name: "Lesson time" })).toHaveValue(
    "1.231",
  );
  await page.getByRole("button", { name: "Chase", exact: true }).click();
  await expect(page.locator(".flight-cue-label")).toHaveCount(0);
  await expect(page.locator(".flight-scene-error")).toHaveCount(0);
});

test("overview preview plays locally and the vision demo uses returned event times", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/simulate-flight", (route) => {
    const body = route.request().postDataJSON();
    const lesson = structuredClone(turn);
    if (body.pilot.who_profile === 3) {
      Object.assign(lesson.physiology.result, { time_to_greyout_s: 4.137 });
      const d = lesson.physiology.result.data;
      d["Time(s)"][4] = 4.137;
      d.Greyout.fill(1, 4);
    }
    return route.fulfill({ json: lesson });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "G-effects in flight" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Preview steep turn" }).click();
  await expect
    .poll(() => page.locator("video").evaluate((el) => el.currentTime))
    .toBeGreaterThan(0);
  await expect(
    page.getByRole("link", { name: "View response" }),
  ).toHaveAttribute("href", "/dashboard?id=high_g_turn");
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page.getByRole("link", { name: "Flight lab", exact: true }).click();
  await expect(page.locator(".flight-seek")).toBeVisible();
  const request = page.waitForRequest("**/simulate-flight");
  await page.getByRole("button", { name: "Vision demo" }).click();
  expect((await request).postDataJSON()).toMatchObject({
    scenario: "coordinated_turn",
    intensity_g: 4,
    pilot: { who_profile: 3, agsm_effectiveness: 0 },
  });
  await expect(page.locator(".flight-seek")).toHaveValue("3.137");
  await expect(
    page.getByRole("button", { name: "Split", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Vision cue", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Playback speed")).toHaveValue("0.5");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
