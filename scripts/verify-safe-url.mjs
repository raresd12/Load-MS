import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// A stored URL becomes a link only when it is a plain web address.

globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
const { getSafeWebUrl } = await import("../src/lib/safeUrl.js");
const { getExerciseVideoUrl, getWarmupItems } = await import("../src/lib/prescriptionView.js");

for (const [value, expected] of [
  ["https://www.youtube.com/watch?v=abc&t=10s#x", "https://www.youtube.com/watch?v=abc&t=10s#x"],
  ["  https://youtu.be/abc\n", "https://youtu.be/abc"],
  ["http://example.test:8080/a", "http://example.test:8080/a"],
  ["HTTPS://Example.test/A", "HTTPS://Example.test/A"],
  ["https://example.test/@user", "https://example.test/@user"],
  ["https://example.test/întindere", "https://example.test/întindere"],
]) {
  assert.equal(getSafeWebUrl(value), expected);
}

for (const value of [
  "javascript:alert(1)",
  "JavaScript:alert(1)",
  " javascript:alert(1)",
  "java\nscript:alert(1)",
  "java\tscript:alert(1)",
  "\u0001javascript:alert(1)",
  "javascript://example.test/%0aalert(1)",
  "data:text/html,<script>alert(1)</script>",
  "vbscript:x",
  "file:///C:/x",
  "blob:https://example.test/1",
  "ftp://example.test/x",
  "//evil.test/x",
  "\\\\evil.test\\x",
  "/watch?v=1",
  "watch?v=1",
  "www.youtube.com/watch",
  "https:evil.test",
  "https:/evil.test",
  "https:///evil.test",
  "https:\\\\evil.test",
  "https://good.test\\@evil.test",
  "https://user@evil.test/",
  "https://user:pass@evil.test/",
  "https://www.youtube.com@evil.test/",
  "https://exa mple.test/",
  "https://example.test/a b",
  "https://example.test/\u202egpj.exe",
  "https://example.test/\u200b",
  "ht\ntps://example.test/",
  "https://",
  "https://?",
  "https://exa%mple.test/",
  "https://example.test:99999/",
  `https://example.test/${"a".repeat(3000)}`,
  "",
  "   ",
  null,
  undefined,
  5,
  {},
  ["https://example.test/"],
  { toString: () => "https://example.test/" },
]) {
  assert.equal(getSafeWebUrl(value), "", `refused: ${JSON.stringify(value)}`);
}

// The view helpers give the pages nothing else.
assert.equal(getExerciseVideoUrl({ videoUrl: "javascript:alert(1)" }), "");
assert.equal(getExerciseVideoUrl({ videoUrl: "data:text/html,x", video_url: "https://b.test/v" }), "https://b.test/v");
const [warmup] = getWarmupItems({ warmup: { items: [{ id: "w1", name: "Hip circles", videoUrl: "javascript:alert(1)" }] } });
assert.equal(warmup.name, "Hip circles");
assert.equal(warmup.videoUrl, "", "the warm-up item stays, its link goes");

// Every link in the UI that is not written out in the code comes from here.
const root = fileURLToPath(new URL("..", import.meta.url));
const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? walk(file) : [file];
  });
const dynamicLinks = walk(path.join(root, "src"))
  .filter((file) => file.endsWith(".jsx"))
  .flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/\b(?:href|formAction)=\{([^}]*)\}/g)].map(
      (match) => `${path.basename(file)}: ${match[1]}`,
    ),
  );
dynamicLinks.forEach((link) => assert.match(link, /getSafeWebUrl\(/, `${link} goes through getSafeWebUrl`));
assert.ok(dynamicLinks.some((link) => link.startsWith("ExerciseInfoPanel.jsx")));
assert.ok(dynamicLinks.some((link) => link.startsWith("WorkoutsPage.jsx")));

console.log("Safe URL verification passed.");
