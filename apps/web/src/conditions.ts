import type { Condition } from "@vindy/core";
import clearDay from "@meteocons/svg-static/fill/clear-day.svg?no-inline";
import clearNight from "@meteocons/svg-static/fill/clear-night.svg?no-inline";
import dustDay from "@meteocons/svg-static/fill/dust-day.svg?no-inline";
import dustNight from "@meteocons/svg-static/fill/dust-night.svg?no-inline";
import extremeDayRain from "@meteocons/svg-static/fill/extreme-day-rain.svg?no-inline";
import extremeDaySleet from "@meteocons/svg-static/fill/extreme-day-sleet.svg?no-inline";
import extremeDaySnow from "@meteocons/svg-static/fill/extreme-day-snow.svg?no-inline";
import extremeDrizzle from "@meteocons/svg-static/fill/extreme-drizzle.svg?no-inline";
import extremeNightRain from "@meteocons/svg-static/fill/extreme-night-rain.svg?no-inline";
import extremeNightSleet from "@meteocons/svg-static/fill/extreme-night-sleet.svg?no-inline";
import extremeNightSnow from "@meteocons/svg-static/fill/extreme-night-snow.svg?no-inline";
import extremeRain from "@meteocons/svg-static/fill/extreme-rain.svg?no-inline";
import extremeSleet from "@meteocons/svg-static/fill/extreme-sleet.svg?no-inline";
import extremeSnow from "@meteocons/svg-static/fill/extreme-snow.svg?no-inline";
import fogDay from "@meteocons/svg-static/fill/fog-day.svg?no-inline";
import fogNight from "@meteocons/svg-static/fill/fog-night.svg?no-inline";
import hazeDay from "@meteocons/svg-static/fill/haze-day.svg?no-inline";
import hazeNight from "@meteocons/svg-static/fill/haze-night.svg?no-inline";
import mostlyClearDay from "@meteocons/svg-static/fill/mostly-clear-day.svg?no-inline";
import mostlyClearNight from "@meteocons/svg-static/fill/mostly-clear-night.svg?no-inline";
import overcast from "@meteocons/svg-static/fill/overcast.svg?no-inline";
import overcastDay from "@meteocons/svg-static/fill/overcast-day.svg?no-inline";
import overcastDayDrizzle from "@meteocons/svg-static/fill/overcast-day-drizzle.svg?no-inline";
import overcastDayRain from "@meteocons/svg-static/fill/overcast-day-rain.svg?no-inline";
import overcastDaySleet from "@meteocons/svg-static/fill/overcast-day-sleet.svg?no-inline";
import overcastDaySmoke from "@meteocons/svg-static/fill/overcast-day-smoke.svg?no-inline";
import overcastDaySnow from "@meteocons/svg-static/fill/overcast-day-snow.svg?no-inline";
import overcastNight from "@meteocons/svg-static/fill/overcast-night.svg?no-inline";
import overcastNightDrizzle from "@meteocons/svg-static/fill/overcast-night-drizzle.svg?no-inline";
import overcastNightRain from "@meteocons/svg-static/fill/overcast-night-rain.svg?no-inline";
import overcastNightSleet from "@meteocons/svg-static/fill/overcast-night-sleet.svg?no-inline";
import overcastNightSmoke from "@meteocons/svg-static/fill/overcast-night-smoke.svg?no-inline";
import overcastNightSnow from "@meteocons/svg-static/fill/overcast-night-snow.svg?no-inline";
import overcastRain from "@meteocons/svg-static/fill/overcast-rain.svg?no-inline";
import overcastSleet from "@meteocons/svg-static/fill/overcast-sleet.svg?no-inline";
import overcastSnow from "@meteocons/svg-static/fill/overcast-snow.svg?no-inline";
import partlyCloudyDay from "@meteocons/svg-static/fill/partly-cloudy-day.svg?no-inline";
import partlyCloudyDayHail from "@meteocons/svg-static/fill/partly-cloudy-day-hail.svg?no-inline";
import partlyCloudyDayRain from "@meteocons/svg-static/fill/partly-cloudy-day-rain.svg?no-inline";
import partlyCloudyDaySleet from "@meteocons/svg-static/fill/partly-cloudy-day-sleet.svg?no-inline";
import partlyCloudyDaySnow from "@meteocons/svg-static/fill/partly-cloudy-day-snow.svg?no-inline";
import partlyCloudyNight from "@meteocons/svg-static/fill/partly-cloudy-night.svg?no-inline";
import partlyCloudyNightHail from "@meteocons/svg-static/fill/partly-cloudy-night-hail.svg?no-inline";
import partlyCloudyNightRain from "@meteocons/svg-static/fill/partly-cloudy-night-rain.svg?no-inline";
import partlyCloudyNightSleet from "@meteocons/svg-static/fill/partly-cloudy-night-sleet.svg?no-inline";
import partlyCloudyNightSnow from "@meteocons/svg-static/fill/partly-cloudy-night-snow.svg?no-inline";
import thunderstormsDayRain from "@meteocons/svg-static/fill/thunderstorms-day-rain.svg?no-inline";
import thunderstormsNightRain from "@meteocons/svg-static/fill/thunderstorms-night-rain.svg?no-inline";

export interface ConditionIconUrls {
  day: string;
  night: string;
}

export const CONDITION_ICONS: Readonly<Record<Condition, ConditionIconUrls>> = {
  clear: { day: clearDay, night: clearNight },
  "mostly-clear": { day: mostlyClearDay, night: mostlyClearNight },
  "partly-cloudy": { day: partlyCloudyDay, night: partlyCloudyNight },
  "mostly-cloudy": { day: overcastDay, night: overcastNight },
  overcast: { day: overcast, night: overcast },
  haze: { day: hazeDay, night: hazeNight },
  fog: { day: fogDay, night: fogNight },
  dust: { day: dustDay, night: dustNight },
  smoke: { day: overcastDaySmoke, night: overcastNightSmoke },
  drizzle: { day: overcastDayDrizzle, night: overcastNightDrizzle },
  "light-rain-showers": { day: partlyCloudyDayRain, night: partlyCloudyNightRain },
  "light-rain": { day: overcastDayRain, night: overcastNightRain },
  "light-sleet-showers": { day: partlyCloudyDaySleet, night: partlyCloudyNightSleet },
  "light-sleet": { day: overcastDaySleet, night: overcastNightSleet },
  "light-snow-showers": { day: partlyCloudyDaySnow, night: partlyCloudyNightSnow },
  "light-snow": { day: overcastDaySnow, night: overcastNightSnow },
  "rain-showers": { day: partlyCloudyDayRain, night: partlyCloudyNightRain },
  rain: { day: overcastRain, night: overcastRain },
  "sleet-showers": { day: partlyCloudyDaySleet, night: partlyCloudyNightSleet },
  sleet: { day: overcastSleet, night: overcastSleet },
  "snow-showers": { day: partlyCloudyDaySnow, night: partlyCloudyNightSnow },
  snow: { day: overcastSnow, night: overcastSnow },
  "heavy-rain-showers": { day: extremeDayRain, night: extremeNightRain },
  "heavy-rain": { day: extremeRain, night: extremeRain },
  "heavy-sleet-showers": { day: extremeDaySleet, night: extremeNightSleet },
  "heavy-sleet": { day: extremeSleet, night: extremeSleet },
  "heavy-snow-showers": { day: extremeDaySnow, night: extremeNightSnow },
  "heavy-snow": { day: extremeSnow, night: extremeSnow },
  "hail-showers": { day: partlyCloudyDayHail, night: partlyCloudyNightHail },
  "freezing-drizzle": { day: extremeDrizzle, night: extremeDrizzle },
  "freezing-rain": { day: extremeSleet, night: extremeSleet },
  thundershowers: { day: thunderstormsDayRain, night: thunderstormsNightRain },
};

export function conditionIconUrl(condition: Condition, isDaylight: boolean | undefined): string {
  const icons = CONDITION_ICONS[condition];
  return isDaylight === false ? icons.night : icons.day;
}
