import assert from "node:assert/strict";
import { formatDecimal, parseDecimal } from "../src/lib/weightFormat.js";

for (const [value, text] of [
  [60, "60"],
  [62.5, "62.5"],
  [61.25, "61.25"],
  ["61.25", "61.25"],
  [0, "0"],
  [0.1 + 0.2, "0.3"],
  [100.004, "100"],
  ["", ""],
  [null, ""],
  [undefined, ""],
  ["BW", ""],
  [Number.NaN, ""],
  [Infinity, ""],
]) {
  assert.equal(formatDecimal(value), text, `formatDecimal(${String(value)})`);
}

for (const [value, number] of [
  ["62.5", 62.5],
  ["62,5", 62.5],
  [" 7,25 ", 7.25],
  [".5", 0.5],
  ["5.", 5],
  [80, 80],
  ["-2.5", -2.5],
  ["", null],
  [null, null],
  ["1,000.5", null],
  ["1.2.3", null],
  ["12kg", null],
  ["1e3", null],
  [Number.NaN, null],
]) {
  assert.equal(parseDecimal(value), number, `parseDecimal(${String(value)})`);
}

console.log("verify-weight-format: all assertions passed");
