// Windows installations often have only python.exe. Preserve python3 on Unix.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

execFileSync(process.platform === "win32" ? "python" : "python3", ["scripts/export_maneuvers_json.py"], {
  cwd: fileURLToPath(new URL("../../", import.meta.url)),
  stdio: "inherit",
});
