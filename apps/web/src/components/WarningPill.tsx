import { useQuery } from "@tanstack/react-query";
import { WARNINGS_MAX_AGE, type WarningLevel } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { useServices } from "../AppContext.tsx";
import { useMinuteClock } from "../clock.ts";
import { warningsQuery, type WarningsTarget } from "../query.ts";
import { WarningTriangle } from "./Warnings.tsx";

const LEVEL_RANK: Record<WarningLevel, number> = { yellow: 1, orange: 2, red: 3 };

export function WarningPill({ place }: { place: WarningsTarget }) {
  const { t } = useTranslation();
  const { api, now } = useServices();
  const clock = useMinuteClock();
  const { data } = useQuery({ ...warningsQuery(api, now, place), enabled: false });

  if (!data || !("fetchedAt" in data)) return null;
  if (clock.getTime() >= Date.parse(data.fetchedAt) + WARNINGS_MAX_AGE) return null;
  const current = data.warnings.filter((warning) => Date.parse(warning.ends) > clock.getTime());
  const [first] = current;
  if (!first) return null;

  const level = current.reduce((highest, warning) =>
    LEVEL_RANK[warning.level] > LEVEL_RANK[highest.level] ? warning : highest,
  ).level;
  const more = current.length - 1;

  return (
    <span className="warn-pill" data-warning-level={level}>
      <WarningTriangle size={11} />
      <span className="warn-pill-tx">
        <span className="visually-hidden">{t(`warnings.level.${level}`)}: </span>
        {more > 0 ? t("warnings.pill", { event: first.event, count: more }) : first.event}
      </span>
    </span>
  );
}
