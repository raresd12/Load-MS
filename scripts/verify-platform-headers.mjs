import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { headersForPath, parseNetlifyHeaders, startDistServer } from "./serve-dist.mjs";

// The hosting headers in netlify.toml: a strict Content-Security-Policy that
// knows the sync server and Gemini, long caching for hashed files only, and a
// test server (scripts/serve-dist.mjs) that sends the same headers.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const rules = parseNetlifyHeaders(read("netlify.toml"));

function parsePolicy(value) {
  return Object.fromEntries(
    value.split(";").map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/);

      return [name, sources];
    }),
  );
}

const paths = ["/", "/index.html", "/sw.js", "/manifest.webmanifest", "/assets/index-abc.js", "/icons/icon.svg", "/unknown"];
const policies = new Set();

for (const pathname of paths) {
  // Throws when two rules set the same header on this path.
  const headers = headersForPath(rules, pathname);

  policies.add(headers["Content-Security-Policy"]);
  assert.equal(headers["X-Content-Type-Options"], "nosniff", pathname);
  assert.ok(headers["Referrer-Policy"], pathname);
  assert.match(headers["Permissions-Policy"], /screen-wake-lock=\(self\)/, `${pathname}: the screen may stay on`);
  assert.doesNotMatch(headers["Permissions-Policy"], /vibrate/, `${pathname}: browsers report "vibrate" as unknown`);

  const isLongCached = /max-age=31536000, immutable/.test(headers["Cache-Control"] ?? "");
  assert.equal(isLongCached, pathname.startsWith("/assets/"), `${pathname}: only /assets/ is cached for long`);
}

for (const pathname of ["/", "/index.html", "/sw.js", "/manifest.webmanifest"]) {
  assert.equal(headersForPath(rules, pathname)["Cache-Control"], "public, max-age=0, must-revalidate", pathname);
}

assert.equal(policies.size, 1, "every path has the same policy");
const policy = parsePolicy([...policies][0]);

// The sync stops working on the live site when this origin is missing.
const syncUrl = read(".env.production").match(/^VITE_SYNC_API_URL=(.+)$/m)?.[1].trim();
assert.ok(syncUrl, ".env.production sets VITE_SYNC_API_URL");
const syncOrigin = new URL(syncUrl).origin;
assert.ok(
  policy["connect-src"].includes(syncOrigin),
  `netlify.toml: connect-src does not list ${syncOrigin} (VITE_SYNC_API_URL); add it or the sync is blocked`,
);

const geminiOrigin = new URL(read("src/lib/aiProgram.js").match(/GEMINI_ENDPOINT_BASE = "([^"]+)"/)[1]).origin;
assert.deepEqual(
  [...policy["connect-src"]].sort(),
  ["'self'", syncOrigin, geminiOrigin].sort(),
  "connect-src lists the app, the sync server and Gemini, nothing else",
);

const expected = {
  "default-src": ["'self'"],
  "script-src": ["'self'"],
  "style-src": ["'self'"],
  "img-src": ["'self'", "data:", "blob:"],
  "worker-src": ["'self'"],
  "manifest-src": ["'self'"],
  // The picked PDF in SourceReviewPanel.jsx, a blob of this page; no address.
  "object-src": ["blob:"],
  "frame-src": ["blob:"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
};

for (const [directive, sources] of Object.entries(expected)) {
  assert.deepEqual(policy[directive], sources, directive);
}

assert.deepEqual(Object.keys(policy).sort(), [...Object.keys(expected), "connect-src"].sort());

// The parser never skips something it does not understand.
assert.throws(() => parseNetlifyHeaders('[[redirects]]\n  from = "/*"'), /not supported/);
assert.throws(() => parseNetlifyHeaders('[[headers]]\n  for = "/*.js"'), /header rule/);
assert.throws(() => parseNetlifyHeaders("[build]\n  command = '''x'''"), /line 2/);
assert.throws(
  () => headersForPath([{ for: "/*", values: { "X-A": "1" } }, { for: "/a", values: { "x-a": "2" } }], "/a"),
  /twice/,
);

// The test server: same headers, no path outside the build, 404 when unknown.
const dir = mkdtempSync(path.join(tmpdir(), "load-ms-serve-"));

try {
  mkdirSync(path.join(dir, "build", "assets"), { recursive: true });
  writeFileSync(path.join(dir, "secret.txt"), "secret");
  writeFileSync(path.join(dir, "build", "index.html"), "<!doctype html>home");
  writeFileSync(path.join(dir, "build", "assets", "a.js"), "1");
  await assert.rejects(startDistServer({ dir: path.join(dir, "missing") }), /No build/);

  const server = await startDistServer({ dir: path.join(dir, "build") });

  try {
    const home = await fetch(`${server.url}/`);
    assert.equal(await home.text(), "<!doctype html>home");

    for (const [name, value] of Object.entries(headersForPath(rules, "/"))) {
      assert.equal(home.headers.get(name), value, name);
    }

    const asset = await fetch(`${server.url}/assets/a.js`);
    assert.match(asset.headers.get("cache-control"), /immutable/);
    assert.match(asset.headers.get("content-type"), /javascript/);

    for (const pathname of ["/unknown", "/assets", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/a%00b"]) {
      assert.equal((await fetch(`${server.url}${pathname}`)).status, 404, pathname);
    }

    assert.equal((await fetch(`${server.url}/%zz`)).status, 400);
    assert.equal((await fetch(`${server.url}/`, { method: "POST" })).status, 405);
  } finally {
    await server.close();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`Platform headers verification passed (connect-src lists ${syncOrigin}).`);
