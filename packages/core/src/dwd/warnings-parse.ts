import type { SourceWarning, WarningLevel } from "../types.ts";

const LEVELS: Readonly<Record<string, WarningLevel>> = {
  minor: "yellow",
  moderate: "orange",
  severe: "red",
  extreme: "red",
};

// An all-clear says a danger has passed; it isn't a warning.
const ALL_CLEAR = "allclear";

export const DWD_WARNINGS_WEB = "https://www.dwd.de/EN/weather/warnings/warnings_node.html";

type BrightSkyAlert = Record<string, unknown>;

export function parseBrightSkyAlerts(json: string): SourceWarning[] {
  const parsed = JSON.parse(json) as { alerts?: unknown; location?: unknown };
  if (!Array.isArray(parsed.alerts)) throw new Error("Bright Sky alerts response has no alerts");
  const alerts = parsed.alerts as BrightSkyAlert[];
  if (alerts.length === 0) return [];
  const location = parsed.location as { name?: unknown } | null | undefined;
  if (typeof location?.name !== "string" || location.name.trim() === "") {
    throw new Error("Bright Sky alerts response has no municipality name");
  }
  const area = location.name.trim();
  return alerts.flatMap((alert): SourceWarning[] => {
    if (typeof alert !== "object" || alert === null) throw new Error("Bright Sky alert is not an object");
    if (alert.status !== "actual" || alert.response_type === ALL_CLEAR) return [];
    const severity = text(alert, "severity");
    const level = LEVELS[severity];
    if (level === undefined) throw new Error(`Bright Sky alert has an unknown severity: ${severity}`);
    const expires = optionalText(alert, "expires");
    const instruction = optionalText(alert, "instruction_en");
    return [
      {
        id: id(alert),
        event: text(alert, "event_en"),
        level,
        onset: time(text(alert, "onset")),
        ...(expires === undefined ? {} : { ends: time(expires) }),
        issued: time(text(alert, "effective")),
        area,
        description: text(alert, "description_en"),
        ...(instruction ? { instruction } : {}),
        web: DWD_WARNINGS_WEB,
      },
    ];
  });
}

function id(alert: BrightSkyAlert): string {
  const value = alert.alert_id;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  throw new Error("Bright Sky alert has no alert_id");
}

function optionalText(alert: BrightSkyAlert, key: string): string | undefined {
  const value = alert[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`Bright Sky alert has a garbled ${key}`);
  return value.trim() === "" ? undefined : value;
}

function text(alert: BrightSkyAlert, key: string): string {
  const value = optionalText(alert, key);
  if (value === undefined) throw new Error(`Bright Sky alert has no ${key}`);
  return value;
}

function time(value: string): string {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`Bright Sky alert has a garbled time: ${value}`);
  return new Date(ms).toISOString();
}
