import type { SourceWarning, WarningLevel } from "../types.ts";
import { irishCounties, type IrishCounty } from "./counties.ts";

export const METIE_WARNINGS_WEB = "https://www.met.ie/warnings";

const LEVELS: Readonly<Record<string, WarningLevel | null>> = {
  green: null,
  yellow: "yellow",
  orange: "orange",
  red: "red",
};

const NOT_WARNINGS: ReadonlySet<string> = new Set(["advisory", "blight"]);
const MARINE_CODE = /^EI8\d\d$/;
const NATIONWIDE = "Ireland";

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  bull: "•",
  deg: "°",
  euro: "€",
  pound: "£",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
};

export type MetieArea = (counties: IrishCounty[]) => Pick<SourceWarning, "polygons" | "regionCodes">;

export const countyPolygons: MetieArea = (counties) => ({ polygons: counties.flatMap((county) => county.polygons) });
export const countyCodes: MetieArea = (counties) => ({ regionCodes: counties.map((county) => county.code) });

type Json = Record<string, unknown>;

export function parseMetieWarnings(json: string, area: MetieArea = countyPolygons): SourceWarning[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error("Met Éireann warnings response is not a list");
  const warnings: SourceWarning[] = [];
  for (const entry of parsed) {
    const warning = readWarning(object(entry, "warning"), area);
    if (warning) warnings.push(warning);
  }
  return warnings;
}

function readWarning(warning: Json, area: MetieArea): SourceWarning | undefined {
  if (text(warning.status, "status").toLowerCase() !== "warning") return undefined;
  const capId = optionalText(warning.capId);
  const type = optionalText(warning.type);
  if (isNotWarning(type, capId)) return undefined;

  const levelName = text(warning.level, "level").toLowerCase();
  if (!Object.hasOwn(LEVELS, levelName)) throw new Error(`Met Éireann warning has an unknown level: ${levelName}`);
  const level = LEVELS[levelName];
  if (!level) return undefined;

  const counties = landCounties(list(warning.regions, "regions"));
  if (counties.length === 0) return undefined;

  const issued = optionalText(warning.updated) ?? text(warning.issued, "issued");
  const ends = optionalText(warning.expiry);
  return {
    id: capId ?? String(number(warning.id, "id")),
    event: optionalText(warning.headline) ?? text(type, "headline or type"),
    level,
    onset: time(text(warning.onset, "onset"), "onset"),
    ...(ends === undefined ? {} : { ends: time(ends, "expiry") }),
    issued: time(issued, "issue time"),
    area:
      counties.length === irishCounties().size
        ? NATIONWIDE
        : counties.map((county) => county.name).join(", "),
    description: plainText(text(warning.description, "description")),
    web: METIE_WARNINGS_WEB,
    ...area(counties),
  };
}

function isNotWarning(type: string | undefined, capId: string | undefined): boolean {
  if (type !== undefined && NOT_WARNINGS.has(type.toLowerCase())) return true;
  const kind = capId?.slice(capId.lastIndexOf("_") + 1).toLowerCase();
  return kind !== undefined && NOT_WARNINGS.has(kind);
}

function landCounties(regions: unknown[]): IrishCounty[] {
  const counties = irishCounties();
  const seen = new Set<string>();
  const found: IrishCounty[] = [];
  for (const region of regions) {
    const code = text(region, "region code");
    if (seen.has(code)) continue;
    seen.add(code);
    const county = counties.get(code);
    if (county) found.push(county);
    else if (!MARINE_CODE.test(code)) throw new Error(`Met Éireann warning has an unknown region: ${code}`);
  }
  return found;
}

function plainText(html: string): string {
  const marked = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li(?:\s[^>]*)?>/gi, "\n• ")
    .replace(/<\/?(?:p|div|ul|ol)(?:\s[^>]*)?>/gi, "\n\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, decodeEntity);
  const lines: string[] = [];
  for (const raw of marked.split("\n")) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (line === "" && (lines.length === 0 || lines.at(-1) === "")) continue;
    lines.push(line);
  }
  while (lines.at(-1) === "") lines.pop();
  return lines.join("\n");
}

function decodeEntity(match: string, name: string): string {
  if (name.startsWith("#")) {
    const code = name[1] === "x" || name[1] === "X" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  }
  return Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : match;
}

function time(value: string, label: string): string {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`Met Éireann warning has a garbled ${label}: ${value}`);
  return new Date(ms).toISOString();
}

function object(value: unknown, label: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`Met Éireann warning has no ${label}`);
  }
  return value as Json;
}

function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Met Éireann warning has no ${label}`);
  return value;
}

function number(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Met Éireann warning has no ${label}`);
  return value;
}

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function text(value: unknown, label: string): string {
  const found = optionalText(value);
  if (found === undefined) throw new Error(`Met Éireann warning has no ${label}`);
  return found;
}
