import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, HourlyPoint, SourceForecast } from "../types.ts";
import { FMI_ATTRIBUTION } from "./attribution.ts";
import { mapSmartSymbol } from "./smartSymbol.ts";

/** FMI parameter names and the HourlyPoint field each fills. SmartSymbol becomes the condition and daylight flag. */
const FIELDS = {
  Temperature: "temperature",
  FeelsLike: "feelsLike",
  WindSpeedMS: "windSpeed",
  HourlyMaximumGust: "windGust",
  WindDirection: "windDirection",
  Precipitation1h: "precipitation",
  PoP: "precipitationProbability",
  Humidity: "humidity",
  Pressure: "pressure",
  TotalCloudCover: "cloudCover",
} as const satisfies Record<string, keyof HourlyPoint>;

type FmiParameter = keyof typeof FIELDS | "SmartSymbol";
type NumericField = (typeof FIELDS)[keyof typeof FIELDS];

/** The parameters requested from FMI: only what the HourlyPoint fields need. */
export const FMI_PARAMETERS: readonly FmiParameter[] = [...(Object.keys(FIELDS) as FmiParameter[]), "SmartSymbol"];

export interface FmiForecastTimes {
  fetchedAt: Date;
  expiresAt: Date;
}

/**
 * Turns an FMI `multipointcoverage` forecast response into a source forecast, without touching the network.
 * Hours before the start or after the end of FMI's forecast (leading or trailing rows with every value NaN) are
 * dropped; any other NaN leaves that field absent. Throws on a missing or garbled structure, an all-NaN row between
 * forecast hours, or an unknown SmartSymbol code.
 */
export function parseFmiForecast(xml: string, coordinates: Coordinates, times: FmiForecastTimes): SourceForecast {
  const fieldNames = readFieldNames(xml);
  const columns = fieldNames.length;
  const symbolColumn = fieldNames.indexOf("SmartSymbol");
  if (symbolColumn === -1) throw new Error("FMI response has no SmartSymbol field");
  const numericColumns: [number, NumericField][] = [];
  fieldNames.forEach((name, column) => {
    if (Object.hasOwn(FIELDS, name)) numericColumns.push([column, FIELDS[name as keyof typeof FIELDS]]);
  });

  // Each position is "lat lon unixtime"; only the time is used.
  const positions = tokens(between(xml, "<gmlcov:positions>", "</gmlcov:positions>"));
  if (positions.length === 0 || positions.length % 3 !== 0) throw new Error("FMI response has garbled positions");
  const hourCount = positions.length / 3;

  const values = tokens(between(xml, "<gml:doubleOrNilReasonTupleList>", "</gml:doubleOrNilReasonTupleList>"));
  if (values.length !== hourCount * columns) {
    throw new Error(`FMI response has ${values.length} values for ${hourCount} hours of ${columns} fields`);
  }

  const hours: HourlyPoint[] = [];
  const row = new Array<number>(columns);
  let endOfForecast: number | undefined; // the first all-NaN row after a forecast hour
  for (let hour = 0; hour < hourCount; hour++) {
    let allNaN = true;
    for (let column = 0; column < columns; column++) {
      const value = toNumber(values[hour * columns + column]!);
      row[column] = value;
      if (!Number.isNaN(value)) allNaN = false;
    }
    if (allNaN) {
      // Before the start of FMI's forecast, or after its end if every later row is all NaN too.
      if (hours.length > 0) endOfForecast ??= hour;
      continue;
    }
    if (endOfForecast !== undefined) throw new Error("FMI response has an empty hour inside the forecast");

    const unixTime = toNumber(positions[hour * 3 + 2]!);
    if (!Number.isFinite(unixTime)) throw new Error("FMI response has a garbled time");
    const symbol = row[symbolColumn]!;
    if (Number.isNaN(symbol)) throw new Error(`FMI response has no SmartSymbol at ${unixTime}`);
    const { condition, isDaylight } = mapSmartSymbol(symbol);

    const point: HourlyPoint = { time: new Date(unixTime * 1000).toISOString(), condition, isDaylight };
    for (const [column, field] of numericColumns) {
      const value = row[column]!;
      if (!Number.isNaN(value)) point[field] = value;
    }
    hours.push(point);
  }
  if (hours.length === 0) throw new Error("FMI response has no forecast hours");

  return {
    source: "fmi",
    coordinates: roundCoordinates(coordinates),
    hours,
    attribution: FMI_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
}

function readFieldNames(xml: string): string[] {
  const record = between(xml, "<swe:DataRecord>", "</swe:DataRecord>");
  const names = Array.from(record.matchAll(/<swe:field\s+name="([^"]+)"/g), (match) => match[1]!);
  if (names.length === 0) throw new Error("FMI response has no fields");
  return names;
}

/** The text between the first `open` tag and the following `close` tag. */
function between(xml: string, open: string, close: string): string {
  const start = xml.indexOf(open);
  if (start === -1) throw new Error(`FMI response has no ${open}`);
  const end = xml.indexOf(close, start + open.length);
  if (end === -1) throw new Error(`FMI response has no ${close}`);
  return xml.slice(start + open.length, end);
}

function tokens(text: string): string[] {
  const trimmed = text.trim();
  return trimmed === "" ? [] : trimmed.split(/\s+/);
}

/** Parses a number token. "NaN" is FMI's missing value; anything else that isn't a number is garbled. */
function toNumber(token: string): number {
  if (token === "NaN") return NaN;
  const value = Number(token);
  if (!Number.isFinite(value)) throw new Error(`FMI response has a garbled value: ${token}`);
  return value;
}
