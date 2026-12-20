import type { HourlyPoint } from "@vindy/core";
import type { TFunction } from "i18next";
import type { Formatter } from "../format.ts";

export interface PrecipitationReadout {
  text: string;
  aria: string;
  isShown: boolean;
  isChanceOnly: boolean;
}

function forecastAmount(point: HourlyPoint, format: Formatter): string | undefined {
  const shown = format.precipitation({
    amount: point.precipitation,
    min: point.precipitationMin,
    max: point.precipitationMax,
  })?.amountCompact;
  if (shown !== undefined) return shown;

  const nonzero = [point.precipitation, point.precipitationMax].filter(
    (mm): mm is number => mm !== undefined && Number.isFinite(mm) && mm > 0,
  );
  for (const amount of nonzero) {
    const single = format.precipitation({ amount })?.amountCompact;
    if (single !== undefined) return single;
  }
  if (nonzero.length === 0) return undefined;
  const smallest = format.unitSystem === "imperial" ? 0.01 : 0.1;
  return `<${new Intl.NumberFormat(format.locale, { maximumFractionDigits: 2 }).format(smallest)}`;
}

export function precipitationReadout(
  point: HourlyPoint,
  unit: string,
  format: Formatter,
  t: TFunction,
): PrecipitationReadout | null {
  const chance =
    point.precipitationChance !== undefined && Number.isFinite(point.precipitationChance)
      ? Math.round(point.precipitationChance)
      : undefined;
  const chanceText = chance !== undefined ? format.percent(chance) : undefined;
  const amount = forecastAmount(point, format);
  const isAmountKnown = Number.isFinite(point.precipitation) || Number.isFinite(point.precipitationMax);

  if (amount === undefined && !isAmountKnown) {
    if (chanceText === undefined) return null;
    return {
      text: chanceText,
      aria: t("precipitation.chance", { chance: chanceText }),
      isShown: false,
      isChanceOnly: true,
    };
  }

  if (amount === undefined && chance === 0) {
    const dry = t("daySheet.dry");
    return { text: dry, aria: dry, isShown: false, isChanceOnly: false };
  }

  const zero = new Intl.NumberFormat(format.locale, { maximumFractionDigits: 0 }).format(0);
  const amountText = amount !== undefined ? `${amount} ${unit}` : `${zero} ${format.precipitationUnit()}`;
  const isShown =
    amount !== undefined &&
    format.precipitation({
      amount: point.precipitation,
      min: point.precipitationMin,
      max: point.precipitationMax,
      chance: point.precipitationChance,
      condition: point.condition,
    })?.amountCompact !== undefined;

  if (chanceText !== undefined && chance! > 0) {
    return {
      text: `${amountText} · ${chanceText}`,
      aria: t("daySheet.readoutPrecipWithChance", { amount: amountText, chance: chanceText }),
      isShown,
      isChanceOnly: false,
    };
  }
  return {
    text: amountText,
    aria: t("daySheet.readoutPrecip", { amount: amountText }),
    isShown,
    isChanceOnly: false,
  };
}
