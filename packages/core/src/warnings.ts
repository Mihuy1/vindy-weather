import type { Coordinates, SourceWarning, UiLanguage, Warning, WarningLevel, WarningPolygon } from "./types.ts";

export const WARNINGS_MAX_AGE = 10 * 60 * 1000;

const LEVEL_RANK: Readonly<Record<WarningLevel, number>> = { yellow: 1, orange: 2, red: 3 };

export function warningsExpiry(fetchedAt: Date, upstreamExpiresAt?: Date): Date {
  const latest = fetchedAt.getTime() + WARNINGS_MAX_AGE;
  const upstream = upstreamExpiresAt?.getTime();
  return new Date(upstream !== undefined && Number.isFinite(upstream) ? Math.min(latest, upstream) : latest);
}

export function warningInLanguage(warning: SourceWarning, language: UiLanguage = "en"): SourceWarning {
  const translated = warning.translations?.[language];
  if (!translated) {
    if (warning.translations === undefined) return warning;
    const { translations: _translations, ...rest } = warning;
    return rest;
  }
  const { translations: _translations, description: _description, instruction: _instruction, ...rest } = warning;
  return {
    ...rest,
    event: translated.event,
    area: translated.area,
    ...(translated.description !== undefined ? { description: translated.description } : {}),
    ...(translated.instruction ? { instruction: translated.instruction } : {}),
    web: translated.web,
  };
}

export function currentWarnings(warnings: readonly SourceWarning[], now: Date): SourceWarning[] {
  const replaced = new Set<string>();
  for (const warning of warnings) {
    for (const id of warning.replaces ?? []) replaced.add(id);
  }

  return warnings.filter(
    ({ id, ends }) => !replaced.has(id) && (ends === undefined || Date.parse(ends) > now.getTime()),
  );
}

export function warningsAt(
  warnings: readonly SourceWarning[],
  coordinates: Coordinates,
  now: Date,
  language: UiLanguage = "en",
  regionsHere?: ReadonlySet<string>,
): Warning[] {
  const nowMs = now.getTime();
  const byKey = new Map<string, Warning>();
  for (const warning of currentWarnings(warnings, now)) {
    if (!appliesAt(warning, coordinates, regionsHere)) continue;
    const localized = withoutArea(warningInLanguage(warning, language));
    const key = `${localized.event}\u0000${localized.level}\u0000${Date.parse(localized.onset)}\u0000${localized.ends === undefined ? "" : Date.parse(localized.ends)}`;
    const kept = byKey.get(key);
    if (kept && Date.parse(kept.issued) >= Date.parse(localized.issued)) continue;
    byKey.set(key, localized);
  }

  return [...byKey.values()].sort((a, b) => {
    const aActive = Date.parse(a.onset) <= nowMs;
    const bActive = Date.parse(b.onset) <= nowMs;
    if (aActive !== bActive) return aActive ? -1 : 1;
    const byOnset = Date.parse(a.onset) - Date.parse(b.onset);
    if (byOnset !== 0) return byOnset;
    return LEVEL_RANK[b.level] - LEVEL_RANK[a.level];
  });
}

function appliesAt(
  { id, polygons, regionCodes }: SourceWarning,
  coordinates: Coordinates,
  regionsHere: ReadonlySet<string> | undefined,
): boolean {
  if (!polygons && !regionCodes) return true;
  if (regionCodes && !regionsHere) throw new Error(`Warning ${id} needs a region lookup`);
  return (
    (polygons?.some((polygon) => contains(polygon, coordinates)) ?? false) ||
    (regionCodes?.some((code) => regionsHere?.has(code)) ?? false)
  );
}

function withoutArea(warning: SourceWarning): Warning {
  const { polygons: _polygons, regionCodes: _regionCodes, translations: _translations, ...rest } = warning;
  return rest;
}

function contains(polygon: WarningPolygon, { lat, lon }: Coordinates): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [latI, lonI] = polygon[i]!;
    const [latJ, lonJ] = polygon[j]!;
    if (latI > lat !== latJ > lat && lon < ((lonJ - lonI) * (lat - latI)) / (latJ - latI) + lonI) {
      inside = !inside;
    }
  }
  return inside;
}
