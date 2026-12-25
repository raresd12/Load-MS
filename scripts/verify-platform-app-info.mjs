import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Version and commit in the app, the problem report, and the page's title.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

// Plain Node: the fallbacks.
const fallback = await import("../src/lib/appInfo.js");
assert.equal(fallback.APP_VERSION, "0.0.0");
assert.equal(fallback.APP_BUILD, "local");
assert.equal(fallback.CONTACT_EMAIL, "");
assert.ok(fallback.buildProblemReport().mailto.startsWith("mailto:?subject="));

// What Vite puts in. Netlify gives the commit and the contact address.
process.env.COMMIT_REF = "0123456789abcdef0123456789abcdef01234567";
process.env.LOAD_MS_CONTACT_EMAIL = " owner@example.com ";
const { default: config } = await import("../vite.config.js");
const values = Object.fromEntries(Object.entries(config.define).map(([key, value]) => [key, JSON.parse(value)]));

assert.deepEqual(values, {
  "globalThis.__LOAD_MS_VERSION__": JSON.parse(read("package.json")).version,
  "globalThis.__LOAD_MS_BUILD__": "0123456",
  "globalThis.__LOAD_MS_CONTACT_EMAIL__": "owner@example.com",
});

for (const key of Object.keys(values)) {
  assert.ok(read("src/lib/appInfo.js").includes(`${key} ??`), `appInfo.js reads ${key}`);
  globalThis[key.split(".")[1]] = values[key];
}

// The live build stops without an address; previews and other computers do not.
function loadConfigStatus(env) {
  const { NETLIFY, CONTEXT, LOAD_MS_CONTACT_EMAIL, ...rest } = process.env;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", 'await import("./vite.config.js")'], {
    cwd: root,
    env: { ...rest, ...env },
    encoding: "utf8",
  });

  return { ok: child.status === 0, stderr: child.stderr };
}

const live = { NETLIFY: "true", CONTEXT: "production" };
const refused = loadConfigStatus(live);
assert.equal(refused.ok, false, "a live build without the contact address fails");
assert.match(refused.stderr, /Set LOAD_MS_CONTACT_EMAIL/);
assert.equal(loadConfigStatus({ ...live, LOAD_MS_CONTACT_EMAIL: "not an address" }).ok, false);
assert.equal(loadConfigStatus({ ...live, LOAD_MS_CONTACT_EMAIL: "owner@example.com" }).ok, true);
assert.equal(loadConfigStatus({ ...live, CONTEXT: "deploy-preview" }).ok, true);
assert.equal(loadConfigStatus({}).ok, true);

const { APP_VERSION, PROBLEM_REPORT_PRIVACY_LINE, buildProblemReport } = await import("../src/lib/appInfo.js?built");
const report = buildProblemReport({
  userAgent: "Test Browser/1.0\r\nExtra: line & more",
  screen: { width: 390, height: 844 },
  isStandalone: true,
  storageUsage: { usage: 1.5 * 1024 * 1024, quota: 10 },
});

assert.ok(report.subject.includes(APP_VERSION));
assert.deepEqual(report.body.split("\n").slice(-6), [
  `App version: ${APP_VERSION} (0123456)`,
  "Browser: Test Browser/1.0 Extra: line & more",
  "Screen: 390 x 844",
  "Opened from: home screen",
  "Storage used: 1.5 MB",
  PROBLEM_REPORT_PRIVACY_LINE,
]);

const mail = new URL(report.mailto);
assert.equal(mail.protocol, "mailto:");
assert.equal(mail.pathname, "owner@example.com");
assert.equal(mail.searchParams.get("subject"), report.subject);
assert.equal(mail.searchParams.get("body"), report.body.replaceAll("\n", "\r\n"));
assert.ok(!report.mailto.includes("+"), "mail apps show + as a plus sign, not a space");

// Missing or odd values, and a plain number of bytes.
const empty = buildProblemReport({ screen: {}, storageUsage: null });
assert.match(empty.body, /Browser: unknown\nScreen: unknown\nOpened from: browser\nStorage used: unknown/);
assert.match(buildProblemReport({ storageUsage: 2048 }).body, /Storage used: 2 KB/);
assert.ok(buildProblemReport({ userAgent: "x".repeat(5000) }).mailto.length < 1500);

// Nothing is read from storage: a stored secret never reaches the report.
const source = read("src/lib/appInfo.js").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
assert.ok(!/localStorage|storage\.js|readSecret|readStorage/.test(source));

const html = read("index.html");
const title = html.match(/<title>([^<]+)<\/title>/)[1];
const description = html.match(/name="description"\s+content="([^"]+)"/)[1];
assert.match(title, /^Load MS/);
assert.ok(description.length >= 50 && description.length <= 160, `description length ${description.length}`);
assert.ok(!/RPE|local-first|PWA/i.test(title + description), "no jargon in the title and the description");
assert.match(html, /<link rel="icon"[^>]+href="\/icons\/icon\.svg"/, "without it browsers ask for a missing /favicon.ico");

console.log("Platform app info verification passed.");
