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
    format.precipitation({ amount: point.precipitation, probability: point.precipitationProbability }),
  );
  const hasPrecipitation = precipitations.some((item) => item !== null);

  return (
    <section className="card hourly" aria-labelledby={headingId}>
      <h2 id={headingId}>{heading}</h2>
      <ol className={hasDayDivider ? "hours has-day-divider" : "hours"}>
        {hours.map((point, index) => {
          const isNewDay = index > 0 && dateKeys[index] !== dateKeys[index - 1];
          const precip = precipitations[index];
          const precipLabel = precip
            ? precip.amount && precip.probability
              ? `${precip.amount}, ${precip.probability}`
              : (precip.amount ?? precip.probability)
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
              {hasPrecipitation &&
                (precip ? (
                  <span className="hour-precip" aria-label={precipLabel}>
                    {precip.amountCompact ?? precip.probability}
                  </span>
                ) : (
                  <span className="hour-precip" aria-hidden="true" />
                ))}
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
