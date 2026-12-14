import type { Condition } from "../conditions.ts";

export const METIE_SYMBOL_CODES: Readonly<Record<number, Condition>> = {
  1: "clear",
  2: "mostly-clear",
  3: "partly-cloudy",
  4: "overcast",
  5: "rain-showers",
  6: "thundershowers",
  7: "sleet-showers",
  8: "snow-showers",
  9: "rain",
  10: "heavy-rain",
  11: "thundershowers",
  12: "sleet",
  13: "snow",
  14: "thundershowers",
  15: "fog",
  20: "thundershowers",
  21: "thundershowers",
  22: "thundershowers",
  23: "thundershowers",
  24: "thundershowers",
  25: "thundershowers",
  26: "thundershowers",
  27: "thundershowers",
  28: "thundershowers",
  29: "thundershowers",
  30: "thundershowers",
  31: "thundershowers",
  32: "thundershowers",
  33: "thundershowers",
  34: "thundershowers",
  40: "light-rain-showers",
  41: "heavy-rain-showers",
  42: "light-sleet-showers",
  43: "heavy-sleet-showers",
  44: "light-snow-showers",
  45: "heavy-snow-showers",
  46: "light-rain",
  47: "light-sleet",
  48: "heavy-sleet",
  49: "light-snow",
  50: "heavy-snow",
};

export const METIE_DARK_PAIRED_CODES: ReadonlySet<number> = new Set([
  1, 2, 3, 5, 6, 7, 8, 20, 21, 24, 25, 26, 27, 28, 29, 40, 41, 42, 43, 44, 45,
]);

export interface MetieSymbolMapping {
  condition: Condition;
  isDaylight?: boolean;
}

export function mapMetieSymbol(number: number, id?: string): MetieSymbolMapping {
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error(`Unknown Met Éireann symbol: ${id ?? ""} (${number})`);
  }

  const isDarkId = id !== undefined && id.startsWith("Dark_");
  let base = number;
  let isDaylight: boolean | undefined;

  if (number >= 100) {
    base = number - 100;
    if (!METIE_DARK_PAIRED_CODES.has(base)) {
      throw new Error(`Unknown Met Éireann symbol: ${id ?? ""} (${number})`);
    }
    isDaylight = false;
  } else if (isDarkId) {
    if (!METIE_DARK_PAIRED_CODES.has(base)) {
      throw new Error(`Unknown Met Éireann symbol: ${id} (${number})`);
    }
    isDaylight = false;
  }

  const condition = Object.hasOwn(METIE_SYMBOL_CODES, base) ? METIE_SYMBOL_CODES[base] : undefined;
  if (condition === undefined) {
    throw new Error(`Unknown Met Éireann symbol: ${id ?? ""} (${number})`);
  }
  return isDaylight === undefined ? { condition } : { condition, isDaylight };
}
