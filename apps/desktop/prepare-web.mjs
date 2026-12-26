import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(desktopDir, "../..");
const webDist = path.join(repoRoot, "apps", "web", "dist");
const targetDist = path.join(desktopDir, "web-dist");

console.log("Building STAN Desktop web bundle...");
execSync("pnpm --filter meshtastic-web build", {
  cwd: repoRoot,
  stdio: "inherit",
  env: {
    ...process.env,
    VITE_BASE_PATH: "/",
  },
});

fs.rmSync(targetDist, { recursive: true, force: true });
fs.cpSync(webDist, targetDist, { recursive: true });
console.log("Copied web bundle to apps/desktop/web-dist");
