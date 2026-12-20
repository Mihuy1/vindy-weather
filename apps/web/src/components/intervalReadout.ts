import type { ForecastInterval } from "@vindy/core";
import type { TFunction } from "i18next";
import type { Formatter } from "../format.ts";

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
  const formatted = format.precipitation({
    amount: interval.precipitation,
    min: interval.precipitationMin,
    max: interval.precipitationMax,
    chance: interval.precipitationChance,
    condition: interval.condition,
  });
  const unit = format.precipitationUnit();
  const intervalPrecipUnit =
    interval.durationHours > 1 || isMixedLengths
      ? t("daySheet.unitPerHours", { unit, hours: interval.durationHours })
      : unit;
  const rawAmount = format.precipitation({
    amount: interval.precipitation,
    min: interval.precipitationMin,
    max: interval.precipitationMax,
  });
  const hasAmountField =
    Number.isFinite(interval.precipitation) || Number.isFinite(interval.precipitationMax);
  const roundedChance =
    interval.precipitationChance !== undefined && Number.isFinite(interval.precipitationChance)
      ? Math.round(interval.precipitationChance)
      : undefined;
  const hasChanceField = roundedChance !== undefined;

  if (rawAmount?.amountCompact !== undefined) {
    const amountText = `${rawAmount.amountCompact} ${intervalPrecipUnit}`;
    const chanceText = hasChanceField && roundedChance > 0 ? format.percent(roundedChance) : undefined;
    return {
      text: chanceText ? `${amountText} · ${chanceText}` : amountText,
      aria: chanceText
        ? t("daySheet.readoutPrecipWithChance", { amount: amountText, chance: chanceText })
        : t("daySheet.readoutPrecip", { amount: amountText }),
      className: formatted?.amountCompact !== undefined ? "day-chart-readout-rain" : "day-chart-readout-meta",
    };
  }

  const zeroText = `${new Intl.NumberFormat(format.locale, { maximumFractionDigits: 0 }).format(0)} ${format.precipitationUnit()}`;

  if (hasChanceField && roundedChance > 0) {
    const chanceText = format.percent(roundedChance);
    if (hasAmountField) {
      return {
        text: `${zeroText} · ${chanceText}`,
        aria: t("daySheet.readoutPrecipWithChance", { amount: zeroText, chance: chanceText }),
        className: "day-chart-readout-meta",
      };
    }
    return {
      text: chanceText,
      aria: t("precipitation.chance", { chance: chanceText }),
      className: "day-chart-readout-meta",
    };
  }

  if (hasAmountField && hasChanceField && roundedChance === 0) {
    const dry = t("daySheet.dry");
    return {
      text: dry,
      aria: dry,
      className: "day-chart-readout-meta",
    };
  }

  if (hasAmountField) {
    return {
      text: zeroText,
      aria: t("daySheet.readoutPrecip", { amount: zeroText }),
      className: "day-chart-readout-meta",
    };
  }

  if (hasChanceField) {
    const chanceText = format.percent(0);
    return {
      text: chanceText,
      aria: t("precipitation.chance", { chance: chanceText }),
      className: "day-chart-readout-meta",
    };
  }

  return null;
}
