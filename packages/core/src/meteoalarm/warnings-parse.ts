import type { SourceWarning, WarningLevel, WarningPolygon, WarningRing } from "../types.ts";

const LEVELS: Readonly<Record<string, WarningLevel | null>> = {
  green: null,
  yellow: "yellow",
  orange: "orange",
  red: "red",
};

export interface MeteoalarmGeocode {
  name: string;
  value: string;
}

export interface MeteoalarmParseOptions {
  isLand?: ((areaDesc: string) => boolean) | undefined;
  regionPolygons?: ((geocodes: readonly MeteoalarmGeocode[]) => WarningPolygon[] | "sea" | undefined) | undefined;
}

interface Area {
  warning: SourceWarning & { polygons: WarningPolygon[] };
  fromPolygon: boolean;
}

export function parseMeteoalarmWarnings(xml: string, options: MeteoalarmParseOptions = {}): SourceWarning[] {
  const feed = element(xml, "feed", 0);
  if (!feed) throw new Error("MeteoAlarm's response is not an Atom feed");
  const areas = new Map<string, Area | "sea">();
  for (const entry of blocks(xml.slice(feed.start, feed.end), "entry")) readEntry(entry, options, areas);
  return [...areas.values()].flatMap((area) => area === "sea" ? [] : [area.warning]);
}

function readEntry(entry: string, { isLand, regionPolygons }: MeteoalarmParseOptions, areas: Map<string, Area | "sea">): void {
  if (required(entry, "cap:status") !== "Actual") return;
  if (required(entry, "cap:message_type") === "Cancel") return;
  const warningLevel = level(required(entry, "title"));
  if (warningLevel === null) return;

  const area = required(entry, "cap:areaDesc");
  const id = required(entry, "cap:identifier");
  const key = `${id}\u0000${area}`;
  const kept = areas.get(key);
  if (kept === "sea") return;
  const inlinePolygons = blocks(entry, "cap:polygon").map((block) => polygon(text(block)));
  const fromPolygon = inlinePolygons.length > 0;
  let polygons: WarningPolygon[] | undefined;
  if (fromPolygon) {
    if (isLand && !isLand(area)) return;
    polygons = inlinePolygons;
  } else {
    const geocodes = blocks(entry, "cap:geocode").map(geocode);
    if (geocodes.length === 0) throw new Error(`MeteoAlarm entry for ${area} has neither a polygon nor a geocode`);
    const resolved = regionPolygons?.(geocodes);
    if (resolved === "sea") {
      areas.set(key, "sea");
      return;
    }
    polygons = resolved;
    if (polygons === undefined || polygons.length === 0) return;
  }

  if (kept) {
    if (kept.fromPolygon && !fromPolygon) return;
    if (kept.fromPolygon === fromPolygon) {
      kept.warning.polygons.push(...polygons);
      return;
    }
  }

  const issued = time(required(entry, "cap:sent"), "cap:sent");
  const onset = optional(entry, "cap:onset");
  const expires = optional(entry, "cap:expires");
  areas.set(key, {
    fromPolygon,
    warning: {
      id,
      event: required(entry, "cap:event"),
      level: warningLevel,
      onset: onset ? time(onset, "cap:onset") : issued,
      ...(expires ? { ends: time(expires, "cap:expires") } : {}),
      issued,
      area,
      web: areaLink(entry, area),
      polygons,
    },
  });
}

function level(title: string): WarningLevel | null {
  const colour = /^\S+/.exec(title)![0].toLowerCase();
  if (!Object.hasOwn(LEVELS, colour)) throw new Error(`MeteoAlarm entry has an unknown colour in its title: ${title}`);
  return LEVELS[colour]!;
}

function areaLink(entry: string, area: string): string {
  for (const match of entry.matchAll(/<link\b[^>]*\bhref="([^"]*)"/g)) {
    const href = decode(match[1]!);
    if (/^https:\/\/(www\.)?meteoalarm\.org\/?\?(geocode|polygon)=/.test(href)) return href;
  }
  throw new Error(`MeteoAlarm entry for ${area} has no link to its area`);
}

function geocode(block: string): MeteoalarmGeocode {
  return { name: required(block, "valueName"), value: required(block, "value") };
}

function polygon(text: string): WarningPolygon {
  const points = text.trim().split(/\s+/);
  if (points.length < 3) throw new Error("MeteoAlarm entry has a polygon with fewer than 3 points");
  const outer: WarningRing = points.map((point) => {
    const comma = point.indexOf(",");
    const lat = Number(point.slice(0, comma));
    const lon = Number(point.slice(comma + 1));
    if (comma === -1 || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error(`MeteoAlarm entry has a garbled polygon point: ${point}`);
    }
    return [lat, lon];
  });
  return { outer };
}

function time(text: string, tag: string): string {
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) throw new Error(`MeteoAlarm entry has a garbled ${tag}: ${text}`);
  return new Date(ms).toISOString();
}

const OPENING_TAGS = new Map<string, RegExp>();

function element(xml: string, tag: string, from: number): { start: number; end: number; next: number } | undefined {
  let opening = OPENING_TAGS.get(tag);
  if (!opening) {
    opening = new RegExp(`<${tag}(?=[\\s/>])[^>]*>`, "g");
    OPENING_TAGS.set(tag, opening);
  }
  opening.lastIndex = from;
  const match = opening.exec(xml);
  if (!match) return undefined;
  const start = match.index + match[0].length;
  if (match[0].endsWith("/>")) return { start, end: start, next: start };
  const close = `</${tag}>`;
  const end = xml.indexOf(close, start);
  if (end === -1) throw new Error(`MeteoAlarm's feed has no ${close}`);
  return { start, end, next: end + close.length };
}

function blocks(xml: string, tag: string): string[] {
  const found: string[] = [];
  for (let at = element(xml, tag, 0); at; at = element(xml, tag, at.next)) found.push(xml.slice(at.start, at.end));
  return found;
}

function optional(xml: string, tag: string): string | undefined {
  const at = element(xml, tag, 0);
  return at && text(xml.slice(at.start, at.end)).trim();
}

function required(xml: string, tag: string): string {
  const value = optional(xml, tag);
  if (value === undefined || value === "") throw new Error(`MeteoAlarm entry has no ${tag}`);
  return value;
}

function text(raw: string): string {
  if (!raw.includes("<![CDATA[")) return decode(raw);
  let result = "";
  let from = 0;
  while (true) {
    const start = raw.indexOf("<![CDATA[", from);
    if (start === -1) return result + decode(raw.slice(from));
    const end = raw.indexOf("]]>", start);
    if (end === -1) throw new Error("MeteoAlarm's feed has an unclosed CDATA section");
    result += decode(raw.slice(from, start)) + raw.slice(start + "<![CDATA[".length, end);
    from = end + "]]>".length;
  }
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
