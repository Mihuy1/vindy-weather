import type { Condition } from "../conditions.ts";

export const WSYMB2_CODES: Readonly<Record<number, Condition>> = {
  1: "clear",
  2: "mostly-clear",
  3: "partly-cloudy",
  4: "partly-cloudy",
  5: "mostly-cloudy",
  6: "overcast",
  7: "fog",
  8: "light-rain-showers",
  9: "rain-showers",
  10: "heavy-rain-showers",
  11: "thundershowers",
  12: "light-sleet-showers",
  13: "sleet-showers",
  14: "heavy-sleet-showers",
  15: "light-snow-showers",
  16: "snow-showers",
  17: "heavy-snow-showers",
  18: "light-rain",
  19: "rain",
  20: "heavy-rain",
  21: "thundershowers",
  22: "light-sleet",
  23: "sleet",
  24: "heavy-sleet",
  25: "light-snow",
  26: "snow",
  27: "heavy-snow",
};

export function mapWsymb2(code: number): Condition {
  const condition = WSYMB2_CODES[code];
  if (condition === undefined || !Number.isInteger(code)) {
    throw new Error(`Unknown SMHI Wsymb2 code: ${code}`);
  }
  return condition;
}
