// على ويندوز قد يُفتح المشروع بحرف قرص صغير (c:\) فيحمّل vitest نسختين من نفسه ويفشل
// بـ"failed to find the runner"؛ نشغّله من المسار بحرف كبير.
import { spawnSync } from "node:child_process";
import path from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const cli = path.join(cwd, "node_modules", "vitest", "vitest.mjs");
const { status } = spawnSync(process.execPath, [cli, "run", ...process.argv.slice(2)], {
  cwd,
  stdio: "inherit",
});
process.exit(status ?? 1);
