import { SourceUnavailableError } from "../errors.ts";
import { roundCoordinates } from "../etiquette.ts";
import { NATIONAL_WARNINGS_KINDS } from "../policy.ts";
import type { Coordinates, FetchContext, PointWarningsAdapter, SourceWarnings, UiLanguage } from "../types.ts";
import { warningsExpiry } from "../warnings.ts";
import { parseMetnoAlertCap, parseMetnoWarnings, type MetnoAlertCap } from "./warnings-parse.ts";

const ENDPOINT = "https://api.met.no/weatherapi/metalerts/2.0/current.json";
const CAP_ENDPOINT = "https://api.met.no/weatherapi/metalerts/2.0/current";
const TIMEOUT_MS = 10_000;

export type MetnoWarningsLanguage = "en" | "no";

export function metnoWarningsLanguage(language: UiLanguage = "en"): MetnoWarningsLanguage {
  return language === "nb" ? "no" : "en";
}

export function metnoWarningsUrl(coordinates: Coordinates, language: UiLanguage = "en"): string {
  const { lat, lon } = roundCoordinates(coordinates);
  const url = new URL(ENDPOINT);
  url.search = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    lang: metnoWarningsLanguage(language),
  }).toString();
  return url.toString();
}

export function metnoAlertCapUrl(id: string): string {
  const url = new URL(CAP_ENDPOINT);
  url.search = new URLSearchParams({ cap: id }).toString();
  return url.toString();
}

async function get(url: string, ctx: FetchContext): Promise<{ body: string; expires: string | null }> {
  let status: number;
  let body: string;
  let expires: string | null;
  try {
    const response = await ctx.fetch(url, {
      headers: { "User-Agent": ctx.userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    expires = response.headers.get("Expires");
    body = await response.text();
  } catch (cause) {
    throw new SourceUnavailableError("metno", "MET Norway isn't responding", { cause });
  }
  if (status < 200 || status >= 300) {
    throw new SourceUnavailableError("metno", `MET Norway answered with HTTP ${status}`);
  }
  return { body, expires };
}

async function fetchMetnoWarnings(
  coordinates: Coordinates,
  ctx: FetchContext,
  language: UiLanguage = "en",
): Promise<SourceWarnings> {
  const fetchedAt = ctx.now();
  const { body, expires } = await get(metnoWarningsUrl(coordinates, language), ctx);

  let alerts;
  try {
    alerts = parseMetnoWarnings(body);
  } catch (cause) {
    throw new SourceUnavailableError("metno", "MET Norway's warnings couldn't be parsed", { cause });
  }

  const caps = new Map<string, MetnoAlertCap>();
  await Promise.all(
    alerts.map(async (alert) => {
      const cap = await get(metnoAlertCapUrl(alert.id), ctx);
      try {
        caps.set(alert.id, parseMetnoAlertCap(cap.body));
      } catch (cause) {
        throw new SourceUnavailableError("metno", "MET Norway's warning couldn't be parsed", { cause });
      }
    }),
  );

  const cancelled = new Set<string>();
  for (const alert of alerts) {
    const cap = caps.get(alert.id)!;
    if (alert.cancel) for (const id of cap.references) cancelled.add(id);
  }

  const warnings = alerts.flatMap((alert) => {
    if (alert.cancel || cancelled.has(alert.id)) return [];
    const { warning } = alert;
    const { sent, references } = caps.get(alert.id)!;
    return [{ ...warning, issued: sent, ...(references.length > 0 ? { replaces: references } : {}) }];
  });

  const upstreamExpiresAt = expires === null ? undefined : new Date(expires);
  return {
    source: "metno",
    warnings,
    fetchedAt: fetchedAt.toISOString(),
    expiresAt: warningsExpiry(fetchedAt, upstreamExpiresAt).toISOString(),
  };
}

export const metnoWarnings: PointWarningsAdapter = {
  id: "metno",
  kind: NATIONAL_WARNINGS_KINDS.metno,
  requestLanguage: metnoWarningsLanguage,
  fetchWarnings: fetchMetnoWarnings,
};
