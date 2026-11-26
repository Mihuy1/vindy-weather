import type { SourceWarning, WarningLevel } from "../types.ts";

const LEVELS: Readonly<Record<string, WarningLevel>> = {
  Minor: "yellow",
  Moderate: "yellow",
  Severe: "orange",
  Extreme: "red",
};

const MARINE_ZONE = /^(AM|AN|GM|LC|LE|LH|LM|LO|LS|PH|PK|PM|PS|PZ|SL)Z\d{3}$/;

interface NwsProperties {
  [key: string]: unknown;
  geocode?: { UGC?: unknown };
  references?: unknown;
}

export function parseNwsWarnings(json: string): SourceWarning[] {
  const parsed = JSON.parse(json) as { features?: unknown };
  if (!Array.isArray(parsed.features)) throw new Error("NWS warnings response has no features");
  const warnings: SourceWarning[] = [];
  const cancelled = new Set<string>();
  for (const feature of parsed.features as { properties?: NwsProperties }[]) {
    const properties = feature.properties;
    if (typeof properties !== "object" || properties === null) throw new Error("NWS alert has no properties");
    if (properties.status !== "Actual" || isMarine(properties)) continue;
    const replaces = references(properties);
    if (properties.messageType === "Cancel") {
      for (const id of replaces) cancelled.add(id);
      continue;
    }
    const severity = text(properties, "severity");
    if (severity === "Unknown") continue;
    const level = LEVELS[severity];
    if (level === undefined) throw new Error(`NWS alert has an unknown severity: ${severity}`);
    const issued = time(text(properties, "sent"));
    const instruction = optionalText(properties, "instruction");
    warnings.push({
      id: text(properties, "id"),
      ...(replaces.length > 0 ? { replaces } : {}),
      event: text(properties, "event"),
      level,
      onset: time(optionalText(properties, "onset") ?? optionalText(properties, "effective") ?? issued),
      ends: time(optionalText(properties, "ends") ?? text(properties, "expires")),
      issued,
      area: text(properties, "areaDesc"),
      description: text(properties, "description"),
      ...(instruction ? { instruction } : {}),
      web: text(properties, "web"),
    });
  }
  return cancelled.size === 0 ? warnings : warnings.filter((warning) => !cancelled.has(warning.id));
}

function isMarine(properties: NwsProperties): boolean {
  const zones = properties.geocode?.UGC;
  return Array.isArray(zones) && zones.length > 0 && zones.every((zone) => typeof zone === "string" && MARINE_ZONE.test(zone));
}

function references(properties: NwsProperties): string[] {
  if (!Array.isArray(properties.references)) return [];
  return properties.references.flatMap((reference: unknown) => {
    const id = (reference as { identifier?: unknown } | null)?.identifier;
    return typeof id === "string" && id !== "" ? [id] : [];
  });
}

function optionalText(properties: NwsProperties, key: string): string | undefined {
  const value = properties[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`NWS alert has a garbled ${key}`);
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function text(properties: NwsProperties, key: string): string {
  const value = optionalText(properties, key);
  if (value === undefined) throw new Error(`NWS alert has no ${key}`);
  return value;
}

function time(value: string): string {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`NWS alert has a garbled time: ${value}`);
  return new Date(ms).toISOString();
}
