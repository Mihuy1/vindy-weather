import type { Condition } from "../conditions.ts";

type Intensity = "light" | "moderate" | "heavy";

type IconRule =
  | { kind: "fixed"; condition: Condition }
  | { kind: "scaled"; light: Condition; moderate: Condition; heavy: Condition };

const FIXED = (condition: Condition): IconRule => ({ kind: "fixed", condition });
const SCALED = (light: Condition, moderate: Condition, heavy: Condition): IconRule => ({
  kind: "scaled",
  light,
  moderate,
  heavy,
});

export const NWS_ICON_CODES: Readonly<Record<string, IconRule>> = {
  skc: FIXED("clear"),
  few: FIXED("mostly-clear"),
  sct: FIXED("partly-cloudy"),
  bkn: FIXED("mostly-cloudy"),
  ovc: FIXED("overcast"),
  wind_skc: FIXED("clear"),
  wind_few: FIXED("mostly-clear"),
  wind_sct: FIXED("partly-cloudy"),
  wind_bkn: FIXED("mostly-cloudy"),
  wind_ovc: FIXED("overcast"),
  hot: FIXED("clear"),
  cold: FIXED("clear"),
  fog: FIXED("fog"),
  haze: FIXED("haze"),
  dust: FIXED("dust"),
  smoke: FIXED("smoke"),
  rain: SCALED("light-rain", "rain", "heavy-rain"),
  rain_showers: SCALED("light-rain-showers", "rain-showers", "heavy-rain-showers"),
  rain_showers_hi: SCALED("light-rain-showers", "rain-showers", "heavy-rain-showers"),
  sleet: SCALED("light-sleet", "sleet", "heavy-sleet"),
  rain_snow: SCALED("light-sleet", "sleet", "heavy-sleet"),
  rain_sleet: SCALED("light-sleet", "sleet", "heavy-sleet"),
  snow_sleet: SCALED("light-sleet", "sleet", "heavy-sleet"),
  snow: SCALED("light-snow", "snow", "heavy-snow"),
  blizzard: FIXED("heavy-snow"),
  fzra: FIXED("freezing-rain"),
  rain_fzra: FIXED("freezing-rain"),
  snow_fzra: FIXED("freezing-rain"),
  tsra: FIXED("thundershowers"),
  tsra_sct: FIXED("thundershowers"),
  tsra_hi: FIXED("thundershowers"),
  tornado: FIXED("thundershowers"),
  hurricane: FIXED("thundershowers"),
  tropical_storm: FIXED("thundershowers"),
};

const ICON_PATH_RE = /\/icons\/[^/]+\/(?:day|night)\/([^/?,]+)/;
const HEAVY_RE = /\bheavy\b/i;
const LIGHT_RE = /\blight\b/i;

export function extractNwsIconCode(iconUrl: string): string {
  const match = ICON_PATH_RE.exec(iconUrl);
  if (!match || !match[1]) {
    throw new Error(`Invalid NWS icon URL: ${iconUrl}`);
  }
  return match[1];
}

function intensityFromShortForecast(shortForecast?: string): Intensity {
  if (!shortForecast) return "moderate";
  if (HEAVY_RE.test(shortForecast)) return "heavy";
  if (LIGHT_RE.test(shortForecast)) return "light";
  return "moderate";
}

export function mapNwsIconCode(code: string, shortForecast?: string): Condition {
  const rule = Object.hasOwn(NWS_ICON_CODES, code) ? NWS_ICON_CODES[code] : undefined;
  if (!rule) {
    throw new Error(`Unknown NWS icon code: ${code}`);
  }
  if (rule.kind === "fixed") {
    return rule.condition;
  }
  return rule[intensityFromShortForecast(shortForecast)];
}

export function mapNwsIcon(iconUrl: string, shortForecast?: string): Condition {
  return mapNwsIconCode(extractNwsIconCode(iconUrl), shortForecast);
}
