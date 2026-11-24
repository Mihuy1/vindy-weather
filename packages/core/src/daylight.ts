import type { Coordinates } from "./types.ts";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const HALF_HOUR_MS = 30 * 60 * 1000;
const DAY_MS = 86_400_000;
const UNIX_EPOCH_JULIAN_DAY = 2440587.5;
const J2000_JULIAN_DAY = 2451545.0;
const JULIAN_CENTURY_DAYS = 36525.0;
const SUNRISE_ELEVATION_DEG = -0.833;

export function isDaylight(coordinates: Coordinates, time: Date): boolean {
  const midpoint = new Date(time.getTime() + HALF_HOUR_MS);
  const julianDay = midpoint.getTime() / DAY_MS + UNIX_EPOCH_JULIAN_DAY;
  const century = (julianDay - J2000_JULIAN_DAY) / JULIAN_CENTURY_DAYS;

  const meanLongDeg = (((280.46646 + century * (36000.76983 + century * 0.0003032)) % 360) + 360) % 360;
  const meanAnomalyDeg = 357.52911 + century * (35999.05029 - 0.0001537 * century);
  const eccentricity = 0.016708634 - century * (0.000042037 + 0.0000001267 * century);

  const meanAnomalyRad = meanAnomalyDeg * DEG_TO_RAD;
  const equationOfCenter =
    Math.sin(meanAnomalyRad) * (1.914602 - century * (0.004817 + 0.000014 * century)) +
    Math.sin(2 * meanAnomalyRad) * (0.019993 - 0.000101 * century) +
    Math.sin(3 * meanAnomalyRad) * 0.000289;

  const trueLongDeg = meanLongDeg + equationOfCenter;
  const omegaDeg = 125.04 - 1934.136 * century;
  const apparentLongDeg = trueLongDeg - 0.00569 - 0.00478 * Math.sin(omegaDeg * DEG_TO_RAD);

  const meanObliquityDeg =
    23 + (26 + (21.448 - century * (46.815 + century * (0.00059 - century * 0.001813))) / 60) / 60;
  const obliquityRad = (meanObliquityDeg + 0.00256 * Math.cos(omegaDeg * DEG_TO_RAD)) * DEG_TO_RAD;

  const declinationRad = Math.asin(Math.sin(obliquityRad) * Math.sin(apparentLongDeg * DEG_TO_RAD));

  const y = Math.tan(obliquityRad / 2) ** 2;
  const meanLongRad = meanLongDeg * DEG_TO_RAD;
  const equationOfTimeMinutes =
    4 *
    RAD_TO_DEG *
    (y * Math.sin(2 * meanLongRad) -
      2 * eccentricity * Math.sin(meanAnomalyRad) +
      4 * eccentricity * y * Math.sin(meanAnomalyRad) * Math.cos(2 * meanLongRad) -
      0.5 * y * y * Math.sin(4 * meanLongRad) -
      1.25 * eccentricity * eccentricity * Math.sin(2 * meanAnomalyRad));

  const utcMinutes =
    midpoint.getUTCHours() * 60 +
    midpoint.getUTCMinutes() +
    midpoint.getUTCSeconds() / 60 +
    midpoint.getUTCMilliseconds() / 60_000;
  const trueSolarTimeMinutes = (((utcMinutes + equationOfTimeMinutes + 4 * coordinates.lon) % 1440) + 1440) % 1440;
  const hourAngleRad = (trueSolarTimeMinutes / 4 - 180) * DEG_TO_RAD;

  const latRad = coordinates.lat * DEG_TO_RAD;
  const cosZenith = Math.min(
    1,
    Math.max(
      -1,
      Math.sin(latRad) * Math.sin(declinationRad) +
        Math.cos(latRad) * Math.cos(declinationRad) * Math.cos(hourAngleRad),
    ),
  );
  const elevationDeg = 90 - Math.acos(cosZenith) * RAD_TO_DEG;

  return elevationDeg > SUNRISE_ELEVATION_DEG;
}
