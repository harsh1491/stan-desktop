import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const desktopDir = path.dirname(fileURLToPath(import.meta.url));
execSync("node ./prepare-web.mjs", { cwd: desktopDir, stdio: "inherit" });

const electronPkgDir = path.dirname(require.resolve("electron/package.json"));
const electronDist = path.join(electronPkgDir, "dist");

const builderPkgPath = require.resolve("electron-builder/package.json");
const builderPkg = JSON.parse(fs.readFileSync(builderPkgPath, "utf8"));
const builderBinRel =
  typeof builderPkg.bin === "string"
    ? builderPkg.bin
    : builderPkg.bin["electron-builder"];
const builderCli = path.resolve(path.dirname(builderPkgPath), builderBinRel);

const args = [builderCli, "--win", `--config.electronDist=${electronDist}`];

execFileSync(process.execPath, args, {
  cwd: desktopDir,
  stdio: "inherit",
  env: {
    ...process.env,
    CSC_IDENTITY_AUTO_DISCOVERY: "false",
  },
});