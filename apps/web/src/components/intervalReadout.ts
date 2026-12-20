import type { ForecastInterval } from "@vindy/core";
import type { TFunction } from "i18next";
import type { Formatter } from "../format.ts";
import { precipitationReadout } from "./precipitationReadout.ts";

const HOUR_MS = 3_600_000;

export interface PrecipReadout {
  text: string;
  aria: string;
  className: string;
}

export function intervalLengthsTitle(durations: readonly number[], t: TFunction): string {
  return durations
    .map((hours) => (hours === 1 ? t("daily.intervalHourly") : t("daily.intervalEveryHours", { hours })))
    .join(" · ");
}

export function intervalTimeLabel(interval: ForecastInterval, timeZone: string, format: Formatter): string {
  if (interval.durationHours === 1) return format.time(interval.time, timeZone);
  const endIso = new Date(Date.parse(interval.time) + interval.durationHours * HOUR_MS).toISOString();
  return `${format.hour(interval.time, timeZone)}\u2013${format.hour(endIso, timeZone)}`;
}

export function intervalPrecipReadout(
  interval: ForecastInterval,
  isMixedLengths: boolean,
  format: Formatter,
  t: TFunction,
): PrecipReadout | null {
  const unit = format.precipitationUnit();
  const intervalPrecipUnit =
    interval.durationHours > 1 || isMixedLengths
      ? t("daySheet.unitPerHours", { unit, hours: interval.durationHours })
      : unit;
  const readout = precipitationReadout(interval, intervalPrecipUnit, format, t);
  return (
    readout && {
      text: readout.text,
      aria: readout.aria,
      className: readout.isShown ? "day-chart-readout-rain" : "day-chart-readout-meta",
    }
  );
}
