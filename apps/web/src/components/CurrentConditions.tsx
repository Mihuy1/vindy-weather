import type { DailyPoint, HourlyPoint } from "@vindy/core";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { ConditionIcon } from "./ConditionIcon.tsx";
import { WindArrow } from "./WindArrow.tsx";

export interface CurrentConditionsProps {
  current: HourlyPoint;
  today: DailyPoint | undefined;
}

interface TileProps {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
}

function Tile({ label, value, detail }: TileProps) {
  const id = useId();
  return (
    <li className="tile" aria-labelledby={id}>
      <span className="k" id={id}>
        {label}
      </span>
      <span className="v">{value}</span>
      {detail && <span className="s">{detail}</span>}
    </li>
  );
}

function HighLow({ today }: { today: DailyPoint }) {
  const { t } = useTranslation();
  const format = useFormatter();
  const parts: { short: string; long: string }[] = [];
  if (today.temperatureMax !== undefined) {
    const value = format.degrees(today.temperatureMax);
    parts.push({ short: t("current.highShort", { value }), long: t("current.high", { value }) });
  }
  if (today.temperatureMin !== undefined) {
    const value = format.degrees(today.temperatureMin);
    parts.push({ short: t("current.lowShort", { value }), long: t("current.low", { value }) });
  }
  if (parts.length === 0) return null;
  return (
    <p className="sub">
      <span aria-hidden="true">{parts.map((part) => part.short).join(" · ")}</span>
      <span className="visually-hidden">{parts.map((part) => part.long).join(", ")}</span>
    </p>
  );
}

export function CurrentConditions({ current, today }: CurrentConditionsProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const precipitation = format.precipitation({
    amount: current.precipitation,
    min: current.precipitationMin,
    max: current.precipitationMax,
    chance: current.precipitationChance,
    condition: current.condition,
  });
  const tiles: (TileProps & { key: string })[] = [];

  if (current.windSpeed !== undefined || current.windDirection !== undefined || current.windGust !== undefined) {
    tiles.push({
      key: "wind",
      label: t("current.wind"),
      value: (
        <>
          {current.windDirection !== undefined && <WindArrow degrees={current.windDirection} size={14} />}
          {current.windSpeed !== undefined && <span>{format.windSpeed(current.windSpeed)}</span>}
          {current.windDirection !== undefined && (
            <span className="s" aria-hidden="true">
              {format.windDirectionShort(current.windDirection)}
            </span>
          )}
        </>
      ),
      detail:
        current.windGust !== undefined ? t("current.gusts", { value: format.windSpeed(current.windGust) }) : undefined,
    });
  }
  if (precipitation) {
    const chance = precipitation.chance && t("precipitation.chance", { chance: precipitation.chance });
    tiles.push({
      key: "precipitation",
      label: t("current.precipitation"),
      value: precipitation.amount ?? chance,
      detail: precipitation.amount ? chance : undefined,
    });
  }
  if (current.humidity !== undefined) {
    tiles.push({ key: "humidity", label: t("current.humidity"), value: format.percent(current.humidity) });
  }
  if (current.pressure !== undefined) {
    tiles.push({ key: "pressure", label: t("current.pressure"), value: format.pressure(current.pressure) });
  }
  if (current.cloudCover !== undefined) {
    tiles.push({ key: "cloudCover", label: t("current.cloudCover"), value: format.percent(current.cloudCover) });
  }

  return (
    <section className="current" aria-label={t("current.title")}>
      <div className="current-row">
        <div className="now">
          <ConditionIcon
            className="now-icon"
            condition={current.condition}
            isDaylight={current.isDaylight}
            size={72}
          />
          {current.temperature !== undefined && (
            <p className="big" aria-label={t("place.currentTemperature")}>
              {format.temperature(current.temperature)}
            </p>
          )}
          <div className="now-text">
            <p className="cond" aria-hidden="true">
              {t(`conditions.${current.condition}`)}
            </p>
            {current.feelsLike !== undefined && (
              <p className="sub">{t("current.feelsLike", { value: format.degrees(current.feelsLike) })}</p>
            )}
            {today && <HighLow today={today} />}
          </div>
        </div>
        {tiles.length > 0 && (
          <ul className="tiles" aria-label={t("current.details")}>
            {tiles.map(({ key, ...tile }) => (
              <Tile key={key} {...tile} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
