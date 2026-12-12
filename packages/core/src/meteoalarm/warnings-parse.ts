import type { SourceWarning, WarningLevel, WarningPolygon } from "../types.ts";

const LEVELS: Readonly<Record<string, WarningLevel | null>> = { "1": null, "2": "yellow", "3": "orange", "4": "red" };

type Json = Record<string, unknown>;

export function parseMeteoalarmWarnings(json: string, isLand: (areaDesc: string) => boolean): SourceWarning[] {
  const feed = object(JSON.parse(json) as unknown, "feed");
  const warnings: SourceWarning[] = [];
  const cancelled = new Set<string>();
  for (const entry of list(feed.warnings, "warnings")) {
    const alert = object(object(entry, "entry").alert, "alert");
    if (alert.status !== "Actual") continue;
    const references = optionalText(alert.references, "references");
    const replaces = references === "" ? [] : referencedIds(references);
    if (alert.msgType === "Cancel") {
      for (const id of replaces) cancelled.add(id);
      continue;
    }
    const info = list(alert.info, "info")
      .map((candidate) => object(candidate, "info"))
      .find((candidate) => candidate.language === "en-GB");
    if (!info) continue;
    const warningLevel = level(info);
    if (warningLevel === null) {
      for (const id of replaces) cancelled.add(id);
      continue;
    }

    const issued = time(alert.sent, "sent");
    const onset = optionalText(info.onset, "onset") || optionalText(info.effective, "effective");
    const instruction = optionalText(info.instruction, "instruction");
    const shared: Omit<SourceWarning, "area" | "polygons"> = {
      id: text(alert.identifier, "identifier"),
      ...(replaces.length > 0 ? { replaces } : {}),
      event: text(info.event, "event"),
      level: warningLevel,
      onset: onset === "" ? issued : time(onset, "onset"),
      ends: time(info.expires, "expires"),
      issued,
      description: text(info.description, "description"),
      ...(instruction ? { instruction } : {}),
      web: text(info.web, "web"),
    };
    for (const area of list(info.area, "area").map((candidate) => object(candidate, "area"))) {
      const areaDesc = text(area.areaDesc, "areaDesc");
      if (!isLand(areaDesc)) continue;
      const polygons = list(area.polygon ?? [], "polygon").map((ring) => polygon(text(ring, "polygon")));
      if (polygons.length === 0) continue;
      warnings.push({ ...shared, area: areaDesc, polygons });
    }
  }
  return cancelled.size === 0 ? warnings : warnings.filter((warning) => !cancelled.has(warning.id));
}

function level(info: Json): WarningLevel | null {
  const parameter = list(info.parameter, "parameter")
    .map((candidate) => object(candidate, "parameter"))
    .find((candidate) => candidate.valueName === "awareness_level");
  if (!parameter) throw new Error("MeteoAlarm warning has no awareness_level");
  const value = text(parameter.value, "awareness_level");
  const number = /^\s*(\d+)/.exec(value)?.[1];
  if (number === undefined || !Object.hasOwn(LEVELS, number)) {
    throw new Error(`MeteoAlarm warning has an unknown awareness_level: ${value}`);
  }
  return LEVELS[number]!;
}

function referencedIds(references: string): string[] {
  return references.split(/\s+/).flatMap((reference) => {
    const id = reference.split(",")[1];
    return id ? [id] : [];
  });
}

function polygon(value: string): WarningPolygon {
  const points = value.trim().split(/\s+/);
  if (points.length < 3) throw new Error("MeteoAlarm warning has a polygon with fewer than 3 points");
  return points.map((point) => {
    const comma = point.indexOf(",");
    const lat = Number(point.slice(0, comma));
    const lon = Number(point.slice(comma + 1));
    if (comma === -1 || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`MeteoAlarm warning has a garbled polygon point: ${point}`);
    }
    return [lat, lon];
  });
}

function time(value: unknown, label: string): string {
  const ms = Date.parse(text(value, label));
  if (Number.isNaN(ms)) throw new Error(`MeteoAlarm warning has a garbled ${label}: ${String(value)}`);
  return new Date(ms).toISOString();
}

function object(value: unknown, label: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`MeteoAlarm warning has no ${label}`);
  }
  return value as Json;
}

function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`MeteoAlarm warning has no ${label}`);
  return value;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || value === "") throw new Error(`MeteoAlarm warning has no ${label}`);
  return value;
}

function optionalText(value: unknown, label: string): string {
  if (value == null) return "";
  if (typeof value !== "string") throw new Error(`MeteoAlarm warning has invalid ${label}`);
  return value;
}
