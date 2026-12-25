// One way to turn a number into text for weights and steppers. Plates of
// 1.25 kg and small dumbbells give quarter kilos, so two decimals are kept
// and trailing zeros are dropped: 60 -> "60", 62.5 -> "62.5", 61.25 -> "61.25".

const MAX_DECIMALS = 2;

/** Text of a finite number with up to two decimals; "" for anything else. */
export function formatDecimal(value) {
  const number = Number(value);

  if (value === "" || value === null || value === undefined || !Number.isFinite(number)) {
    return "";
  }

  return String(Number(number.toFixed(MAX_DECIMALS)));
}

/**
 * Reads a number the way people type it on a phone: "62.5", "62,5", " 62.5 ".
 * Returns null for a blank or unreadable value, never NaN.
 */
export function parseDecimal(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  const text = String(value ?? "").trim().replace(",", ".");

  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) {
    return null;
  }

  return Number(text);
}
