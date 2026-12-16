import { describeForecast, type HourlyPoint } from "@vindy/core";
import { useFormatter, useUiLanguage } from "../AppContext.tsx";
import { SUMMARY_RENDERERS } from "../summary/renderer.ts";

export interface ForecastSummaryProps {
  hourly: readonly HourlyPoint[];
  timeZone: string;
  now: Date;
}

/** The forecast summary for the next 24 hours, in the UI language when it has wording, otherwise nothing. */
export function ForecastSummary({ hourly, timeZone, now }: ForecastSummaryProps) {
  const format = useFormatter();
  const render = SUMMARY_RENDERERS[useUiLanguage()];
  const description = render && describeForecast(hourly, now, timeZone);
  if (!render || !description) return null;
  const text = render(description, {
    clockHour: (isoTime) => format.clockHour(isoTime, timeZone),
    degrees: format.degrees,
    windSpeed: format.windSpeed,
  });
  return <p className="summary">{text}</p>;
}
