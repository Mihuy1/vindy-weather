import type { Condition } from "../conditions.ts";

export const SMART_SYMBOL_DAY_CODES: Readonly<Record<number, Condition>> = {
  1: "clear",
  2: "mostly-clear",
  4: "partly-cloudy",
  6: "mostly-cloudy",
  7: "overcast",
  9: "fog",
  11: "drizzle",
  14: "freezing-drizzle",
  17: "freezing-rain",
  21: "light-rain-showers",
  24: "rain-showers",
  27: "rain-showers",
  31: "light-rain-showers",
  32: "rain-showers",
  33: "heavy-rain-showers",
  34: "light-rain-showers",
  35: "rain-showers",
  36: "heavy-rain-showers",
  37: "light-rain",
  38: "rain",
  39: "heavy-rain",
  41: "light-sleet-showers",
  42: "sleet-showers",
  43: "heavy-sleet-showers",
  44: "light-sleet-showers",
  45: "sleet-showers",
  46: "heavy-sleet-showers",
  47: "light-sleet",
  48: "sleet",
  49: "heavy-sleet",
  51: "light-snow-showers",
  52: "snow-showers",
  53: "heavy-snow-showers",
  54: "light-snow-showers",
  55: "snow-showers",
  56: "heavy-snow-showers",
  57: "light-snow",
  58: "snow",
  59: "heavy-snow",
  61: "hail-showers",
  64: "hail-showers",
  67: "hail-showers",
  71: "thundershowers",
  74: "thundershowers",
  77: "thundershowers",
};

export interface SmartSymbolMapping {
  condition: Condition;
  isDaylight: boolean;
}

export function mapSmartSymbol(code: number): SmartSymbolMapping {
  const isDaylight = code < 100;
  const condition = SMART_SYMBOL_DAY_CODES[isDaylight ? code : code - 100];
  if (condition === undefined || !Number.isInteger(code)) {
    throw new Error(`Unknown FMI SmartSymbol code: ${code}`);
  }
  return { condition, isDaylight };
}
