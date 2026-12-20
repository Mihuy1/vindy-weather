import type { SourceWarning, WarningLevel, WarningPolygon, WarningText } from "../types.ts";

export const SMHI_WARNINGS_WEB = "https://www.smhi.se/en/weather/warnings-and-forecasts/warnings-and-advisories";
export const SMHI_WARNINGS_WEB_SV = "https://www.smhi.se/vader/prognoser-och-varningar/varningar-och-meddelanden";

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

interface Bilingual {
  en: string;
  sv?: string;
}

interface Section {
  code: string;
  title: Bilingual;
  text: Bilingual;
}

export function parseSmhiWarnings(json: string): SourceWarning[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error("SMHI warnings response is not a list");
  const warnings: SourceWarning[] = [];
  for (const warning of parsed) {
    const event = object(object(warning, "warning").event, "event");
    if (MARINE_EVENTS.has(text(event.code, "event code"))) continue;
    const eventName: Bilingual = { en: text(event.en, "English event"), sv: optionalText(event.sv) };
    const shared = list(warning.descriptions, "warning descriptions");
    for (const area of list(warning.warningAreas, "warning areas")) {
      const parsedArea = readArea(object(area, "warning area"), eventName, shared);
      if (parsedArea) warnings.push(parsedArea);
    }
  }
  return warnings;
}

function readArea(area: Json, event: Bilingual, shared: unknown[]): SourceWarning | undefined {
  const code = text(object(area.warningLevel, "warning level").code, "warning level code");
  if (!(code in LEVELS)) throw new Error(`SMHI warning has an unknown level: ${code}`);
  const level = LEVELS[code];
  if (!level) return undefined;

  const sections = [...list(area.descriptions ?? [], "area descriptions"), ...shared].map((section) =>
    readSection(object(section, "description")),
  );
  const instruction = formatInstruction(sections, "en");
  const description =
    formatDescription(sections, "en") ||
    text(object(area.eventDescription, "event description").en, "English event description");
  const englishArea = areaName(area, "en");

  const svInstruction = formatInstruction(sections, "sv");
  const svDescription =
    formatDescription(sections, "sv") ||
    optionalText(object(area.eventDescription, "event description").sv) ||
    description;
  const swedish: WarningText = {
    event: event.sv ?? event.en,
    area: areaName(area, "sv") ?? englishArea,
    description: svDescription,
    ...(svInstruction ? { instruction: svInstruction } : {}),
    web: SMHI_WARNINGS_WEB_SV,
  };

  return {
    id: String(area.id),
    event: event.en,
    level,
    onset: time(area.approximateStart, "start"),
    ...(area.approximateEnd == null ? {} : { ends: time(area.approximateEnd, "end") }),
    issued: time(area.published, "publishing time"),
    area: englishArea,
    description,
    ...(instruction ? { instruction } : {}),
    web: SMHI_WARNINGS_WEB,
    translations: { sv: swedish },
    polygons: polygons(object(object(area.area, "area").geometry, "geometry")),
  };
}

function readSection(section: Json): Section {
  const title = object(section.title, "description title");
  const body = object(section.text, "description text");
  return {
    code: text(title.code, "description title code"),
    title: { en: text(title.en, "English description title"), sv: optionalText(title.sv) },
    text: { en: text(body.en, "English description"), sv: optionalText(body.sv) },
  };
}

function formatInstruction(sections: readonly Section[], lang: "en" | "sv"): string {
  return sections
    .filter((section) => section.code === INSTRUCTION_TITLE)
    .map((section) => section.text[lang] ?? section.text.en)
    .join("\n\n");
}

function formatDescription(sections: readonly Section[], lang: "en" | "sv"): string {
  return sections
    .filter((section) => section.code !== INSTRUCTION_TITLE)
    .map((section) => {
      const value = section.text[lang] ?? section.text.en;
      if (section.code === UNTITLED_DESCRIPTION) return value;
      return `${section.title[lang] ?? section.title.en}: ${value}`;
    })
    .join("\n\n");
}

function areaName(area: Json, lang: "en"): string;
function areaName(area: Json, lang: "sv"): string | undefined;
function areaName(area: Json, lang: "en" | "sv"): string | undefined {
  const name = area.areaName == null ? {} : object(area.areaName, "area name");
  const direct = optionalText(name[lang]);
  if (direct) return direct;
  const affected = list(area.affectedAreas ?? [], "affected areas").map((affectedArea) =>
    optionalText(object(affectedArea, "affected area")[lang]),
  );
  if (affected.length > 0 && affected.every((value): value is string => value !== undefined)) {
    return affected.join(", ");
  }
  return lang === "en" ? text(name.sv, "area name") : undefined;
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
  for (const hole of holes) {
    if (hole.length < 3) throw new Error("SMHI warning has a hole with fewer than 3 points");
  }
  return holes.length > 0 ? { outer, holes } : { outer };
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

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || value === "") throw new Error(`SMHI warning has no ${label}`);
  return value;
}
