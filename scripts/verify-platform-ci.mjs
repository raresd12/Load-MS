import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The GitHub checks: the right steps in order, pinned actions, no write access.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const workflow = read(".github/workflows/ci.yml");

assert.match(workflow, /\non:\n  pull_request:\n  push:\n    branches: \[main\]\n/);
assert.match(workflow, /\npermissions:\n  contents: read\n/);
assert.ok(!/\bwrite\b|pull_request_target|\$\{\{\s*secrets/.test(workflow), "no write access and no secrets");
assert.match(workflow, /cancel-in-progress: true/);

const actions = [...workflow.matchAll(/uses: (.+)/g)].map((match) => match[1]);
assert.equal(actions.length, 3);
for (const action of actions) {
  assert.match(action, /^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, `${action} is pinned to a full commit SHA`);
}

assert.deepEqual(
  [...workflow.matchAll(/- run: (.+)/g)].map((match) => match[1]),
  ["npm ci", "npm test", "npm run build", "npx playwright install --with-deps chromium webkit", "npm run test:e2e"],
);
assert.match(workflow, /if: failure\(\)\n\s+with:\n\s+name: [\w-]+\n\s+path: \.e2e\/report\//);

const nodeVersion = read("netlify.toml").match(/NODE_VERSION = "(\d+)"/)[1];
assert.ok(workflow.includes(`node-version: ${nodeVersion}\n`), "same Node version as Netlify");

const scripts = JSON.parse(read("package.json")).scripts;
assert.equal(scripts.test, "node scripts/run-verify.mjs", "npm test needs no browser");
assert.equal(scripts["test:e2e"], "playwright test");
assert.match(read(".gitignore"), /^\.e2e\/$/m);

const playwrightConfig = read("playwright.config.js");
assert.match(playwrightConfig, /channel: "msedge"/, "a computer uses its own Edge, no browser download");
assert.match(playwrightConfig, /outputDir: "\.e2e\/results"/);

console.log("Platform CI verification passed.");
