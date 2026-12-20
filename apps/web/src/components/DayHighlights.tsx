import type { ForecastInterval } from "@vindy/core";
import { useId, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";

export interface DayHighlightsProps {
  intervals: readonly ForecastInterval[];
}

interface HighlightTile {
  key: string;
  label: string;
  value: string;
  sub?: string;
}

function HighlightItem({ label, value, sub }: Omit<HighlightTile, "key">) {
  const id = useId();
  return (
    <li className="day-highlight" aria-labelledby={id}>
      <span className="day-highlight-k" id={id}>
        {label}
      </span>
      <span className="day-highlight-v">{value}</span>
      <span
        className="day-highlight-sub"
        data-empty={sub ? undefined : "true"}
        aria-hidden={sub ? undefined : true}
      >
        {sub ?? "\u00a0"}
      </span>
    </li>
  );
}

export function DayHighlights({ intervals }: DayHighlightsProps) {
  const { t } = useTranslation();
  const format = useFormatter();

  const tiles: HighlightTile[] = [];

  const precipIntervals = intervals.filter(
    (interval): interval is ForecastInterval & { precipitation: number } => Number.isFinite(interval.precipitation),
  );
  if (precipIntervals.length > 0) {
    const totalMm = precipIntervals.reduce((sum, interval) => sum + interval.precipitation, 0);
    let peak = precipIntervals[0]!;
    for (const interval of precipIntervals) {
      const rate = interval.precipitation / interval.durationHours;
      const peakRate = peak.precipitation / peak.durationHours;
      if (
        rate > peakRate ||
        (rate === peakRate && interval.durationHours < peak.durationHours)
      ) {
        peak = interval;
      }
    }
    const isWet = format.precipitation({ amount: totalMm }) !== null;
    const peakFormatted = isWet ? format.precipitation({ amount: peak.precipitation }) : null;
    const sub = peakFormatted?.amount
      ? peak.durationHours === 1
        ? t("daySheet.highlights.peakHourly", { value: peakFormatted.amount })
        : t("daySheet.highlights.peakInterval", { value: peakFormatted.amount, hours: peak.durationHours })
      : undefined;

    tiles.push({
      key: "precipitation",
      label: t("daySheet.highlights.precipitation"),
      value: format.precipitationTotal(totalMm),
      ...(sub !== undefined && { sub }),
    });
  }

  const windSpeeds = intervals
    .map((interval) => interval.windSpeed)
    .filter((value): value is number => Number.isFinite(value));
  if (windSpeeds.length > 0) {
    const windGusts = intervals
      .map((interval) => interval.windGust)
      .filter((value): value is number => Number.isFinite(value));
    const maxWind = Math.max(...windSpeeds);
    const maxGust = windGusts.length > 0 ? Math.max(...windGusts) : undefined;
    tiles.push({
      key: "wind",
      label: t("daySheet.highlights.wind"),
      value: format.windSpeed(maxWind),
      ...(maxGust !== undefined && { sub: t("daySheet.highlights.gusts", { value: format.windSpeed(maxGust) }) }),
    });
  }

  const feelsLikes = intervals
    .map((interval) => interval.feelsLike)
    .filter((value): value is number => Number.isFinite(value));
  if (feelsLikes.length > 0) {
    const low = format.degrees(Math.min(...feelsLikes));
    const high = format.degrees(Math.max(...feelsLikes));
    tiles.push({
      key: "feelsLike",
      label: t("daySheet.highlights.feelsLike"),
      value: low === high ? low : `${low} \u2013 ${high}`,
    });
  }

  const humidities = intervals
    .map((interval) => interval.humidity)
    .filter((value): value is number => Number.isFinite(value));
  if (humidities.length > 0) {
    tiles.push({
      key: "humidity",
      label: t("daySheet.highlights.humidity"),
      value: format.percentRange(Math.min(...humidities), Math.max(...humidities)),
    });
  }

  if (tiles.length === 0) return <div className="day-highlights" aria-hidden="true" />;

  return (
    <div className="day-highlights" role="group" aria-label={t("daySheet.highlights.title")}>
      <ul
        className="day-highlights-grid"
        data-count={tiles.length}
        style={{ "--highlight-cols": String(tiles.length) } as CSSProperties}
      >
        {tiles.map((tile) => (
          <HighlightItem key={tile.key} label={tile.label} value={tile.value} sub={tile.sub} />
        ))}
      </ul>
    </div>
  );
}
