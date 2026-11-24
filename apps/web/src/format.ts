const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function formatCelsius(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "unit", unit: "celsius", maximumFractionDigits: 0 }).format(value);
}

export function formatAgo(fetchedAt: string, now: Date, locale: string): string | undefined {
  const elapsed = now.getTime() - Date.parse(fetchedAt);
  if (!Number.isFinite(elapsed) || elapsed < MINUTE_MS) return undefined;
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  if (elapsed < HOUR_MS) return relative.format(-Math.floor(elapsed / MINUTE_MS), "minute");
  if (elapsed < DAY_MS) return relative.format(-Math.floor(elapsed / HOUR_MS), "hour");
  return relative.format(-Math.floor(elapsed / DAY_MS), "day");
}

export function formatCountry(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
