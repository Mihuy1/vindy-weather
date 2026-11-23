import type { Condition } from "../conditions.ts";

/**
 * FMI's SmartSymbol day codes and the condition each maps to.
 * Sources: https://www.ilmatieteenlaitos.fi/latauspalvelun-pikaohje and
 * https://github.com/fmidev/opendata-resources/blob/master/symbols/SmartSymbol/README.md
 *
 * When the sun is below the horizon FMI adds 100 to the code itself. The docs list night variants for only some
 * codes, but live responses also contain night codes for the others (107, 109, 111, 117, 127, 137, 138, 147, 157
 * and 158 were all seen), so every day code here accepts its +100 night code.
 */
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

/** Maps a SmartSymbol source symbol to a condition. Throws on a code FMI doesn't document: an unknown code is a parsing failure, not a guess. */
export function mapSmartSymbol(code: number): SmartSymbolMapping {
  const isDaylight = code < 100;
  const condition = SMART_SYMBOL_DAY_CODES[isDaylight ? code : code - 100];
  if (condition === undefined || !Number.isInteger(code)) {
    throw new Error(`Unknown FMI SmartSymbol code: ${code}`);
  }
  return { condition, isDaylight };
}
