import type { SourceWarning, WarningLevel, WarningPolygon } from "../types.ts";

export const SMHI_WARNINGS_WEB = "https://www.smhi.se/en/weather/warnings-and-forecasts/warnings-and-advisories";

const LEVELS: Readonly<Record<string, WarningLevel | null>> = {
  YELLOW: "yellow",
  ORANGE: "orange",
  RED: "red",
  MESSAGE: null,
};

const MARINE_EVENTS: ReadonlySet<string> = new Set(["WIND_SEA", "ICE_ACCRETION", "LOW_SEA_LEVEL"]);

const INSTRUCTION_TITLE = "AFFECT";
const UNTITLED_DESCRIPTION = "INCIDENT";

type Json = Record<string, unknown>;

export function parseSmhiWarnings(json: string): SourceWarning[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error("SMHI warnings response is not a list");
  const warnings: SourceWarning[] = [];
  for (const warning of parsed) {
    const event = object(object(warning, "warning").event, "event");
    if (MARINE_EVENTS.has(text(event.code, "event code"))) continue;
    const eventName = text(event.en, "English event");
    const shared = list(warning.descriptions, "warning descriptions");
    for (const area of list(warning.warningAreas, "warning areas")) {
      const parsedArea = readArea(object(area, "warning area"), eventName, shared);
      if (parsedArea) warnings.push(parsedArea);
    }
  }
  return warnings;
}

function readArea(area: Json, event: string, shared: unknown[]): SourceWarning | undefined {
  const code = text(object(area.warningLevel, "warning level").code, "warning level code");
  if (!(code in LEVELS)) throw new Error(`SMHI warning has an unknown level: ${code}`);
  const level = LEVELS[code];
  if (!level) return undefined;

  const sections = [...list(area.descriptions ?? [], "area descriptions"), ...shared].map((section) =>
    readSection(object(section, "description")),
  );
  const instruction = sections
    .filter((section) => section.code === INSTRUCTION_TITLE)
    .map((section) => section.text)
    .join("\n\n");
  const description =
    sections
      .filter((section) => section.code !== INSTRUCTION_TITLE)
      .map((section) => (section.code === UNTITLED_DESCRIPTION ? section.text : `${section.title}: ${section.text}`))
      .join("\n\n") || text(object(area.eventDescription, "event description").en, "English event description");

  return {
    id: String(area.id),
    event,
    level,
    onset: time(area.approximateStart, "start"),
    ...(area.approximateEnd === undefined ? {} : { ends: time(area.approximateEnd, "end") }),
    issued: time(area.published, "publishing time"),
    area: areaName(area),
    description,
    ...(instruction ? { instruction } : {}),
    web: SMHI_WARNINGS_WEB,
    polygons: polygons(object(object(area.area, "area").geometry, "geometry")),
  };
}

function readSection(section: Json): { code: string; title: string; text: string } {
  const title = object(section.title, "description title");
  return {
    code: text(title.code, "description title code"),
    title: text(title.en, "English description title"),
    text: text(object(section.text, "description text").en, "English description"),
  };
}

function areaName(area: Json): string {
  const name = area.areaName === undefined ? {} : object(area.areaName, "area name");
  if (typeof name.en === "string" && name.en) return name.en;
  const affected = list(area.affectedAreas ?? [], "affected areas").map(
    (affectedArea) => object(affectedArea, "affected area").en,
  );
  if (affected.length > 0 && affected.every((en) => typeof en === "string" && en)) return affected.join(", ");
  return text(name.sv, "area name");
}

function polygons(geometry: Json): WarningPolygon[] {
  const coordinates = list(geometry.coordinates, "geometry coordinates");
  if (geometry.type === "Polygon") return [polygon(coordinates)];
  if (geometry.type === "MultiPolygon") return coordinates.map((rings) => polygon(list(rings, "polygon")));
  throw new Error(`SMHI warning has an unsupported geometry: ${String(geometry.type)}`);
}

function polygon(rings: unknown[]): WarningPolygon {
  const points = rings.map((ring) => list(ring, "ring").map(point));
  const [outer, ...holes] = points;
  if (!outer || outer.length < 3) throw new Error("SMHI warning has a polygon with fewer than 3 points");
  const start = outer[0]!;
  return [...outer, ...holes.flatMap((hole) => [...hole, start])];
}

function point(value: unknown): [lat: number, lon: number] {
  const [lon, lat] = list(value, "point");
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw new Error(`SMHI warning has a garbled polygon point: ${JSON.stringify(value)}`);
  }
  return [lat, lon];
}

function time(value: unknown, label: string): string {
  const ms = Date.parse(text(value, label));
  if (Number.isNaN(ms)) throw new Error(`SMHI warning has a garbled ${label}: ${String(value)}`);
  return new Date(ms).toISOString();
}

function object(value: unknown, label: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`SMHI warning has no ${label}`);
  }
  return value as Json;
}

function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`SMHI warning has no ${label}`);
  return value;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || value === "") throw new Error(`SMHI warning has no ${label}`);
  return value;
}
