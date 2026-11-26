import type { Warning, WarningLevel } from "../types.ts";

export type MetnoWarning = Omit<Warning, "issued" | "replaces">;

export type MetnoAlert = { id: string; cancel: true } | { id: string; cancel: false; warning: MetnoWarning };

export interface MetnoAlertCap {
  sent: string;
  references: string[];
}

const LEVELS: ReadonlySet<string> = new Set<WarningLevel>(["yellow", "orange", "red"]);

interface MetnoFeature {
  properties?: Record<string, unknown>;
  when?: { interval?: unknown };
}

export function parseMetnoWarnings(json: string): MetnoAlert[] {
  const parsed = JSON.parse(json) as { features?: unknown };
  if (!Array.isArray(parsed.features)) throw new Error("MET Norway warnings response has no features");
  return (parsed.features as MetnoFeature[]).flatMap((feature): MetnoAlert[] => {
    const properties = feature.properties;
    if (typeof properties !== "object" || properties === null) throw new Error("MET Norway warning has no properties");
    if (properties.status !== "Actual") return [];
    if (properties.geographicDomain === "marine") return [];
    const id = text(properties, "id");
    if (properties.type === "Cancel") return [{ id, cancel: true }];
    const interval = feature.when?.interval;
    if (!Array.isArray(interval) || interval.length !== 2) throw new Error("MET Norway warning has no time interval");
    const instruction = optionalText(properties, "instruction");
    return [
      {
        id,
        cancel: false,
        warning: {
          id,
          event: text(properties, "eventAwarenessName"),
          level: level(properties),
          onset: time(interval[0]),
          ...(interval[1] === null ? {} : { ends: time(interval[1]) }),
          area: text(properties, "area"),
          description: text(properties, "description"),
          ...(instruction ? { instruction } : {}),
          web: text(properties, "web"),
        },
      },
    ];
  });
}

export function parseMetnoAlertCap(xml: string): MetnoAlertCap {
  const sent = tag(xml, "sent");
  if (sent === undefined) throw new Error("MET Norway CAP alert has no sent time");
  const references = tag(xml, "references");
  return {
    sent: time(sent),
    references:
      references === undefined
        ? []
        : references.split(/\s+/).flatMap((reference) => {
            const id = reference.split(",")[1];
            return id ? [id] : [];
          }),
  };
}

function level(properties: Record<string, unknown>): WarningLevel {
  const colour =
    optionalText(properties, "riskMatrixColor") ?? optionalText(properties, "awareness_level")?.split(";")[1]?.trim();
  const lower = colour?.toLowerCase();
  if (lower === undefined || !LEVELS.has(lower)) throw new Error(`MET Norway warning has an unknown colour: ${colour}`);
  return lower as WarningLevel;
}

function tag(xml: string, name: string): string | undefined {
  const start = xml.indexOf(`<${name}>`);
  if (start === -1) return undefined;
  const end = xml.indexOf(`</${name}>`, start);
  if (end === -1) throw new Error(`MET Norway CAP alert has no </${name}>`);
  return xml.slice(start + name.length + 2, end).trim();
}

function optionalText(properties: Record<string, unknown>, key: string): string | undefined {
  const value = properties[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`MET Norway warning has a garbled ${key}`);
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function text(properties: Record<string, unknown>, key: string): string {
  const value = optionalText(properties, key);
  if (value === undefined) throw new Error(`MET Norway warning has no ${key}`);
  return value;
}

function time(value: unknown): string {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  if (Number.isNaN(ms)) throw new Error(`MET Norway warning has a garbled time: ${String(value)}`);
  return new Date(ms).toISOString();
}
