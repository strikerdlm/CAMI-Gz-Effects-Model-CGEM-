import { expect, test } from "@playwright/test";
import turn from "./fixtures/turn.json" with { type: "json" };

test("browser replay, cockpit and paired pressure exports work offline", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/healthz", route => route.abort());
  await page.route("**/version", route => route.abort());
  await page.goto("/replay?lesson=loop");
  await page.getByLabel("Model", { exact: true }).selectOption("dynamic");
  await expect(page.getByText("FAA proxy").first()).toBeVisible();
  await page.getByText("3D cockpit · synchronized instruments").click();
  await expect(page.locator(".cg-cockpit canvas")).toBeVisible();
  await page.getByRole("button", { name: "Full panel" }).click();
  await page.getByLabel("Replay time in milliseconds").fill("21000");
  await expect(page.locator(".cg-player output")).toContainText("21.000 / 26.470 s");
  await expect(page.locator(".cg-plot svg").first()).toBeVisible();
  for (const name of ["SVG", "CSV"]) {
    const pending = page.waitForEvent("download");
    await page.getByText("Export " + name, { exact: true }).click();
    const file = await pending;
    const { readFile } = await import("node:fs/promises");
    const text = await readFile(await file.path(), "utf8");
    expect(text).toContain(name === "SVG" ? "FAA proxy" : "receipt_json");
  }
  await page.getByLabel("Model", { exact: true }).selectOption("measured");
  const series = (end: number) => JSON.stringify({heart_map_mmhg:{time_s:[0,26.47],values:[94,end]}});
  await page.getByLabel("Heart MAP recording", {exact:false}).fill(series(90));
  await page.getByLabel("Paired recording", {exact:false}).fill(series(120));
  await expect(page.getByText("Paired MAP").first()).toBeVisible();
  const pending = page.waitForEvent("download");
  await page.getByText("Export JSON", {exact:true}).click();
  const { readFile } = await import("node:fs/promises");
  const result = JSON.parse(await readFile(await (await pending).path(), "utf8"));
  expect(result.run.decision_eligible).toBe(false);
  expect(result.run.samples.at(-1).hlap_mmHg).toBe(90);
  expect(result.overlays.at(-1).run.samples.at(-1).hlap_mmHg).toBe(120);
  await page.setViewportSize({width:390,height:844});
  await expect.poll(() => page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBeTruthy();
  await page.getByRole("button",{name:"Compare six subjects"}).click();
  await page.getByRole("button",{name:"Run comparison"}).click();
  await expect(page.locator(".cg-setup tbody tr")).toHaveCount(6);
  expect(errors).toEqual([]);
});

test("flight lab passes the submitted trace to the dynamic comparator", async ({ page }) => {
  await page.route("**/simulate-flight", route => route.fulfill({json:turn}));
  await page.goto("/simulator");
  await expect(page.locator(".flight-lessons button")).toHaveCount(7);
  await page.getByRole("slider", {name:"Lesson time",exact:true}).press("End");
  await expect(page.getByText(/CGEM-Dynamic · research only/)).toContainText("MAP");
  await page.getByRole("link",{name:"Compare this flight in Replay"}).click();
  await expect(page.getByLabel("Model",{exact:true})).toHaveValue("dynamic");
  await expect(page.getByText(/Submitted flight/)).toContainText(turn.provenance.trace_sha256.slice(0,16));
  await expect(page.locator(".cg-player output")).toContainText(turn.duration_s.toFixed(3));
  const pending = page.waitForEvent("download");
  await page.getByText("Export JSON", {exact:true}).click();
  const { readFile } = await import("node:fs/promises");
  const receipt = JSON.parse(await readFile(await (await pending).path(), "utf8"));
  expect(receipt.flight.trace_sha256).toBe(turn.provenance.trace_sha256);
  expect(receipt.input.trace.gz).toEqual(turn.frames.map(f => f.gz));
  expect(receipt.input.trace.time_s).toEqual(turn.frames.map(f => f.t_s));
  expect(receipt.run.decision_eligible).toBe(false);
});

test("RF-018 preserves off-grid source MAP markers independently of replay samples", async ({ page }) => {
  await page.goto("/replay");
  await page.getByLabel("Maneuver", { exact: true }).selectOption("trace");
  await page.getByRole("textbox").fill("time_s,gz\n0,1\n0.04,1");
  await page.getByLabel("Model", { exact: true }).selectOption("measured");
  const signal = (times: number[], values: number[]) =>
    JSON.stringify({ heart_map_mmhg: { time_s: times, values, max_gap_s: 0.04 } });
  await page.getByLabel("Heart MAP recording", { exact: false }).fill(
    signal([0, 0.015, 0.0174, 0.019, 0.04], [94, 94, 135, 94, 94]));
  await page.getByLabel("Paired recording", { exact: false }).fill(
    signal([0, 0.01, 0.0112, 0.012, 0.04], [96, 96, 173, 96, 96]));
  const plot = page.locator(".cg-plot");
  const legend = page.locator(".cg-data > .cg-legend");
  await expect(legend).toContainText("Supplied primary MAP · circle");
  await expect(legend).toContainText("Supplied paired MAP · diamond");
  await page.getByLabel("Replay time in milliseconds").fill("17");
  await expect(page.locator(".cg-player output")).toContainText("0.020 / 0.040 s");
  await expect(legend).toContainText("Heart MAP replay · sampled · 94.00");
  await expect(plot.locator("svg text").filter({ hasText: /^200$/ })).toBeVisible();

  const primary = plot.locator('svg path[fill="#25ceec"][stroke="#030f20"]');
  const paired = plot.locator('svg path[fill="#8ace75"][stroke="#030f20"]');
  await expect(primary).toHaveCount(5);
  await expect(paired).toHaveCount(5);
  await primary.nth(2).hover();
  await expect(plot.getByText(/0\.0174 s · 135 mmHg/)).toBeVisible();
  await paired.nth(2).hover();
  await expect(plot.getByText(/0\.0112 s · 173 mmHg/)).toBeVisible();
  await expect(page.locator(".cg-player output")).toContainText("0.020 / 0.040 s");


  const exportText = async (format: string) => {
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export " + format, exact: true }).click();
    const { readFile } = await import("node:fs/promises");
    return readFile(await (await pending).path(), "utf8");
  };
  const svg = await exportText("SVG");
  expect(svg).toContain("Supplied primary MAP · circle");
  expect(svg).toContain("Supplied paired MAP · diamond");
  expect(svg).toMatch(/>200<\/text>/);
  const csv = await exportText("CSV");
  const rows = csv.split(/\r?\n/);
  expect(rows.filter(row => row.startsWith("measured,")).map(row => Number(row.split(",")[3])))
    .toEqual([94, 94, 94]);
  expect(csv).toContain("Paired MAP,20,1,96,");
  const result = JSON.parse(await exportText("JSON"));
  expect(result.run.decision_eligible).toBe(false);
  expect(result.input.research.heart_map_mmhg.time_s).toContain(0.0174);
  expect(result.overlays.at(-1).run.input.research.heart_map_mmhg.time_s).toContain(0.0112);

  await page.getByLabel("Plot channel").selectOption("perfusion");
  await expect(legend).toContainText("Modeled from supplied MAP");
  await expect(legend).not.toContainText("Supplied primary MAP · circle");
  expect(await exportText("SVG")).not.toContain("Supplied paired MAP · diamond");
});
