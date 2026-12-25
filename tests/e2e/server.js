// Builds the app into .e2e/dist and serves it for the browser tests.
// E2E_REUSE_BUILD=1 skips the build when one is already there.
import { existsSync } from "node:fs";
import path from "node:path";
import { projectRoot, runViteBuild } from "../../scripts/report-bundle.mjs";
import { startDistServer } from "../../scripts/serve-dist.mjs";
import { E2E_DIST } from "./helpers.js";

const outDir = path.join(projectRoot, E2E_DIST);

if (!process.env.E2E_REUSE_BUILD || !existsSync(path.join(outDir, "index.html"))) {
  const status = runViteBuild(outDir, ["--emptyOutDir", "--logLevel", "warn"]);

  if (status !== 0) {
    process.exit(status);
  }
}

await startDistServer({ dir: outDir, port: Number(process.argv[2]) });
