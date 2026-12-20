import type { SourceWarning, WarningLevel, WarningPolygon, WarningRing } from "../types.ts";
import { hasSeaGeocode } from "./region-lookup.ts";

const LEVELS: Readonly<Partial<Record<string, WarningLevel>>> = {
  yellow: "yellow",
  orange: "orange",
  red: "red",
};

export interface MeteoalarmGeocode {
  name: string;
  value: string;
}

export interface MeteoalarmParseOptions {
  now: Date;
  isLand?: ((areaDesc: string) => boolean) | undefined;
  aliases?: ReadonlyMap<string, string> | undefined;
  regionCodes?: ((geocodes: readonly MeteoalarmGeocode[]) => string[]) | undefined;
}

export interface UnresolvedMeteoalarmArea {
  area: string;
  geocodes: MeteoalarmGeocode[];
}

export class UnresolvedMeteoalarmAreasError extends Error {
  override name = "UnresolvedMeteoalarmAreasError";
  readonly areas: readonly UnresolvedMeteoalarmArea[];
  constructor(areas: readonly UnresolvedMeteoalarmArea[]) {
    const codes = areas.map(({ area, geocodes }) => `${area} (${geocodes.map((g) => `${g.name}:${g.value}`).join(", ")})`);
    super(`MeteoAlarm warnings for land areas without a known region: ${codes.join("; ")}`);
    this.areas = areas;
  }
}

interface Entry {
  xml: string;
  level: WarningLevel;
  endsAt: number;
  polygons: string[];
  geocodes: MeteoalarmGeocode[];
}

interface Group {
  id: string;
  area: string;
  sea: boolean;
  entries: Entry[];
}

export function parseMeteoalarmWarnings(
  xml: string,
  options: MeteoalarmParseOptions,
): { warnings: SourceWarning[]; resolutionExpiresAt?: Date } {
  const feed = element(xml, "feed", 0);
  if (!feed) throw new Error("MeteoAlarm's response is not an Atom feed");
  const groups = new Map<string, Group>();
  for (const entry of blocks(xml.slice(feed.start, feed.end), "entry")) readEntry(entry, groups, options);

  const warnings: SourceWarning[] = [];
  const unresolved = new Map<string, UnresolvedMeteoalarmArea>();
  let resolutionExpiresAt = Infinity;
  for (const group of groups.values()) {
    if (group.sea || group.entries.length === 0) continue;
    const resolved = resolve(group, options.regionCodes);
    if (resolved) {
      warnings.push(resolved.warning);
      resolutionExpiresAt = Math.min(resolutionExpiresAt, resolved.expiresAt);
    } else {
      for (const { geocodes } of group.entries) {
        unresolved.set(`${group.area}\u0000${JSON.stringify(geocodes)}`, { area: group.area, geocodes });
      }
    }
  }
  if (unresolved.size > 0) throw new UnresolvedMeteoalarmAreasError([...unresolved.values()]);
  return {
    warnings,
    ...(Number.isFinite(resolutionExpiresAt) && { resolutionExpiresAt: new Date(resolutionExpiresAt) }),
  };
}

function readEntry(xml: string, groups: Map<string, Group>, { now, isLand, aliases }: MeteoalarmParseOptions): void {
  if (required(xml, "cap:status") !== "Actual") return;
  if (required(xml, "cap:message_type") === "Cancel") return;
  const title = required(xml, "title");
  const colour = /^\S+/.exec(title)![0].toLowerCase();
  if (colour === "green") return;

  const area = required(xml, "cap:areaDesc");
  if (isLand && !isLand(area)) return;
  const id = required(xml, "cap:identifier");
  const key = `${id}\u0000${area}`;
  let group = groups.get(key);
  if (!group) {
    group = { id, area, sea: false, entries: [] };
    groups.set(key, group);
  }

  const geocodes = blocks(xml, "cap:geocode").flatMap(geocodePairs);
  if (hasSeaGeocode(geocodes, aliases)) group.sea = true;
  if (group.sea) return;

  const expires = optional(xml, "cap:expires");
  const endsAt = expires ? timestamp(expires, "cap:expires") : Infinity;
  if (endsAt <= now.getTime()) return;

  const warningLevel = LEVELS[colour];
  if (!Object.hasOwn(LEVELS, colour) || !warningLevel) throw new Error(`MeteoAlarm entry has an unknown colour in its title: ${title}`);
  const polygons = blocks(xml, "cap:polygon");
  if (polygons.length === 0 && geocodes.length === 0) {
    throw new Error(`MeteoAlarm entry for ${area} has neither a polygon nor a geocode`);
  }
  group.entries.push({ xml, level: warningLevel, endsAt, polygons, geocodes });
}

function resolve(
  group: Group,
  regionCodes: MeteoalarmParseOptions["regionCodes"],
): { warning: SourceWarning; expiresAt: number } | undefined {
  const polygonEntries = group.entries.filter(({ polygons }) => polygons.length > 0);
  if (polygonEntries.length > 0) {
    const resolved = polygonEntries.map((entry) => ({ entry, polygons: entry.polygons.map((block) => polygon(text(block))) }));
    return buildResolvedWarning(group, resolved.map(({ entry }) => entry), {
      polygons: [...new Set(resolved.flatMap(({ polygons }) => polygons))],
    });
  }
  const resolved = group.entries.flatMap((entry) => {
    const codes = regionCodes?.(entry.geocodes) ?? [];
    return codes.length === 0 ? [] : [{ entry, codes }];
  });
  if (resolved.length === 0) return undefined;
  return buildResolvedWarning(group, resolved.map(({ entry }) => entry), {
    regionCodes: [...new Set(resolved.flatMap(({ codes }) => codes))],
  });
}

function buildResolvedWarning(
  group: Group,
  entries: readonly Entry[],
  areaGeometry: Pick<SourceWarning, "polygons" | "regionCodes">,
): { warning: SourceWarning; expiresAt: number } {
  const first = entries[0]!;
  const firstExpiry = entries.reduce((earliest, entry) => Math.min(earliest, entry.endsAt), Infinity);
  const hasLaterEntry = group.entries.some(({ endsAt }) => endsAt > firstExpiry);
  const issued = time(required(first.xml, "cap:sent"), "cap:sent");
  const onset = optional(first.xml, "cap:onset");
  return {
    expiresAt: hasLaterEntry ? firstExpiry : Infinity,
    warning: {
      id: group.id,
      event: required(first.xml, "cap:event"),
      level: first.level,
      onset: onset ? time(onset, "cap:onset") : issued,
      ...(Number.isFinite(first.endsAt) && { ends: new Date(first.endsAt).toISOString() }),
      issued,
      area: group.area,
      web: areaLink(first.xml, group.area),
      ...areaGeometry,
    },
  };
}

function areaLink(entry: string, area: string): string {
  for (const match of entry.matchAll(/<link\b[^>]*\bhref="([^"]*)"/g)) {
    const href = decode(match[1]!);
    if (/^https:\/\/(www\.)?meteoalarm\.org\/?\?(geocode|polygon)=/.test(href)) return href;
  }
  throw new Error(`MeteoAlarm entry for ${area} has no link to its area`);
}

function geocodePairs(block: string): MeteoalarmGeocode[] {
  const names = blocks(block, "valueName").map((name) => text(name).trim());
  const values = blocks(block, "value").map((value) => text(value).trim());
  if (names.length === 0 || names.length !== values.length || [...names, ...values].includes("")) {
    throw new Error("MeteoAlarm entry has a garbled geocode");
  }
  return names.map((name, i) => ({ name, value: values[i]! }));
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

function timestamp(text: string, tag: string): number {
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) throw new Error(`MeteoAlarm entry has a garbled ${tag}: ${text}`);
  return ms;
}

function time(text: string, tag: string): string {
  return new Date(timestamp(text, tag)).toISOString();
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
