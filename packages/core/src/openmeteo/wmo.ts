import type { Condition } from "../conditions.ts";

export const WMO_CODES: Readonly<Record<number, Condition>> = {
  0: "clear",
  1: "mostly-clear",
  2: "partly-cloudy",
  3: "overcast",
  45: "fog",
  48: "fog",
  51: "drizzle",
  53: "drizzle",
  55: "drizzle",
  56: "freezing-drizzle",
  57: "freezing-drizzle",
  61: "light-rain",
  63: "rain",
  65: "heavy-rain",
  66: "freezing-rain",
  67: "freezing-rain",
  71: "light-snow",
  73: "snow",
  75: "heavy-snow",
  77: "light-snow",
  80: "light-rain-showers",
  81: "rain-showers",
  82: "heavy-rain-showers",
  85: "light-snow-showers",
  86: "heavy-snow-showers",
  95: "thundershowers",
  96: "thundershowers",
  99: "thundershowers",
};

export function mapWmoCode(code: number): Condition {
  if (!Number.isInteger(code)) {
    throw new Error(`Unknown WMO code: ${code}`);
  }
  const condition = WMO_CODES[code];
  if (condition === undefined) {
    throw new Error(`Unknown WMO code: ${code}`);
  }
  return condition;
}
