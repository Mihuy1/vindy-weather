import type { SourceWarning, UiLanguage, WarningLevel, WarningPolygon, WarningRing, WarningText } from "../types.ts";

const LEVELS: ReadonlySet<string> = new Set<WarningLevel>(["yellow", "orange", "red"]);

type FmiLanguage = "en" | "fi" | "sv";

interface TranslatedInfo {
  event: string;
  description: string;
  instruction?: string;
  web: string;
  areas: string[];
}

export function parseFmiWarnings(xml: string): SourceWarning[] {
  if (!xml.includes("<feed")) throw new Error("FMI warnings response is not an Atom feed");
  const warnings: SourceWarning[] = [];
  const cancelled = new Set<string>();
  let from = 0;
  while (true) {
    const start = xml.indexOf("<alert", from);
    if (start === -1) break;
    const end = xml.indexOf("</alert>", start);
    if (end === -1) throw new Error("FMI warnings feed has an unclosed alert");
    from = end + "</alert>".length;
    readAlert(xml.slice(start, end), warnings, cancelled);
  }
  return cancelled.size === 0 ? warnings : warnings.filter((warning) => !cancelled.has(warning.id));
}

function readAlert(alert: string, warnings: SourceWarning[], cancelled: Set<string>): void {
  const id = required(alert, "identifier");
  if (required(alert, "status") !== "Actual") return;
  const references = optional(alert, "references");
  const replaces = references === undefined ? [] : referencedIds(references);
  if (required(alert, "msgType") === "Cancel") {
    for (const reference of replaces) cancelled.add(reference);
    return;
  }
  const issued = time(required(alert, "sent"));
  const infos = infosByLanguage(alert);
  const info = infos.en;
  if (info === undefined || isSeaArea(info)) return;

  const onset = time(optional(info, "onset") ?? optional(info, "effective") ?? issued);
  const ends = time(required(info, "expires"));
  const instruction = optional(info, "instruction");
  const shared: SourceWarning = {
    id,
    ...(replaces.length > 0 ? { replaces } : {}),
    event: required(info, "event"),
    level: level(info),
    onset,
    ends,
    issued,
    area: "",
    description: required(info, "description"),
    ...(instruction ? { instruction } : {}),
    web: required(info, "web"),
  };

  const fi = infos.fi ? readTranslatedInfo(infos.fi) : undefined;
  const sv = infos.sv ? readTranslatedInfo(infos.sv) : undefined;

  let areaIndex = 0;
  for (const area of blocks(info, "area")) {
    const polygons = blocks(area, "polygon").map(polygon);
    if (polygons.length === 0) continue;
    const englishArea = required(area, "areaDesc");
    const translations = buildTranslations(fi, sv, areaIndex, englishArea);
    warnings.push({
      ...shared,
      area: englishArea,
      ...(translations ? { translations } : {}),
      polygons,
    });
    areaIndex += 1;
  }
}

function infosByLanguage(alert: string): Partial<Record<FmiLanguage, string>> {
  const byLanguage: Partial<Record<FmiLanguage, string>> = {};
  for (const info of blocks(alert, "info")) {
    const language = optional(info, "language");
    if (language?.startsWith("en")) byLanguage.en ??= info;
    else if (language?.startsWith("fi")) byLanguage.fi ??= info;
    else if (language?.startsWith("sv")) byLanguage.sv ??= info;
  }
  return byLanguage;
}

function readTranslatedInfo(info: string): TranslatedInfo {
  const instruction = optional(info, "instruction");
  const areas: string[] = [];
  for (const area of blocks(info, "area")) {
    if (!area.includes("<polygon>")) continue;
    areas.push(required(area, "areaDesc"));
  }
  return {
    event: required(info, "event"),
    description: required(info, "description"),
    ...(instruction ? { instruction } : {}),
    web: required(info, "web"),
    areas,
  };
}

function buildTranslations(
  fi: TranslatedInfo | undefined,
  sv: TranslatedInfo | undefined,
  areaIndex: number,
  fallbackArea: string,
): Partial<Record<UiLanguage, WarningText>> | undefined {
  if (!fi && !sv) return undefined;
  const translations: Partial<Record<UiLanguage, WarningText>> = {};
  if (fi) translations.fi = toWarningText(fi, areaIndex, fallbackArea);
  if (sv) translations.sv = toWarningText(sv, areaIndex, fallbackArea);
  return translations;
}

function toWarningText(info: TranslatedInfo, areaIndex: number, fallbackArea: string): WarningText {
  return {
    event: info.event,
    area: info.areas[areaIndex] ?? fallbackArea,
    description: info.description,
    ...(info.instruction ? { instruction: info.instruction } : {}),
    web: info.web,
  };
}

function isSeaArea(info: string): boolean {
  return blocks(info, "eventCode").some((code) => optional(code, "value")?.startsWith("sea"));
}

function level(info: string): WarningLevel {
  for (const parameter of blocks(info, "parameter")) {
    if (optional(parameter, "valueName") !== "color") continue;
    const color = required(parameter, "value").toLowerCase();
    if (!LEVELS.has(color)) throw new Error(`FMI warning has an unknown colour: ${color}`);
    return color as WarningLevel;
  }
  throw new Error("FMI warning has no colour");
}

function referencedIds(references: string): string[] {
  return references.split(/\s+/).flatMap((reference) => {
    const id = reference.split(",")[1];
    return id ? [id] : [];
  });
}

function polygon(text: string): WarningPolygon {
  const points = text.trim().split(/\s+/);
  if (points.length < 3) throw new Error("FMI warning has a polygon with fewer than 3 points");
  const outer: WarningRing = points.map((point) => {
    const comma = point.indexOf(",");
    const lat = Number(point.slice(0, comma));
    const lon = Number(point.slice(comma + 1));
    if (comma === -1 || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`FMI warning has a garbled polygon point: ${point}`);
    }
    return [lat, lon];
  });
  return { outer };
}

function time(text: string): string {
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) throw new Error(`FMI warning has a garbled time: ${text}`);
  return new Date(ms).toISOString();
}

function blocks(xml: string, tag: string): string[] {
  const open = `<${tag}>`;
  const close = `</${tag}>`;
  const found: string[] = [];
  let from = 0;
  while (true) {
    const start = xml.indexOf(open, from);
    if (start === -1) return found;
    const end = xml.indexOf(close, start + open.length);
    if (end === -1) throw new Error(`FMI warnings feed has no ${close}`);
    found.push(xml.slice(start + open.length, end));
    from = end + close.length;
  }
}

function optional(xml: string, tag: string): string | undefined {
  const open = `<${tag}>`;
  const start = xml.indexOf(open);
  if (start === -1) return undefined;
  const end = xml.indexOf(`</${tag}>`, start + open.length);
  if (end === -1) throw new Error(`FMI warnings feed has no </${tag}>`);
  return decode(xml.slice(start + open.length, end).trim());
}

function required(xml: string, tag: string): string {
  const value = optional(xml, tag);
  if (value === undefined || value === "") throw new Error(`FMI warning has no ${tag}`);
  return value;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity: string) => {
    if (entity[0] !== "#") return ENTITIES[entity.toLowerCase()]!;
    const code = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return String.fromCodePoint(code);
  });
}
