import type { Coordinates, SourceWarning, Warning, WarningLevel, WarningPolygon } from "./types.ts";

export const WARNINGS_MAX_AGE = 10 * 60 * 1000;

const LEVEL_RANK: Readonly<Record<WarningLevel, number>> = { yellow: 1, orange: 2, red: 3 };

export function warningsExpiry(fetchedAt: Date, upstreamExpiresAt?: Date): Date {
  const latest = fetchedAt.getTime() + WARNINGS_MAX_AGE;
  const upstream = upstreamExpiresAt?.getTime();
  return new Date(upstream !== undefined && Number.isFinite(upstream) ? Math.min(latest, upstream) : latest);
}

export function warningsAt(warnings: readonly SourceWarning[], coordinates: Coordinates, now: Date): Warning[] {
  const nowMs = now.getTime();
  const replaced = new Set<string>();
  for (const warning of warnings) {
    for (const id of warning.replaces ?? []) replaced.add(id);
  }

  const byKey = new Map<string, Warning>();
  for (const warning of warnings) {
    if (warning.ends !== undefined && Date.parse(warning.ends) <= nowMs) continue;
    if (replaced.has(warning.id)) continue;
    if (warning.polygons && !warning.polygons.some((polygon) => contains(polygon, coordinates))) continue;
    const key = `${warning.event}\u0000${warning.level}\u0000${Date.parse(warning.onset)}\u0000${warning.ends === undefined ? "" : Date.parse(warning.ends)}`;
    const kept = byKey.get(key);
    if (kept && Date.parse(kept.issued) >= Date.parse(warning.issued)) continue;
    byKey.set(key, withoutPolygons(warning));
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

function withoutPolygons(warning: SourceWarning): Warning {
  const { polygons: _polygons, ...rest } = warning;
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
