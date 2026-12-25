import { readdirSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Runs every scripts/verify-*.mjs, several at a time. The scripts are
// independent: in-memory storage, their own temp directories and port 0. The
// ones that build the app take turns: Vite allows one build per project.
//   npm test                    every script
//   npm test -- sync server     only the scripts whose name holds one of the words
const dir = path.dirname(fileURLToPath(import.meta.url));
const filters = process.argv.slice(2);
const files = readdirSync(dir)
  .filter((name) => /^verify-.*\.mjs$/.test(name))
  .filter((name) => !filters.length || filters.some((word) => name.includes(word)))
  .sort();

if (!files.length) {
  console.error(`No verification script matches: ${filters.join(", ")}`);
  process.exit(1);
}

const workers = Math.max(1, Math.min(8, availableParallelism() - 2, files.length));
const buildsApp = (name) => readFileSync(path.join(dir, name), "utf8").includes("runViteBuild(");
const buildQueue = files.filter(buildsApp);
const queue = files.filter((name) => !buildQueue.includes(name));
const failed = [];

function runScript(file) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(dir, file)], { stdio: ["ignore", "pipe", "pipe"] });
    const output = [];
    const finish = (code) => {
      // One write per script, so the output of parallel scripts never mixes.
      process.stdout.write(`${Buffer.concat(output).toString("utf8")}${code === 0 ? "ok  " : "FAIL"} ${file}\n`);

      if (code !== 0) {
        failed.push(file);
      }

      resolve();
    };

    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => output.push(chunk));
    child.on("error", (error) => {
      output.push(Buffer.from(`${error.message}\n`));
      finish(1);
    });
    child.on("close", finish);
  });
}

async function runQueue(...queues) {
  for (const scripts of queues) {
    while (scripts.length) {
      await runScript(scripts.shift());
    }
  }
}

await Promise.all(
  Array.from({ length: workers }, (_, index) => (index === 0 ? runQueue(buildQueue, queue) : runQueue(queue))),
);

console.log(`\n${files.length - failed.length}/${files.length} verification scripts passed`);

if (failed.length) {
  console.log(`Failed: ${failed.sort().join(", ")}`);
}

process.exit(failed.length ? 1 : 0);
