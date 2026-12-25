// Decision V1-N1: one browser history entry per page the user opens.
import assert from "node:assert/strict";
import { buildTabState, readTabState } from "../src/lib/tabHistory.js";

const isValidTab = (id) => ["dashboard", "progress"].includes(id);
const read = (state) => readTabState(state, isValidTab, "dashboard");

assert.deepEqual(read(buildTabState("progress", 120.6)), { tabId: "progress", scrollY: 121 }, "the page and its place come back");
assert.deepEqual(read(buildTabState("progress", -4)), { tabId: "progress", scrollY: 0 }, "an overscrolled page starts at the top");
assert.deepEqual(read(buildTabState("progress", undefined)), { tabId: "progress", scrollY: 0 });

for (const state of [null, undefined, "progress", {}, { loadMsTab: "removed-page", scrollY: 50 }]) {
  assert.deepEqual(read(state), { tabId: "dashboard", scrollY: 0 }, `not ours: ${JSON.stringify(state)}`);
}

console.log("Tab history verification passed.");
