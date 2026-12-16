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
