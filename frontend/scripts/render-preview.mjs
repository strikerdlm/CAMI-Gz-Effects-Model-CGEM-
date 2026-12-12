// Run from frontend/ with the local API and Vite active. This is a pre-rendered
// introduction to the steep turn, independent of the catalog selection.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const output = await mkdtemp(join(tmpdir(), "cgem-preview-"));
const browser = await chromium.launch({
  executablePath: process.env.CGEM_CHROME_PATH,
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
try {
  const page = await browser.newPage();
  // A real same-origin document without Vite hot reloading during capture.
  await page.goto("http://127.0.0.1:5173/src/main.tsx?raw");
  const request = await page.evaluate(async () => {
    const { initialConfiguration } =
      await import("/src/features/flight/lessonData.ts");
    return initialConfiguration();
  });
  const response = await page.request.post(
    "http://127.0.0.1:8000/simulate-flight",
    { data: request },
  );
  if (!response.ok()) throw Error(await response.text());
  const trace = await page.evaluate(
    async (simulation) => {
      const { FlightScene } = await import("/src/features/flight/scene.ts");
      const canvas = document.createElement("canvas");
      const scene = new FlightScene(canvas);
      await scene.ready;
      scene.setSimulation(simulation);
      scene.resize(1200, 500, 1);
      window.previewFrame = (t) => {
        scene.render(t, {
          view: "chase",
          showTrail: false,
          showForces: false,
          baroHpa: 1013.25,
        });
        return canvas.toDataURL("image/png").split(",")[1];
      };
      return simulation.provenance.trace_sha256;
    },
    await response.json(),
  );
  console.log("Steep turn · signed Gz trace", trace);
  for (let i = 0; i < 150; i++) {
    const png = await page.evaluate(
      (t) => window.previewFrame(t),
      1.5 + i / 30,
    );
    await writeFile(join(output, i + ".png"), Buffer.from(png, "base64"));
  }
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    "-i",
    join(output, "0.png"),
    "-quality",
    "94",
    "public/steep-turn.webp",
  ]);
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    "-framerate",
    "30",
    "-i",
    join(output, "%d.png"),
    "-an",
    "-c:v",
    "libvpx-vp9",
    "-row-mt",
    "1",
    "-crf",
    "26",
    "-b:v",
    "0",
    "-pix_fmt",
    "yuv420p",
    "public/steep-turn.webm",
  ]);
} finally {
  await browser.close();
  await rm(output, { recursive: true, force: true });
}
