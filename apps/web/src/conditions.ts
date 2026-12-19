import type { Condition } from "@vindy/core";

export interface ConditionIconPair {
  light: string;
  dark: string;
}

interface ConditionIconIds {
  day: string;
  night: string;
}

const LIGHT_ICONS = import.meta.glob<string>("./icons/light/*.svg", {
  eager: true,
  import: "default",
  query: "?no-inline",
});

const DARK_ICONS = import.meta.glob<string>("./icons/dark/*.svg", {
  eager: true,
  import: "default",
  query: "?no-inline",
});

function iconPair(id: string): ConditionIconPair {
  const light = LIGHT_ICONS[`./icons/light/${id}.svg`];
  const dark = DARK_ICONS[`./icons/dark/${id}.svg`];
  if (!light || !dark) throw new Error(`Missing weather icon asset for "${id}"`);
  return { light, dark };
}

const CONDITION_ICON_IDS: Readonly<Record<Condition, ConditionIconIds>> = {
  clear: { day: "01d", night: "01n" },
  "mostly-clear": { day: "02d", night: "02n" },
  "partly-cloudy": { day: "03d", night: "03n" },
  "mostly-cloudy": { day: "03d", night: "03n" },
  overcast: { day: "04", night: "04" },
  haze: { day: "haze-day", night: "haze-night" },
  fog: { day: "15", night: "15" },
  dust: { day: "dust-day", night: "dust-night" },
  smoke: { day: "smoke-day", night: "smoke-night" },
  drizzle: { day: "46", night: "46" },
  "light-rain-showers": { day: "40d", night: "40n" },
  "light-rain": { day: "46", night: "46" },
  "light-sleet-showers": { day: "42d", night: "42n" },
  "light-sleet": { day: "47", night: "47" },
  "light-snow-showers": { day: "44d", night: "44n" },
  "light-snow": { day: "49", night: "49" },
  "rain-showers": { day: "05d", night: "05n" },
  rain: { day: "09", night: "09" },
  "sleet-showers": { day: "07d", night: "07n" },
  sleet: { day: "12", night: "12" },
  "snow-showers": { day: "08d", night: "08n" },
  snow: { day: "13", night: "13" },
  "heavy-rain-showers": { day: "41d", night: "41n" },
  "heavy-rain": { day: "10", night: "10" },
  "heavy-sleet-showers": { day: "43d", night: "43n" },
  "heavy-sleet": { day: "48", night: "48" },
  "heavy-snow-showers": { day: "45d", night: "45n" },
  "heavy-snow": { day: "50", night: "50" },
  "hail-showers": { day: "hail-showers-day", night: "hail-showers-night" },
  "freezing-drizzle": { day: "freezing-drizzle", night: "freezing-drizzle" },
  "freezing-rain": { day: "freezing-rain", night: "freezing-rain" },
  thundershowers: { day: "06d", night: "06n" },
};

export interface ConditionIconUrls {
  day: string;
  night: string;
}

export const CONDITION_ICONS: Readonly<Record<Condition, ConditionIconUrls>> = Object.fromEntries(
  (Object.entries(CONDITION_ICON_IDS) as [Condition, ConditionIconIds][]).map(([condition, ids]) => [
    condition,
    { day: iconPair(ids.day).light, night: iconPair(ids.night).light },
  ]),
) as Readonly<Record<Condition, ConditionIconUrls>>;

export function conditionIconPair(condition: Condition, isDaylight: boolean | undefined): ConditionIconPair {
  const ids = CONDITION_ICON_IDS[condition];
  return iconPair(isDaylight === false ? ids.night : ids.day);
}

export function conditionIconUrl(condition: Condition, isDaylight: boolean | undefined, dark: boolean): string {
  const pair = conditionIconPair(condition, isDaylight);
  return dark ? pair.dark : pair.light;
}
