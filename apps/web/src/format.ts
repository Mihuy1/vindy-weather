import { isPrecipitationCondition, type Condition } from "@vindy/core";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const MM_PER_INCH = 25.4;
const HPA_PER_INHG = 33.863886666667;
const KMH_PER_MS = 3.6;
const MPH_PER_MS = 3600 / 1609.344;

const IMPERIAL_REGIONS = new Set(["US", "PR", "VI", "GU", "AS", "MP", "LR", "MM"]);
const MS_REGIONS = new Set(["FI", "SE", "NO", "DK", "IS", "EE", "LV", "LT"]);
const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type UnitSystem = "metric" | "imperial";
export type WindSpeedUnit = "m/s" | "km/h" | "mph";
export type CompassPoint = (typeof COMPASS_POINTS)[number];

export interface UnitSettings {
  unitSystem: UnitSystem | null;
  windSpeedUnit: WindSpeedUnit | null;
}

export interface ResolvedUnits {
  unitSystem: UnitSystem;
  windSpeedUnit: WindSpeedUnit;
}

export interface PressureLabels {
  hpa: string;
  inHg: string;
}

export interface PrecipitationInput {
  amount?: number;
  min?: number;
  max?: number;
  chance?: number;
  condition?: Condition;
}

export type SpokenRange = (low: string, high: string) => string;

export interface FormattedPrecipitation {
  chance?: string;
  chanceIsHigh?: boolean;
  amount?: string;
  amountCompact?: string;
  amountSpoken?: string;
}

export interface FormatterOptions {
  locale: string;
  unitSystem: UnitSystem;
  windSpeedUnit: WindSpeedUnit;
  pressureLabels?: PressureLabels;
  windDirections?: Readonly<Record<CompassPoint, string>>;
  windShortDirections?: Readonly<Record<CompassPoint, string>>;
  spokenRange?: SpokenRange;
}

export interface Formatter {
  readonly locale: string;
  readonly unitSystem: UnitSystem;
  readonly windSpeedUnit: WindSpeedUnit;
  temperature(celsius: number): string;
  degrees(celsius: number): string;
  windSpeed(ms: number): string;
  windSpeedValue(ms: number): string;
  windDirection(degrees: number): string;
  windDirectionShort(degrees: number): string;
  precipitation(input: PrecipitationInput): FormattedPrecipitation | null;
  precipitationAmount(mm: number): string;
  precipitationTotal(mm: number): string;
  precipitationUnit(): string;
  pressure(hpa: number): string;
  percent(value: number): string;
  percentRange(min: number, max: number): string;
  hour(isoTime: string, timeZone: string): string;
  time(isoTime: string, timeZone: string): string;
  clockHour(isoTime: string, timeZone: string): string;
  day(isoDateOrTime: string, timeZone: string): string;
  dayWeekday(isoDate: string): string;
  dayNumber(isoDate: string): string;
  dayHeading(isoDate: string): string;
  weekday(isoTime: string, timeZone: string): string;
  timeZoneName(timeZone: string): string;
  ago(fetchedAt: string, now: Date): string | undefined;
  country(code: string): string;
}

export const DEFAULT_PRESSURE_LABELS: PressureLabels = {
  hpa: "hPa",
  inHg: "inHg",
};

export const DEFAULT_WIND_DIRECTIONS: Readonly<Record<CompassPoint, string>> = {
  N: "north",
  NE: "northeast",
  E: "east",
  SE: "southeast",
  S: "south",
  SW: "southwest",
  W: "west",
  NW: "northwest",
};

export const DEFAULT_WIND_SHORT_DIRECTIONS: Readonly<Record<CompassPoint, string>> = {
  N: "N",
  NE: "NE",
  E: "E",
  SE: "SE",
  S: "S",
  SW: "SW",
  W: "W",
  NW: "NW",
};

export const DEFAULT_SPOKEN_RANGE: SpokenRange = (low, high) => `${low} to ${high}`;

const NUMBER_PARTS = new Set<Intl.NumberFormatPartTypes>(["integer", "group", "decimal", "fraction", "minusSign"]);

const WIND_INTL_UNIT: Readonly<Record<WindSpeedUnit, string>> = {
  "m/s": "meter-per-second",
  "km/h": "kilometer-per-hour",
  mph: "mile-per-hour",
};

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

function precipitationDecimals(unitSystem: UnitSystem): number {
  return unitSystem === "imperial" ? 2 : 1;
}

function precipitationUnit(unitSystem: UnitSystem): string {
  return unitSystem === "imperial" ? "inch" : "millimeter";
}

export function browserRegion(browserLanguage?: string): string | undefined {
  if (!browserLanguage) return undefined;
  try {
    const region = new Intl.Locale(browserLanguage).region;
    return region ? region.toUpperCase() : undefined;
  } catch {
    return undefined;
  }
}

export function defaultUnitSystem(browserLanguage?: string): UnitSystem {
  const region = browserRegion(browserLanguage);
  return region && IMPERIAL_REGIONS.has(region) ? "imperial" : "metric";
}

export function defaultWindSpeedUnit(unitSystem: UnitSystem, browserLanguage?: string): WindSpeedUnit {
  if (unitSystem === "imperial") return "mph";
  const region = browserRegion(browserLanguage);
  if (region && MS_REGIONS.has(region)) return "m/s";
  if (region === "GB") return "mph";
  return "km/h";
}

export function resolveUnits(settings: UnitSettings, browserLanguage?: string): ResolvedUnits {
  const unitSystem = settings.unitSystem ?? defaultUnitSystem(browserLanguage);
  const windSpeedUnit = settings.windSpeedUnit ?? defaultWindSpeedUnit(unitSystem, browserLanguage);
  return { unitSystem, windSpeedUnit };
}

export function formattingLocale(uiLanguage: string, browserLanguage?: string): string {
  let language = "en";
  try {
    language = new Intl.Locale(uiLanguage).language;
  } catch {
    const fallback = uiLanguage.split(/[-_]/)[0];
    if (fallback) language = fallback;
  }
  const region = browserRegion(browserLanguage);
  return region ? `${language}-${region}` : language;
}

export function celsiusToFahrenheit(celsius: number): number {
  return (celsius * 9) / 5 + 32;
}

export function mmToInches(mm: number): number {
  return mm / MM_PER_INCH;
}

export function hpaToInHg(hpa: number): number {
  return hpa / HPA_PER_INHG;
}

export function msToKmh(ms: number): number {
  return ms * KMH_PER_MS;
}

export function msToMph(ms: number): number {
  return ms * MPH_PER_MS;
}

export function convertTemperature(celsius: number, unitSystem: UnitSystem): number {
  return unitSystem === "imperial" ? celsiusToFahrenheit(celsius) : celsius;
}

export function convertPrecipitation(mm: number, unitSystem: UnitSystem): number {
  return unitSystem === "imperial" ? mmToInches(mm) : mm;
}

export function convertPressure(hpa: number, unitSystem: UnitSystem): number {
  return unitSystem === "imperial" ? hpaToInHg(hpa) : hpa;
}

export function convertWindSpeed(ms: number, windSpeedUnit: WindSpeedUnit): number {
  if (windSpeedUnit === "km/h") return msToKmh(ms);
  if (windSpeedUnit === "mph") return msToMph(ms);
  return ms;
}

export function formatTemperature(celsius: number, unitSystem: UnitSystem, locale: string): string {
  const value = roundTo(convertTemperature(celsius, unitSystem), 0);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: unitSystem === "imperial" ? "fahrenheit" : "celsius",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatDegrees(celsius: number, unitSystem: UnitSystem, locale: string): string {
  const value = roundTo(convertTemperature(celsius, unitSystem), 0);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "degree",
    unitDisplay: "narrow",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatWindSpeed(ms: number, windSpeedUnit: WindSpeedUnit, locale: string): string {
  const value = roundTo(convertWindSpeed(ms, windSpeedUnit), 0);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: WIND_INTL_UNIT[windSpeedUnit],
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatWindSpeedValue(ms: number, windSpeedUnit: WindSpeedUnit, locale: string): string {
  const value = roundTo(convertWindSpeed(ms, windSpeedUnit), 0);
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
}

export function formatPrecipitationAmount(mm: number, unitSystem: UnitSystem, locale: string): string {
  const decimals = precipitationDecimals(unitSystem);
  const value = roundTo(convertPrecipitation(mm, unitSystem), decimals);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: precipitationUnit(unitSystem),
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPrecipitationTotal(mm: number, unitSystem: UnitSystem, locale: string): string {
  const decimals = precipitationDecimals(unitSystem);
  const value = roundTo(convertPrecipitation(mm, unitSystem), decimals);
  const shownDecimals = value === 0 ? 0 : decimals;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: precipitationUnit(unitSystem),
    minimumFractionDigits: shownDecimals,
    maximumFractionDigits: shownDecimals,
  }).format(value);
}

export function formatPrecipitationValue(mm: number, unitSystem: UnitSystem, locale: string): string {
  const decimals = precipitationDecimals(unitSystem);
  const value = roundTo(convertPrecipitation(mm, unitSystem), decimals);
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPercent(percent: number, locale: string): string {
  const value = roundTo(percent, 0);
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(value / 100);
}

export function formatPercentRange(min: number, max: number, locale: string): string {
  const low = roundTo(min, 0);
  const high = roundTo(max, 0);
  if (low === high) return formatPercent(high, locale);
  const lowText = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(low);
  const highText = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(high);
  const rangeText = `${lowText}\u2013${highText}`;
  const parts = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).formatToParts(high / 100);
  let replaced = false;
  return parts
    .map((part) => {
      if (!NUMBER_PARTS.has(part.type)) return part.value;
      if (replaced) return "";
      replaced = true;
      return rangeText;
    })
    .join("");
}

export const MIN_SHOWN_PRECIPITATION_CHANCE = 10;
export const MIN_SHOWN_DRY_PRECIPITATION_CHANCE = 30;
export const HIGH_PRECIPITATION_CHANCE = 50;

export function formatPrecipitationSpoken(mm: number, unitSystem: UnitSystem, locale: string): string {
  const decimals = precipitationDecimals(unitSystem);
  const value = roundTo(convertPrecipitation(mm, unitSystem), decimals);
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: precipitationUnit(unitSystem),
    unitDisplay: "long",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPrecipitationUnit(unitSystem: UnitSystem, locale: string): string {
  const parts = new Intl.NumberFormat(locale, { style: "unit", unit: precipitationUnit(unitSystem) }).formatToParts(1);
  return parts.find((part) => part.type === "unit")?.value ?? (unitSystem === "imperial" ? "in" : "mm");
}

type PrecipitationShown = { mm: number } | { low: number; high: number };

function shownPrecipitation(input: PrecipitationInput, unitSystem: UnitSystem): PrecipitationShown | undefined {
  const decimals = precipitationDecimals(unitSystem);
  const round = (mm: number) => roundTo(convertPrecipitation(mm, unitSystem), decimals);
  if (Number.isFinite(input.min) && Number.isFinite(input.max)) {
    const low = round(input.min!);
    const high = round(input.max!);
    if (high <= 0) return undefined;
    return low === high ? { mm: input.max! } : { low, high };
  }
  if (!Number.isFinite(input.amount)) return undefined;
  return round(input.amount!) > 0 ? { mm: input.amount! } : undefined;
}

function formatRangeEnd(value: number, decimals: number, locale: string): string {
  const shownDecimals = value === 0 ? 0 : decimals;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: shownDecimals,
    maximumFractionDigits: shownDecimals,
  }).format(value);
}

function withPrecipitationUnit(
  value: number,
  numberText: string,
  unitSystem: UnitSystem,
  locale: string,
  unitDisplay: "short" | "long",
): string {
  const decimals = precipitationDecimals(unitSystem);
  const parts = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: precipitationUnit(unitSystem),
    unitDisplay,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).formatToParts(value);
  let replaced = false;
  return parts
    .map((part) => {
      if (!NUMBER_PARTS.has(part.type)) return part.value;
      if (replaced) return "";
      replaced = true;
      return numberText;
    })
    .join("");
}

function formatPrecipitationRange(
  low: number,
  high: number,
  unitSystem: UnitSystem,
  locale: string,
  spokenRange: SpokenRange,
): Pick<FormattedPrecipitation, "amount" | "amountCompact" | "amountSpoken"> {
  const decimals = precipitationDecimals(unitSystem);
  const lowText = formatRangeEnd(low, decimals, locale);
  const highText = formatRangeEnd(high, decimals, locale);
  const compact = `${lowText}\u2013${highText}`;
  return {
    amount: withPrecipitationUnit(high, compact, unitSystem, locale, "short"),
    amountCompact: compact,
    amountSpoken: withPrecipitationUnit(high, spokenRange(lowText, highText), unitSystem, locale, "long"),
  };
}

export function formatPrecipitation(
  input: PrecipitationInput,
  unitSystem: UnitSystem,
  locale: string,
  spokenRange: SpokenRange = DEFAULT_SPOKEN_RANGE,
): FormattedPrecipitation | null {
  const chance = Number.isFinite(input.chance) ? roundTo(input.chance!, 0) : undefined;
  const minChance =
    input.condition !== undefined && !isPrecipitationCondition(input.condition)
      ? MIN_SHOWN_DRY_PRECIPITATION_CHANCE
      : MIN_SHOWN_PRECIPITATION_CHANCE;
  if (chance !== undefined && chance < minChance) return null;

  const shown = shownPrecipitation(input, unitSystem);
  if (chance === undefined && shown === undefined) return null;

  return {
    ...(chance !== undefined && {
      chance: formatPercent(chance, locale),
      chanceIsHigh: chance >= HIGH_PRECIPITATION_CHANCE,
    }),
    ...(shown !== undefined &&
      ("mm" in shown
        ? {
            amount: formatPrecipitationAmount(shown.mm, unitSystem, locale),
            amountCompact: formatPrecipitationValue(shown.mm, unitSystem, locale),
            amountSpoken: formatPrecipitationSpoken(shown.mm, unitSystem, locale),
          }
        : formatPrecipitationRange(shown.low, shown.high, unitSystem, locale, spokenRange))),
  };
}

export function formatPressure(
  hpa: number,
  unitSystem: UnitSystem,
  locale: string,
  labels: PressureLabels = DEFAULT_PRESSURE_LABELS,
): string {
  const decimals = unitSystem === "imperial" ? 2 : 0;
  const value = roundTo(convertPressure(hpa, unitSystem), decimals);
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
  const label = unitSystem === "imperial" ? labels.inHg : labels.hpa;
  return `${formatted} ${label}`;
}

export function windCompassPoint(degrees: number): CompassPoint {
  const normalized = ((degrees % 360) + 360) % 360;
  const index = Math.round(normalized / 45) % COMPASS_POINTS.length;
  return COMPASS_POINTS[index]!;
}

export function formatWindDirection(
  degrees: number,
  words: Readonly<Record<CompassPoint, string>> = DEFAULT_WIND_DIRECTIONS,
): string {
  return words[windCompassPoint(degrees)];
}

export function formatWindDirectionShort(
  degrees: number,
  shortWords: Readonly<Record<CompassPoint, string>> = DEFAULT_WIND_SHORT_DIRECTIONS,
): string {
  return shortWords[windCompassPoint(degrees)];
}

export function formatHour(isoTime: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", timeZone }).format(new Date(isoTime));
}

export function formatTime(isoTime: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(isoTime));
}

export function usesTwelveHourClock(locale: string): boolean {
  const { hourCycle } = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions();
  return hourCycle === "h11" || hourCycle === "h12";
}

export function formatClockHour(isoTime: string, timeZone: string, locale: string): string {
  return usesTwelveHourClock(locale) ? formatHour(isoTime, timeZone, locale) : formatTime(isoTime, timeZone, locale);
}

export function formatDay(isoDateOrTime: string, timeZone: string, locale: string): string {
  if (DATE_ONLY_PATTERN.test(isoDateOrTime)) {
    return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(`${isoDateOrTime}T12:00:00Z`),
    );
  }
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", timeZone }).format(
    new Date(isoDateOrTime),
  );
}

export function formatDayWeekday(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
    new Date(`${isoDate}T12:00:00Z`),
  );
}

export function formatDayNumber(isoDate: string, locale: string): string {
  const parts = new Intl.DateTimeFormat(locale, { day: "numeric", timeZone: "UTC" }).formatToParts(
    new Date(`${isoDate}T12:00:00Z`),
  );
  return parts.find((part) => part.type === "day")?.value ?? isoDate.slice(8, 10);
}

export function formatDayHeading(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${isoDate}T12:00:00Z`),
  );
}

export function formatWeekday(isoTime: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone }).format(new Date(isoTime));
}

export function formatTimeZoneName(timeZone: string): string {
  const segment = timeZone.split("/").pop() ?? timeZone;
  return segment.replaceAll("_", " ");
}

const localDateFormatters = new Map<string, Intl.DateTimeFormat>();

function localDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = localDateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    localDateFormatters.set(timeZone, formatter);
  }
  return formatter;
}

export function localDateKey(isoTime: string, timeZone: string): string {
  const parts = localDateFormatter(timeZone).formatToParts(new Date(isoTime));
  let year = "";
  let month = "";
  let day = "";
  for (const part of parts) {
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
  }
  return `${year}-${month}-${day}`;
}

export function formatAgo(fetchedAt: string, now: Date, locale: string): string | undefined {
  const elapsed = now.getTime() - Date.parse(fetchedAt);
  if (!Number.isFinite(elapsed) || elapsed < MINUTE_MS) return undefined;
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  if (elapsed < HOUR_MS) return relative.format(-Math.floor(elapsed / MINUTE_MS), "minute");
  if (elapsed < DAY_MS) return relative.format(-Math.floor(elapsed / HOUR_MS), "hour");
  return relative.format(-Math.floor(elapsed / DAY_MS), "day");
}

export function formatCountry(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function createFormatter({
  locale,
  unitSystem,
  windSpeedUnit,
  pressureLabels = DEFAULT_PRESSURE_LABELS,
  windDirections = DEFAULT_WIND_DIRECTIONS,
  windShortDirections = DEFAULT_WIND_SHORT_DIRECTIONS,
  spokenRange = DEFAULT_SPOKEN_RANGE,
}: FormatterOptions): Formatter {
  return {
    locale,
    unitSystem,
    windSpeedUnit,
    temperature: (celsius) => formatTemperature(celsius, unitSystem, locale),
    degrees: (celsius) => formatDegrees(celsius, unitSystem, locale),
    windSpeed: (ms) => formatWindSpeed(ms, windSpeedUnit, locale),
    windSpeedValue: (ms) => formatWindSpeedValue(ms, windSpeedUnit, locale),
    windDirection: (degrees) => formatWindDirection(degrees, windDirections),
    windDirectionShort: (degrees) => formatWindDirectionShort(degrees, windShortDirections),
    precipitation: (input) => formatPrecipitation(input, unitSystem, locale, spokenRange),
    precipitationAmount: (mm) => formatPrecipitationAmount(mm, unitSystem, locale),
    precipitationTotal: (mm) => formatPrecipitationTotal(mm, unitSystem, locale),
    precipitationUnit: () => formatPrecipitationUnit(unitSystem, locale),
    pressure: (hpa) => formatPressure(hpa, unitSystem, locale, pressureLabels),
    percent: (value) => formatPercent(value, locale),
    percentRange: (min, max) => formatPercentRange(min, max, locale),
    hour: (isoTime, timeZone) => formatHour(isoTime, timeZone, locale),
    time: (isoTime, timeZone) => formatTime(isoTime, timeZone, locale),
    clockHour: (isoTime, timeZone) => formatClockHour(isoTime, timeZone, locale),
    day: (isoDateOrTime, timeZone) => formatDay(isoDateOrTime, timeZone, locale),
    dayWeekday: (isoDate) => formatDayWeekday(isoDate, locale),
    dayNumber: (isoDate) => formatDayNumber(isoDate, locale),
    dayHeading: (isoDate) => formatDayHeading(isoDate, locale),
    weekday: (isoTime, timeZone) => formatWeekday(isoTime, timeZone, locale),
    timeZoneName: (timeZone) => formatTimeZoneName(timeZone),
    ago: (fetchedAt, now) => formatAgo(fetchedAt, now, locale),
    country: (code) => formatCountry(code, locale),
  };
}
