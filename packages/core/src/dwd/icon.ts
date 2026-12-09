import type { Condition } from "../conditions.ts";

export const BRIGHT_SKY_ICONS: Readonly<Record<string, Condition | "sky-from-cloud-cover">> = {
  "clear-day": "clear",
  "clear-night": "clear",
  "partly-cloudy-day": "partly-cloudy",
  "partly-cloudy-night": "partly-cloudy",
  cloudy: "overcast",
  fog: "fog",
  wind: "sky-from-cloud-cover",
  rain: "rain",
  sleet: "sleet",
  snow: "snow",
  hail: "hail-showers",
  thunderstorm: "thundershowers",
};

const OVERCAST_FROM_PERCENT = 80;
const PARTLY_CLOUDY_FROM_PERCENT = 25;

function skyFromCloudCover(cloudCover: number | undefined): Condition {
  const percent = cloudCover ?? 0;
  if (percent >= OVERCAST_FROM_PERCENT) return "overcast";
  if (percent >= PARTLY_CLOUDY_FROM_PERCENT) return "partly-cloudy";
  return "clear";
}

export function mapBrightSkyIcon(icon: string, cloudCover?: number): Condition {
  if (!Object.hasOwn(BRIGHT_SKY_ICONS, icon)) {
    throw new Error(`Unknown Bright Sky icon: ${icon}`);
  }
  const mapped = BRIGHT_SKY_ICONS[icon]!;
  return mapped === "sky-from-cloud-cover" ? skyFromCloudCover(cloudCover) : mapped;
}
