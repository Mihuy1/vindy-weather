import { DAILY_PRECIPITATION_THRESHOLD_MM, type DailyPoint } from "@vindy/core";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { ConditionIcon } from "./ConditionIcon.tsx";

export interface DailyForecastProps {
  daily: DailyPoint[];
  timeZone: string;
}

const MAX_DAYS = 10;
const MODERATE_AMOUNT_MM = 1;
const HEAVY_AMOUNT_MM = 5;

type AmountLevel = "muted" | "light" | "moderate" | "heavy";

function amountLevel(mm: number): AmountLevel {
  if (mm >= HEAVY_AMOUNT_MM) return "heavy";
  if (mm >= MODERATE_AMOUNT_MM) return "moderate";
  if (mm >= DAILY_PRECIPITATION_THRESHOLD_MM) return "light";
  return "muted";
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export function DailyForecast({ daily, timeZone }: DailyForecastProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const headingId = useId();
  const days = daily.slice(0, MAX_DAYS);

  if (days.length === 0) return null;

  const precipitations = days.map((day) => format.precipitation({ amount: day.precipitation }));
  const hasPrecipitation = precipitations.some((item) => item !== null);

  const mins = days.map((day) => day.temperatureMin).filter((value): value is number => value !== undefined);
  const maxs = days.map((day) => day.temperatureMax).filter((value): value is number => value !== undefined);
  const overallMin = mins.length > 0 ? Math.min(...mins) : undefined;
  const overallMax = maxs.length > 0 ? Math.max(...maxs) : undefined;
  const span = overallMin !== undefined && overallMax !== undefined ? overallMax - overallMin : 0;

  return (
    <section className="card daily" aria-labelledby={headingId}>
      <h2 id={headingId}>{t("daily.heading", { count: days.length })}</h2>
      <ol className="daily-list">
        {days.map((day, index) => {
          const precip = precipitations[index];
          const hasRange =
            day.temperatureMin !== undefined &&
            day.temperatureMax !== undefined &&
            overallMin !== undefined &&
            overallMax !== undefined;
          const left = hasRange && span > 0 ? clampPercent(((day.temperatureMin! - overallMin) / span) * 100) : 0;
          const right = hasRange && span > 0 ? clampPercent(((overallMax - day.temperatureMax!) / span) * 100) : 0;

          return (
            <li key={day.date} className={hasPrecipitation ? "daily-row has-precip" : "daily-row"}>
              <span className={index === 0 ? "daily-day daily-today" : "daily-day"}>
                {index === 0 ? t("daily.today") : format.day(day.date, timeZone)}
              </span>
              <ConditionIcon condition={day.condition} isDaylight={true} size={32} />
              {hasPrecipitation && (
                <span
                  className="daily-precip"
                  aria-hidden={!precip}
                  data-amount-level={precip && day.precipitation !== undefined ? amountLevel(day.precipitation) : undefined}
                >
                  {precip?.amount ?? ""}
                </span>
              )}
              {day.temperatureMin !== undefined && (
                <span className="daily-min" aria-label={t("daily.low", { value: format.degrees(day.temperatureMin) })}>
                  {format.degrees(day.temperatureMin)}
                </span>
              )}
              {hasRange && (
                <span className="daily-bar" aria-hidden="true">
                  <span className="daily-bar-fill" style={{ left: `${left}%`, right: `${right}%` }} />
                </span>
              )}
              {day.temperatureMax !== undefined && (
                <span className="daily-max" aria-label={t("daily.high", { value: format.degrees(day.temperatureMax) })}>
                  {format.degrees(day.temperatureMax)}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
