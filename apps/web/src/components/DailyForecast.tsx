import {
  DAILY_PRECIPITATION_THRESHOLD_MM,
  intervalHasEnded,
  type DailyPoint,
  type ForecastInterval,
} from "@vindy/core";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { localDateKey } from "../format.ts";
import { useLargerScreen } from "../viewport.ts";
import { ConditionIcon } from "./ConditionIcon.tsx";
import { DaySheet } from "./DaySheet.tsx";

export interface DailyForecastProps {
  daily: DailyPoint[];
  intervals?: ForecastInterval[];
  timeZone: string;
  now: Date;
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

function groupIntervalsByDate(
  intervals: readonly ForecastInterval[],
  timeZone: string,
  now: Date,
): Map<string, ForecastInterval[]> {
  const byDate = new Map<string, ForecastInterval[]>();
  for (const interval of intervals) {
    if (intervalHasEnded(interval, now)) continue;
    const date = localDateKey(interval.time, timeZone);
    const list = byDate.get(date);
    if (list) list.push(interval);
    else byDate.set(date, [interval]);
  }
  return byDate;
}

export function DailyForecast({ daily, intervals, timeZone, now }: DailyForecastProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const largerScreen = useLargerScreen();
  const headingId = useId();
  const openerRef = useRef<HTMLElement | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const todayDate = localDateKey(now.toISOString(), timeZone);
  const days = daily.filter((day) => day.date >= todayDate).slice(0, MAX_DAYS);

  if (days.length === 0) return null;

  const intervalsByDate = intervals
    ? groupIntervalsByDate(intervals, timeZone, now)
    : new Map<string, ForecastInterval[]>();
  const precipitations = days.map((day) => format.precipitation({ amount: day.precipitation }));
  const hasPrecipitation = precipitations.some((item) => item !== null);

  const mins = days.map((day) => day.temperatureMin).filter((value): value is number => value !== undefined);
  const maxs = days.map((day) => day.temperatureMax).filter((value): value is number => value !== undefined);
  const overallMin = mins.length > 0 ? Math.min(...mins) : undefined;
  const overallMax = maxs.length > 0 ? Math.max(...maxs) : undefined;
  const span = overallMin !== undefined && overallMax !== undefined ? overallMax - overallMin : 0;

  function openDay(date: string, opener: HTMLElement) {
    openerRef.current = opener;
    setSelectedDate(date);
  }

  return (
    <section className="card daily" aria-labelledby={headingId}>
      <h2 id={headingId}>{t("daily.heading", { count: days.length })}</h2>
      <ol className="daily-list">
        {days.map((day, index) => {
          const precip = precipitations[index];
          const isToday = day.date === todayDate;
          const shortDayLabel = largerScreen ? format.day(day.date, timeZone) : format.dayWeekday(day.date);
          const hasRange =
            day.temperatureMin !== undefined &&
            day.temperatureMax !== undefined &&
            overallMin !== undefined &&
            overallMax !== undefined;
          const left = hasRange && span > 0 ? clampPercent(((day.temperatureMin! - overallMin) / span) * 100) : 0;
          const right = hasRange && span > 0 ? clampPercent(((overallMax - day.temperatureMax!) / span) * 100) : 0;

          const summary = (
            <>
              <span className={isToday ? "daily-day daily-today" : "daily-day"}>
                {isToday ? (
                  t("daily.today")
                ) : (
                  <>
                    <span aria-hidden="true">{shortDayLabel}</span>
                    <span className="visually-hidden">{format.dayHeading(day.date)}</span>
                  </>
                )}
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
            </>
          );

          const dayIntervals = intervalsByDate.get(day.date) ?? [];
          if (dayIntervals.length === 0) {
            return (
              <li key={day.date} className={hasPrecipitation ? "daily-row has-precip" : "daily-row"}>
                {summary}
              </li>
            );
          }

          return (
            <li key={day.date} className="daily-item">
              <button
                type="button"
                className={hasPrecipitation ? "daily-row daily-row-btn has-precip" : "daily-row daily-row-btn"}
                onClick={(event) => openDay(day.date, event.currentTarget)}
              >
                {summary}
                <span className="daily-chev" aria-hidden="true">
                  ›
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {selectedDate !== null && (
        <DaySheet
          days={days}
          intervalsByDate={intervalsByDate}
          selectedDate={selectedDate}
          todayDate={todayDate}
          onSelectDate={setSelectedDate}
          timeZone={timeZone}
          opener={openerRef.current}
          onClose={() => setSelectedDate(null)}
        />
      )}
    </section>
  );
}
