import type { HourlyPoint } from "@vindy/core";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, useServices } from "../AppContext.tsx";
import { localDateKey } from "../format.ts";
import { ConditionIcon } from "./ConditionIcon.tsx";
import { WindArrow } from "./WindArrow.tsx";

export interface HourlyStripProps {
  hourly: HourlyPoint[];
  timeZone: string;
}

const MAX_HOURS = 48;

export function HourlyStrip({ hourly, timeZone }: HourlyStripProps) {
  const { t } = useTranslation();
  const { timeZone: getDeviceTimeZone } = useServices();
  const format = useFormatter();
  const headingId = useId();
  const hours = hourly.slice(0, MAX_HOURS);

  if (hours.length === 0) return null;

  const deviceTimeZone = getDeviceTimeZone();
  const showTimeZone = Boolean(deviceTimeZone && timeZone !== deviceTimeZone);
  const heading = showTimeZone
    ? t("hourly.headingWithZone", { zone: format.timeZoneName(timeZone) })
    : t("hourly.heading");

  const dateKeys = hours.map((point) => localDateKey(point.time, timeZone));
  const hasDayDivider = dateKeys.some((key, index) => index > 0 && key !== dateKeys[index - 1]);
  const precipitations = hours.map((point) =>
    format.precipitation({
      amount: point.precipitation,
      min: point.precipitationMin,
      max: point.precipitationMax,
      chance: point.precipitationChance,
      condition: point.condition,
    }),
  );
  const hasChanceLine = precipitations.some((item) => item?.chance !== undefined);
  const hasAmountLine = precipitations.some((item) => item?.amountCompact !== undefined);
  const precipitationHeading = hasAmountLine
    ? t("precipitation.headingWithUnit", { unit: format.precipitationUnit() })
    : hasChanceLine
      ? t("precipitation.heading")
      : undefined;

  return (
    <section className="card hourly" aria-labelledby={headingId}>
      <div className="card-heading">
        <h2 id={headingId}>{heading}</h2>
        {precipitationHeading && <span className="card-heading-aside">{precipitationHeading}</span>}
      </div>
      <ol className={hasDayDivider ? "hours has-day-divider" : "hours"}>
        {hours.map((point, index) => {
          const isNewDay = index > 0 && dateKeys[index] !== dateKeys[index - 1];
          const precip = precipitations[index];
          const precipLabel = precip
            ? [precip.chance && t("precipitation.chance", { chance: precip.chance }), precip.amountSpoken]
                .filter(Boolean)
                .join(", ")
            : undefined;
          const hasWind = point.windSpeed !== undefined || point.windDirection !== undefined;

          return (
            <li
              key={point.time}
              className={isNewDay ? "hour hour-day" : "hour"}
              data-day-divider={isNewDay ? "true" : undefined}
            >
              {isNewDay && <span className="hour-weekday">{format.weekday(point.time, timeZone)}</span>}
              <time className="hour-time" dateTime={point.time}>
                {index === 0 ? t("hourly.now") : format.hour(point.time, timeZone)}
              </time>
              <ConditionIcon condition={point.condition} isDaylight={point.isDaylight} size={40} />
              {point.temperature !== undefined && (
                <span className="hour-temp">{format.degrees(point.temperature)}</span>
              )}
              {hasChanceLine && (
                <span className={precip?.chanceIsHigh ? "hour-chance high" : "hour-chance"} aria-hidden="true">
                  {precip?.chance}
                </span>
              )}
              {hasAmountLine && (
                <span className="hour-precip" aria-hidden="true">
                  {precip?.amountCompact}
                </span>
              )}
              {precipLabel && <span className="hour-precip-label visually-hidden">{precipLabel}</span>}
              {hasWind && (
                <span className="hour-wind">
                  {point.windDirection !== undefined && <WindArrow degrees={point.windDirection} size={10} />}
                  {point.windSpeed !== undefined && (
                    <>
                      <span aria-hidden="true">{format.windSpeedValue(point.windSpeed)}</span>
                      <span className="visually-hidden">{format.windSpeed(point.windSpeed)}</span>
                    </>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
