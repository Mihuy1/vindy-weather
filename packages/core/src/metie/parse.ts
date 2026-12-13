import { isDaylight } from "../daylight.ts";
import { OutOfCoverageError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import type { Coordinates, ForecastInterval, IntervalDurationHours, SourceForecast } from "../types.ts";
import { METIE_ATTRIBUTION } from "./attribution.ts";
import { mapMetieSymbol } from "./symbol.ts";

const HOUR_MS = 60 * 60 * 1000;

export interface MetieForecastTimes {
  fetchedAt: Date;
  expiresAt: Date;
}

interface InstantFields {
  temperature?: number;
  dewPoint?: number;
  windSpeed?: number;
  windDirection?: number;
  windGust?: number;
  humidity?: number;
  pressure?: number;
  cloudCover?: number;
}

interface RawInterval {
  fromMs: number;
  toMs: number;
  durationHours: IntervalDurationHours;
  symbolNumber: number;
  symbolId?: string;
  precipitation?: number;
  precipitationMin?: number;
  precipitationMax?: number;
  precipitationChance?: number;
}

function isDurationHours(hours: number): hours is IntervalDurationHours {
  return hours === 1 || hours === 3 || hours === 6 || hours === 12;
}

function readAttr(xml: string, start: number, end: number, name: string): string | undefined {
  const needle = `${name}="`;
  let pos = start;
  while (pos < end) {
    const idx = xml.indexOf(needle, pos);
    if (idx === -1 || idx >= end) return undefined;
    if (idx > start) {
      const prev = xml.charCodeAt(idx - 1);
      if (prev !== 32 && prev !== 9 && prev !== 10 && prev !== 13) {
        pos = idx + needle.length;
        continue;
      }
    }
    const valStart = idx + needle.length;
    const valEnd = xml.indexOf('"', valStart);
    if (valEnd === -1 || valEnd >= end) return undefined;
    return xml.slice(valStart, valEnd);
  }
  return undefined;
}

function readNumberAttr(xml: string, start: number, end: number, name: string): number | undefined {
  const raw = readAttr(xml, start, end, name);
  if (raw === undefined || raw === "") return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`Met Éireann response has a garbled ${name} value: ${raw}`);
  return value;
}

function parseInstant(xml: string, start: number, end: number): InstantFields {
  const fields: InstantFields = {};
  let pos = start;
  while (pos < end) {
    const lt = xml.indexOf("<", pos);
    if (lt === -1 || lt >= end) break;
    const gt = xml.indexOf(">", lt + 1);
    if (gt === -1 || gt > end) throw new Error("Met Éireann response has an unclosed tag");
    pos = gt + 1;

    const firstChar = xml.charCodeAt(lt + 1);
    if (firstChar === 47) continue;

    let nameEnd = lt + 1;
    while (nameEnd < gt) {
      const ch = xml.charCodeAt(nameEnd);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 47) break;
      nameEnd++;
    }
    const tag = xml.slice(lt + 1, nameEnd);
    switch (tag) {
      case "temperature": {
        const v = readNumberAttr(xml, nameEnd, gt, "value");
        if (v !== undefined) fields.temperature = v;
        break;
      }
      case "dewpointTemperature": {
        const v = readNumberAttr(xml, nameEnd, gt, "value");
        if (v !== undefined) fields.dewPoint = v;
        break;
      }
      case "windSpeed": {
        const v = readNumberAttr(xml, nameEnd, gt, "mps");
        if (v !== undefined) fields.windSpeed = v;
        break;
      }
      case "windDirection": {
        const v = readNumberAttr(xml, nameEnd, gt, "deg");
        if (v !== undefined) fields.windDirection = v;
        break;
      }
      case "windGust": {
        const v = readNumberAttr(xml, nameEnd, gt, "mps");
        if (v !== undefined) fields.windGust = v;
        break;
      }
      case "humidity": {
        const v = readNumberAttr(xml, nameEnd, gt, "value");
        if (v !== undefined) fields.humidity = v;
        break;
      }
      case "pressure": {
        const v = readNumberAttr(xml, nameEnd, gt, "value");
        if (v !== undefined) fields.pressure = v;
        break;
      }
      case "cloudiness": {
        const v = readNumberAttr(xml, nameEnd, gt, "percent");
        if (v !== undefined) fields.cloudCover = v;
        break;
      }
      default:
        break;
    }
  }
  return fields;
}

function parseInterval(
  xml: string,
  start: number,
  end: number,
  fromMs: number,
  toMs: number,
  durationHours: IntervalDurationHours,
): RawInterval {
  let symbolNumber: number | undefined;
  let symbolId: string | undefined;
  let precipitation: number | undefined;
  let precipitationMin: number | undefined;
  let precipitationMax: number | undefined;
  let precipitationChance: number | undefined;

  let pos = start;
  while (pos < end) {
    const lt = xml.indexOf("<", pos);
    if (lt === -1 || lt >= end) break;
    const gt = xml.indexOf(">", lt + 1);
    if (gt === -1 || gt > end) throw new Error("Met Éireann response has an unclosed tag");
    pos = gt + 1;

    if (xml.charCodeAt(lt + 1) === 47) continue;

    let nameEnd = lt + 1;
    while (nameEnd < gt) {
      const ch = xml.charCodeAt(nameEnd);
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 47) break;
      nameEnd++;
    }
    const tag = xml.slice(lt + 1, nameEnd);
    if (tag === "precipitation") {
      precipitation = readNumberAttr(xml, nameEnd, gt, "value");
      precipitationMin = readNumberAttr(xml, nameEnd, gt, "minvalue");
      precipitationMax = readNumberAttr(xml, nameEnd, gt, "maxvalue");
      precipitationChance = readNumberAttr(xml, nameEnd, gt, "probability");
    } else if (tag === "symbol") {
      symbolNumber = readNumberAttr(xml, nameEnd, gt, "number");
      symbolId = readAttr(xml, nameEnd, gt, "id");
    }
  }

  if (symbolNumber === undefined) {
    throw new Error(`Met Éireann interval ${new Date(fromMs).toISOString()} has no symbol`);
  }

  const raw: RawInterval = { fromMs, toMs, durationHours, symbolNumber };
  if (symbolId !== undefined) raw.symbolId = symbolId;
  if (precipitation !== undefined) raw.precipitation = precipitation;
  if (precipitationMin !== undefined) raw.precipitationMin = precipitationMin;
  if (precipitationMax !== undefined) raw.precipitationMax = precipitationMax;
  if (precipitationChance !== undefined) raw.precipitationChance = precipitationChance;
  return raw;
}

export function parseMetieForecast(xml: string, coordinates: Coordinates, times: MetieForecastTimes): SourceForecast {
  if (!xml.includes("<weatherdata")) {
    throw new Error("Met Éireann response is not a weatherdata document");
  }

  const productOpen = xml.indexOf("<product");
  if (productOpen === -1) {
    throw new Error("Met Éireann response has no <product> element");
  }
  const productTagEnd = xml.indexOf(">", productOpen);
  if (productTagEnd === -1) {
    throw new Error("Met Éireann response has an unclosed <product> tag");
  }
  if (xml.charCodeAt(productTagEnd - 1) === 47) {
    throw new OutOfCoverageError("metie");
  }

  const productClose = xml.indexOf("</product>", productTagEnd + 1);
  if (productClose === -1) {
    throw new Error("Met Éireann response has no </product> tag");
  }

  const instants = new Map<number, InstantFields>();
  const rawIntervals: RawInterval[] = [];

  let pos = productTagEnd + 1;
  let timeCount = 0;
  while (pos < productClose) {
    const timeOpen = xml.indexOf("<time", pos);
    if (timeOpen === -1 || timeOpen >= productClose) break;
    const afterTag = xml.charCodeAt(timeOpen + 5);
    if (afterTag !== 32 && afterTag !== 9 && afterTag !== 10 && afterTag !== 13 && afterTag !== 62) {
      pos = timeOpen + 5;
      continue;
    }
    const timeTagEnd = xml.indexOf(">", timeOpen + 5);
    if (timeTagEnd === -1 || timeTagEnd >= productClose) {
      throw new Error("Met Éireann response has an unclosed <time> tag");
    }
    const timeClose = xml.indexOf("</time>", timeTagEnd + 1);
    if (timeClose === -1 || timeClose > productClose) {
      throw new Error("Met Éireann response has an unclosed <time> element");
    }
    pos = timeClose + 7;
    timeCount++;

    const fromStr = readAttr(xml, timeOpen + 5, timeTagEnd, "from");
    const toStr = readAttr(xml, timeOpen + 5, timeTagEnd, "to");
    if (!fromStr || !toStr) {
      throw new Error("Met Éireann <time> element is missing from or to");
    }
    const fromMs = Date.parse(fromStr);
    const toMs = Date.parse(toStr);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
      throw new Error(`Met Éireann <time> element has a garbled timestamp: ${fromStr}..${toStr}`);
    }

    if (fromMs === toMs) {
      instants.set(fromMs, parseInstant(xml, timeTagEnd + 1, timeClose));
    } else if (fromMs < toMs) {
      const durationHours = (toMs - fromMs) / HOUR_MS;
      if (!isDurationHours(durationHours)) {
        throw new Error(`Met Éireann interval has unsupported duration: ${durationHours}h`);
      }
      rawIntervals.push(parseInterval(xml, timeTagEnd + 1, timeClose, fromMs, toMs, durationHours));
    } else {
      throw new Error(`Met Éireann <time> element has from > to: ${fromStr}..${toStr}`);
    }
  }

  if (timeCount === 0) {
    if (xml.slice(productTagEnd + 1, productClose).trim() === "") {
      throw new OutOfCoverageError("metie");
    }
    throw new Error("Met Éireann response has no <time> elements");
  }

  if (rawIntervals.length === 0) {
    throw new Error("Met Éireann response has no forecast intervals");
  }

  const rounded = roundCoordinates(coordinates);
  const intervals: ForecastInterval[] = [];

  for (const raw of rawIntervals) {
    const symbol = mapMetieSymbol(raw.symbolNumber, raw.symbolId);
    const start = new Date(raw.fromMs);
    const interval: ForecastInterval = {
      time: start.toISOString(),
      durationHours: raw.durationHours,
      condition: symbol.condition,
      isDaylight: symbol.isDaylight ?? isDaylight(rounded, start),
    };

    const instant = instants.get(raw.toMs);
    if (instant) {
      if (instant.temperature !== undefined) interval.temperature = instant.temperature;
      if (instant.dewPoint !== undefined) interval.dewPoint = instant.dewPoint;
      if (instant.windSpeed !== undefined) interval.windSpeed = instant.windSpeed;
      if (instant.windDirection !== undefined) interval.windDirection = instant.windDirection;
      if (instant.windGust !== undefined) interval.windGust = instant.windGust;
      if (instant.humidity !== undefined) interval.humidity = instant.humidity;
      if (instant.pressure !== undefined) interval.pressure = instant.pressure;
      if (instant.cloudCover !== undefined) interval.cloudCover = instant.cloudCover;
    }

    if (raw.precipitation !== undefined) interval.precipitation = raw.precipitation;
    if (raw.precipitationMin !== undefined) interval.precipitationMin = raw.precipitationMin;
    if (raw.precipitationMax !== undefined) interval.precipitationMax = raw.precipitationMax;
    if (raw.precipitationChance !== undefined) interval.precipitationChance = raw.precipitationChance;

    intervals.push(interval);
  }

  return {
    source: "metie",
    coordinates: rounded,
    intervals,
    attribution: METIE_ATTRIBUTION,
    fetchedAt: times.fetchedAt.toISOString(),
    expiresAt: times.expiresAt.toISOString(),
  };
}
