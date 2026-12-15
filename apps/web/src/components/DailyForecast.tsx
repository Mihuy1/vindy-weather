import {
  DAILY_PRECIPITATION_THRESHOLD_MM,
  intervalHasEnded,
  type DailyPoint,
  type ForecastInterval,
  type IntervalDurationHours,
} from "@vindy/core";
import { useId, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { localDateKey } from "../format.ts";
import { useLargerScreen } from "../viewport.ts";
import { ConditionIcon } from "./ConditionIcon.tsx";
import { WindArrow } from "./WindArrow.tsx";

export interface DailyForecastProps {
  daily: DailyPoint[];
  intervals?: ForecastInterval[];
  timeZone: string;
  now: Date;
}

const MAX_DAYS = 10;
const MIN_INTERVAL_COLUMNS = 8;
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

interface IntervalRun {
  durationHours: IntervalDurationHours;
  intervals: ForecastInterval[];
}

function groupIntervalRuns(intervals: readonly ForecastInterval[]): IntervalRun[] {
  const runs: IntervalRun[] = [];
  for (const interval of intervals) {
    const last = runs.at(-1);
    if (last && last.durationHours === interval.durationHours) {
      last.intervals.push(interval);
    } else {
      runs.push({ durationHours: interval.durationHours, intervals: [interval] });
    }
  }
  return runs;
}

function DayIntervals({ intervals, timeZone }: { intervals: readonly ForecastInterval[]; timeZone: string }) {
  const { t } = useTranslation();
  const format = useFormatter();

  const precipitations = intervals.map((interval) =>
    format.precipitation({
      amount: interval.precipitation,
      min: interval.precipitationMin,
      max: interval.precipitationMax,
      chance: interval.precipitationChance,
      condition: interval.condition,
    }),
  );
  const hasChanceLine = precipitations.some((item) => item?.chance !== undefined);
  const hasAmountLine = precipitations.some((item) => item?.amountCompact !== undefined);
  const precipitationHeading = hasAmountLine
    ? t("precipitation.headingWithUnit", { unit: format.precipitationUnit() })
    : hasChanceLine
      ? t("precipitation.heading")
      : undefined;

  const runs = groupIntervalRuns(intervals);
  let offset = 0;

  return (
    <>
      {runs.map((run, runIndex) => {
        const startOffset = offset;
        offset += run.intervals.length;
        const lengthLabel =
          run.durationHours === 1
            ? t("daily.intervalHourly")
            : t("daily.intervalEveryHours", { hours: run.durationHours });
        const cols = String(Math.max(run.intervals.length, MIN_INTERVAL_COLUMNS));

        return (
          <div key={`${run.durationHours}-${run.intervals[0]!.time}`} className="daily-expand-group">
            <div className="daily-expand-head">
              <span className="daily-expand-length">{lengthLabel}</span>
              {runIndex === 0 && precipitationHeading && (
                <span className="card-heading-aside">{precipitationHeading}</span>
              )}
            </div>
            <ol className="daily-intervals" style={{ "--interval-cols": cols } as CSSProperties}>
              {run.intervals.map((interval, index) => {
                const precip = precipitations[startOffset + index];
                const precipLabel = precip
                  ? [precip.chance && t("precipitation.chance", { chance: precip.chance }), precip.amountSpoken]
                      .filter(Boolean)
                      .join(", ")
                  : undefined;
                const hasWind = interval.windSpeed !== undefined || interval.windDirection !== undefined;

                return (
                  <li key={interval.time} className="daily-interval">
                    <time className="daily-interval-time" dateTime={interval.time}>
                      {format.hour(interval.time, timeZone)}
                    </time>
                    <ConditionIcon condition={interval.condition} isDaylight={interval.isDaylight} size={36} />
                    {interval.temperature !== undefined && (
                      <span className="daily-interval-temp">{format.degrees(interval.temperature)}</span>
                    )}
                    {hasChanceLine && (
                      <span
                        className={precip?.chanceIsHigh ? "daily-interval-chance high" : "daily-interval-chance"}
                        aria-hidden="true"
                      >
                        {precip?.chance}
                      </span>
                    )}
                    {hasAmountLine && (
                      <span className="daily-interval-precip" aria-hidden="true">
                        {precip?.amountCompact}
                      </span>
                    )}
                    {precipLabel && <span className="daily-interval-precip-label visually-hidden">{precipLabel}</span>}
                    {hasWind && (
                      <span className="daily-interval-wind">
                        {interval.windDirection !== undefined && <WindArrow degrees={interval.windDirection} size={10} />}
                        {interval.windSpeed !== undefined && (
                          <>
                            <span aria-hidden="true">{format.windSpeedValue(interval.windSpeed)}</span>
                            <span className="visually-hidden">{format.windSpeed(interval.windSpeed)}</span>
                          </>
                        )}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </>
  );
}

export function DailyForecast({ daily, intervals, timeZone, now }: DailyForecastProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const headingId = useId();
  const largerScreen = useLargerScreen();
  const [openDates, setOpenDates] = useState<ReadonlySet<string>>(() => new Set());
  const days = daily.slice(0, MAX_DAYS);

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

  function toggleDay(date: string) {
    setOpenDates((previous) => {
      const next = new Set(previous);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  }

  return (
    <section className="card daily" aria-labelledby={headingId}>
      <h2 id={headingId}>{t("daily.heading", { count: days.length })}</h2>
      <ol className="daily-list">
        {days.map((day, index) => {
          const precip = precipitations[index];
          const dayLabel = index === 0 ? t("daily.today") : format.day(day.date, timeZone);
          const regionDayLabel = index === 0 ? t("daily.todayInLabel") : format.day(day.date, timeZone);
          const hasRange =
            day.temperatureMin !== undefined &&
            day.temperatureMax !== undefined &&
            overallMin !== undefined &&
            overallMax !== undefined;
          const left = hasRange && span > 0 ? clampPercent(((day.temperatureMin! - overallMin) / span) * 100) : 0;
          const right = hasRange && span > 0 ? clampPercent(((overallMax - day.temperatureMax!) / span) * 100) : 0;

          const summary = (
            <>
              <span className={index === 0 ? "daily-day daily-today" : "daily-day"}>{dayLabel}</span>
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
          const expandable = largerScreen && dayIntervals.length > 0;
          if (!expandable) {
            return (
              <li key={day.date} className={hasPrecipitation ? "daily-row has-precip" : "daily-row"}>
                {summary}
              </li>
            );
          }

          const isOpen = openDates.has(day.date);
          const panelId = `${headingId}-day-${day.date}`;

          return (
            <li key={day.date} className="daily-item">
              <button
                type="button"
                className={hasPrecipitation ? "daily-row daily-row-btn has-precip" : "daily-row daily-row-btn"}
                aria-expanded={isOpen}
                aria-controls={isOpen ? panelId : undefined}
                onClick={() => toggleDay(day.date)}
              >
                {summary}
                <span className="daily-chev" aria-hidden="true">
                  ›
                </span>
              </button>
              {isOpen && (
                <div
                  id={panelId}
                  className="daily-expand"
                  role="region"
                  aria-label={t("daily.intervalsRegion", { day: regionDayLabel })}
                >
                  <DayIntervals intervals={dayIntervals} timeZone={timeZone} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
