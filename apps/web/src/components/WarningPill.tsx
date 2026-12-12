import { useQuery } from "@tanstack/react-query";
import type { WarningsResponse } from "@vindy/api";
import { WARNINGS_MAX_AGE, type Warning, type WarningLevel } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { useServices, useUiLanguage } from "../AppContext.tsx";
import { useMinuteClock } from "../clock.ts";
import { warningsQuery, type WarningsTarget } from "../query.ts";
import { hasEnded, WarningTriangle } from "./Warnings.tsx";

const EVENT_SLOT = "\u0000";

const LEVEL_RANK: Record<WarningLevel, number> = { yellow: 1, orange: 2, red: 3 };

export interface CurrentWarnings {
  level: WarningLevel;
  warnings: [Warning, ...Warning[]];
}

export function currentWarnings(data: WarningsResponse | undefined, now: Date): CurrentWarnings | undefined {
  if (!data || !("fetchedAt" in data)) return undefined;
  if (now.getTime() >= Date.parse(data.fetchedAt) + WARNINGS_MAX_AGE) return undefined;
  const current = data.warnings.filter((warning) => !hasEnded(warning, now));
  const [first, ...rest] = current;
  if (!first) return undefined;
  const level = current.reduce((highest, warning) =>
    LEVEL_RANK[warning.level] > LEVEL_RANK[highest.level] ? warning : highest,
  ).level;
  return { level, warnings: [first, ...rest] };
}

export function WarningPill({ place }: { place: WarningsTarget }) {
  const { t } = useTranslation();
  const { api, now } = useServices();
  const clock = useMinuteClock();
  const lang = useUiLanguage();
  const { data } = useQuery({ ...warningsQuery(api, now, place, lang), enabled: false });
  const current = currentWarnings(data, clock);
  if (!current) return null;

  const { level, warnings } = current;
  const more = warnings.length - 1;
  const [before = "", after = ""] =
    more > 0 ? t("warnings.pill", { event: EVENT_SLOT, count: more }).split(EVENT_SLOT) : [];

  return (
    <span className="warn-pill" data-warning-level={level}>
      <WarningTriangle size={11} />
      <span className="warn-pill-tx">
        <span className="visually-hidden">{t(`warnings.level.${level}`)}: </span>
        {before && <span className="warn-pill-more">{before}</span>}
        <span className="warn-pill-event">{warnings[0].event}</span>
        {after && <span className="warn-pill-more">{after}</span>}
      </span>
    </span>
  );
}
