// Runs when a portal installs this package through `file:../../packages/portal-server`
// (npm runs the linked package's `prepare` on `npm install` and `npm ci`, but does
// not install its devDependencies). Install them once, then emit dist/ with tsc.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
function run(args) {
  const result = spawnSync(npm, args, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, npm_config_ignore_scripts: "true" },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (!existsSync(join(root, "node_modules", "typescript", "bin", "tsc")))
  run(["ci", "--no-audit", "--no-fund"]);
run(["run", "build"]);
