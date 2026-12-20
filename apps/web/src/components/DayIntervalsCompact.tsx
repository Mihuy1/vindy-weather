import type { ForecastInterval } from "@vindy/core";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { ConditionIcon } from "./ConditionIcon.tsx";
import { intervalLengthsTitle, intervalPrecipReadout, intervalTimeLabel } from "./intervalReadout.ts";
import { WindArrow } from "./WindArrow.tsx";

export interface DayIntervalsCompactProps {
  intervals: readonly ForecastInterval[];
  timeZone: string;
  largerScreen: boolean;
}

export function DayIntervalsCompact({ intervals, timeZone, largerScreen }: DayIntervalsCompactProps) {
  const { t } = useTranslation();
  const format = useFormatter();

  if (intervals.length === 0) return null;

  const durations = [...new Set(intervals.map((interval) => interval.durationHours))];

  return (
    <div className="day-chart-card day-compact">
      <div className="day-chart-head">
        <span className="day-chart-title">{intervalLengthsTitle(durations, t)}</span>
      </div>
      <ol className="day-compact-list">
        {intervals.map((interval) => {
          const precip = intervalPrecipReadout(interval, durations.length > 1, format, t);
          const hasAmount = interval.precipitation !== undefined || interval.precipitationMax !== undefined;
          return (
            <li key={interval.time} className="day-compact-item">
              <time className="day-compact-time" dateTime={interval.time}>
                {intervalTimeLabel(interval, timeZone, format)}
              </time>
              <ConditionIcon
                condition={interval.condition}
                isDaylight={interval.isDaylight}
                size={largerScreen ? 64 : 48}
                decorative
              />
              {interval.temperature !== undefined && (
                <span className="day-compact-temp">{format.degrees(interval.temperature)}</span>
              )}
              <span className="day-compact-cond">{t(`conditions.${interval.condition}`)}</span>
              {precip && (
                <span className={precip.className}>
                  <span aria-hidden="true">{hasAmount ? precip.text : precip.aria}</span>
                  <span className="visually-hidden">{precip.aria}</span>
                </span>
              )}
              {(interval.windSpeed !== undefined || interval.windDirection !== undefined) && (
                <span className="day-chart-readout-wind">
                  {interval.windDirection !== undefined && <WindArrow degrees={interval.windDirection} size={11} />}
                  {interval.windSpeed !== undefined && <span>{format.windSpeed(interval.windSpeed)}</span>}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
