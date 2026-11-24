import type { Condition } from "../conditions.ts";

export const METNO_SYMBOL_CODES: Readonly<Record<string, Condition>> = {
  clearsky: "clear",
  fair: "mostly-clear",
  partlycloudy: "partly-cloudy",
  cloudy: "overcast",
  fog: "fog",
  lightrainshowers: "light-rain-showers",
  rainshowers: "rain-showers",
  heavyrainshowers: "heavy-rain-showers",
  lightrainshowersandthunder: "thundershowers",
  rainshowersandthunder: "thundershowers",
  heavyrainshowersandthunder: "thundershowers",
  lightsleetshowers: "light-sleet-showers",
  sleetshowers: "sleet-showers",
  heavysleetshowers: "heavy-sleet-showers",
  lightssleetshowersandthunder: "thundershowers",
  sleetshowersandthunder: "thundershowers",
  heavysleetshowersandthunder: "thundershowers",
  lightsnowshowers: "light-snow-showers",
  snowshowers: "snow-showers",
  heavysnowshowers: "heavy-snow-showers",
  lightssnowshowersandthunder: "thundershowers",
  snowshowersandthunder: "thundershowers",
  heavysnowshowersandthunder: "thundershowers",
  lightrain: "light-rain",
  rain: "rain",
  heavyrain: "heavy-rain",
  lightrainandthunder: "thundershowers",
  rainandthunder: "thundershowers",
  heavyrainandthunder: "thundershowers",
  lightsleet: "light-sleet",
  sleet: "sleet",
  heavysleet: "heavy-sleet",
  lightsleetandthunder: "thundershowers",
  sleetandthunder: "thundershowers",
  heavysleetandthunder: "thundershowers",
  lightsnow: "light-snow",
  snow: "snow",
  heavysnow: "heavy-snow",
  lightsnowandthunder: "thundershowers",
  snowandthunder: "thundershowers",
  heavysnowandthunder: "thundershowers",
};

export interface MetnoSymbolMapping {
  condition: Condition;
  isDaylight?: boolean;
}

const NIGHT_SUFFIXES = ["_night", "_polartwilight"] as const;
const DAY_SUFFIX = "_day";

export function mapMetnoSymbol(symbolCode: string): MetnoSymbolMapping {
  let base = symbolCode;
  let isDaylight: boolean | undefined;

  if (symbolCode.endsWith(DAY_SUFFIX)) {
    base = symbolCode.slice(0, -DAY_SUFFIX.length);
    isDaylight = true;
  } else {
    for (const suffix of NIGHT_SUFFIXES) {
      if (symbolCode.endsWith(suffix)) {
        base = symbolCode.slice(0, -suffix.length);
        isDaylight = false;
        break;
      }
    }
  }

  const condition = Object.hasOwn(METNO_SYMBOL_CODES, base) ? METNO_SYMBOL_CODES[base] : undefined;
  if (condition === undefined) {
    throw new Error(`Unknown MET Norway symbol_code: ${symbolCode}`);
  }
  return isDaylight === undefined ? { condition } : { condition, isDaylight };
}
