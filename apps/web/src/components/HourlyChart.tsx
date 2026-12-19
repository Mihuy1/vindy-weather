import type { HourlyPoint } from "@vindy/core";
import {
  useCallback,
  useId,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, useServices } from "../AppContext.tsx";
import { conditionIconUrl } from "../conditions.ts";
import { localDateKey, type FormattedPrecipitation } from "../format.ts";
import { ConditionIcon } from "./ConditionIcon.tsx";
import type { PairedHourlyWindow } from "./HourlyStrip.tsx";
import { WindArrow } from "./WindArrow.tsx";

export interface PairedHourlyChartWindow extends PairedHourlyWindow {
  chartLabel: string;
}

export interface HourlyChartProps {
  hourly: HourlyPoint[];
  timeZone: string;
  paired?: PairedHourlyChartWindow | undefined;
}

type SelectedBy = "pointer" | "tap" | "keyboard";

interface Selection {
  index: number;
  by: SelectedBy;
}

const MAX_HOURS = 48;
const DEFAULT_WIDTH = 960;
const MIN_WIDTH = 200;
const HEIGHT = 286;
const PAD = 14;
const WEEKDAY_Y = 10;
const HOUR_LABEL_Y = 25;
const ICON_TOP = 32;
const MAX_ICON = 40;
const ICON_OVERHANG = -2;
const TEMP_TOP = 94;
const TEMP_BOTTOM = 156;
const BASELINE = 236;
const MAX_BAR = 58;
const MIN_BAR = 3;
const BAR_LABEL_FROM_MM = 0.5;
const BAR_LABEL_MIN_GAP = 1.5;
const BAR_LABEL_HEIGHT = 10.5;
const BAR_LABEL_DESCENDER = 2;
const BAR_LABEL_CHAR_WIDTHS: Readonly<Record<string, number>> = {
  ".": 3.3,
  ",": 3.3,
  "1": 5.1,
  "-": 6.3,
  "\u2013": 6.3,
};
const BAR_LABEL_DEFAULT_CHAR_WIDTH = 6.85;
const WIND_ARROW_Y = 246;
const WIND_TEXT_Y = 276;
const COLD_AT_C = 0;
const WARM_AT_C = 20;
const READOUT_FLIP_AT = 0.6;

function barHeight(mm: number | undefined): number {
  if (mm === undefined || !Number.isFinite(mm) || mm <= 0) return MIN_BAR;
  return Math.max(MIN_BAR, MAX_BAR * (1 - Math.exp(-mm / 2)));
}

function barOpacity(chance: number | undefined): number {
  if (chance === undefined || !Number.isFinite(chance)) return 0.75;
  return Math.min(1, 0.35 + chance / 160);
}

function barMillimetres(point: HourlyPoint): number | undefined {
  if (Number.isFinite(point.precipitation) && point.precipitation! > 0) return point.precipitation;
  if (Number.isFinite(point.precipitationMax)) return point.precipitationMax;
  if (Number.isFinite(point.precipitation)) return point.precipitation;
  return undefined;
}

function temperatureLine(points: HourlyPoint[], x: (index: number) => number, y: (celsius: number) => number) {
  let path = "";
  let drawing = false;
  points.forEach((point, index) => {
    if (point.temperature === undefined) {
      drawing = false;
      return;
    }
    path += `${drawing ? "L" : "M"}${x(index).toFixed(1)} ${y(point.temperature).toFixed(1)} `;
    drawing = true;
  });
  return path.trim();
}

function observeWidth(element: HTMLElement, onWidth: (width: number) => void): () => void {
  if (typeof ResizeObserver !== "function") return () => {};
  const observer = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width;
    if (width && width >= MIN_WIDTH) onWidth(Math.round(width));
  });
  observer.observe(element);
  return () => observer.disconnect();
}

interface BarRect {
  index: number;
  left: number;
  right: number;
  top: number;
}

interface BarLabelCandidate {
  index: number;
  time: string;
  mm: number;
  x: number;
  y: number;
  label: string;
  start: number;
  end: number;
}

function barLabelWidth(label: string): number {
  let width = 0;
  for (const ch of label) width += BAR_LABEL_CHAR_WIDTHS[ch] ?? BAR_LABEL_DEFAULT_CHAR_WIDTH;
  return width;
}

function placeBarLabels(candidates: readonly BarLabelCandidate[], bars: readonly BarRect[]): BarLabelCandidate[] {
  const ordered = [...candidates].sort((a, b) => b.mm - a.mm || a.index - b.index);
  const accepted: BarLabelCandidate[] = [];
  for (const candidate of ordered) {
    const hitsBar = bars.some(
      (bar) =>
        bar.index !== candidate.index &&
        candidate.start - BAR_LABEL_MIN_GAP < bar.right &&
        bar.left < candidate.end + BAR_LABEL_MIN_GAP &&
        bar.top < candidate.y + BAR_LABEL_DESCENDER,
    );
    if (hitsBar) continue;
    const overlapsLabel = accepted.some(
      (placed) =>
        Math.abs(candidate.y - placed.y) < BAR_LABEL_HEIGHT + BAR_LABEL_MIN_GAP &&
        candidate.start - BAR_LABEL_MIN_GAP < placed.end &&
        placed.start < candidate.end + BAR_LABEL_MIN_GAP,
    );
    if (!overlapsLabel) accepted.push(candidate);
  }
  return accepted.sort((a, b) => a.index - b.index);
}

function hourIndex(target: EventTarget): number | undefined {
  if (!(target instanceof Element)) return undefined;
  const value = target.closest("[data-hour-index]")?.getAttribute("data-hour-index");
  return value === null || value === undefined ? undefined : Number(value);
}

const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";

function darkSchemeQuery(): MediaQueryList | undefined {
  return typeof window.matchMedia === "function" ? window.matchMedia(DARK_SCHEME_QUERY) : undefined;
}

function subscribeDarkScheme(onChange: () => void): () => void {
  const query = darkSchemeQuery();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

function getDarkSchemeSnapshot(): boolean {
  return darkSchemeQuery()?.matches ?? false;
}

function useDarkColorScheme(): boolean {
  return useSyncExternalStore(subscribeDarkScheme, getDarkSchemeSnapshot, () => false);
}

export function HourlyChart({ hourly, timeZone, paired }: HourlyChartProps) {
  const { t } = useTranslation();
  const { timeZone: getDeviceTimeZone } = useServices();
  const format = useFormatter();
  const isDark = useDarkColorScheme();
  const headingId = useId();
  const gradientId = `chart-temp-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [selection, setSelection] = useState<Selection | null>(null);
  const hours = paired ? hourly : hourly.slice(0, MAX_HOURS);

  const plotRef = useCallback((element: HTMLDivElement | null) => {
    if (!element) return;
    const stopObserving = observeWidth(element, setWidth);
    const clearOnOutsideTap = (event: Event) => {
      if (event.target instanceof Node && !element.contains(event.target)) setSelection(null);
    };
    document.addEventListener("pointerdown", clearOnOutsideTap);
    return () => {
      stopObserving();
      document.removeEventListener("pointerdown", clearOnOutsideTap);
    };
  }, []);

  if (hours.length === 0) return null;

  const deviceTimeZone = getDeviceTimeZone();
  const showTimeZone = Boolean(deviceTimeZone && timeZone !== deviceTimeZone);
  const heading = showTimeZone
    ? t("hourly.headingWithZone", { zone: format.timeZoneName(timeZone) })
    : t("hourly.heading");

  const precipitations: (FormattedPrecipitation | null)[] = hours.map((point) =>
    format.precipitation({
      amount: point.precipitation,
      min: point.precipitationMin,
      max: point.precipitationMax,
      chance: point.precipitationChance,
      condition: point.condition,
    }),
  );
  const hasAmount = precipitations.some((item) => item?.amountCompact !== undefined);
  const hasChance = precipitations.some((item) => item?.chance !== undefined);
  const hasWindSpeed = hours.some((point) => point.windSpeed !== undefined);
  const hasGusts = hours.some((point) => point.windGust !== undefined);
  const windUnit = t(`units.windSpeedUnits.${format.windSpeedUnit}`);
  const chartFooter = [
    hasAmount
      ? t("chart.precipitationUnit", { unit: format.precipitationUnit() })
      : hasChance
        ? t("precipitation.heading")
        : undefined,
    hasWindSpeed
      ? hasGusts
        ? t("chart.windUnitWithGusts", { unit: windUnit })
        : t("chart.windUnit", { unit: windUnit })
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  const slotCount = paired ? (hours.length >= 23 ? hours.length : 24) : MAX_HOURS;
  const step = (width - 2 * PAD) / slotCount;
  const left = (index: number) => PAD + step * index;
  const centre = (index: number) => left(index) + step / 2;
  const temperatures = hours.flatMap((point) => (point.temperature === undefined ? [] : [point.temperature]));
  const hasTemperatures = temperatures.length > 0;
  const tMin = hasTemperatures ? Math.min(...temperatures) - 1 : COLD_AT_C;
  const tMax = hasTemperatures ? Math.max(...temperatures) + 1 : WARM_AT_C;
  const tempY = (celsius: number) => TEMP_BOTTOM - ((celsius - tMin) / (tMax - tMin)) * (TEMP_BOTTOM - TEMP_TOP);
  const iconStep = paired ? 1 : 2;
  const labelStep = paired ? 2 : 3;
  const iconSize = Math.max(1, Math.min(MAX_ICON, Math.floor(step * iconStep + ICON_OVERHANG)));
  const highlightTop = ICON_TOP + iconSize + 4;
  const dateKeys = hours.map((point) => localDateKey(point.time, timeZone));
  const pairedHeading = paired?.heading
    ? showTimeZone
      ? `${paired.heading} \u00b7 ${paired.timeZoneLabel}`
      : paired.heading
    : undefined;
  const showHeadingRow = paired ? Boolean(pairedHeading) || showTimeZone : true;
  const regionLabel = paired
    ? showTimeZone
      ? `${paired.label} \u00b7 ${paired.timeZoneLabel}`
      : paired.label
    : undefined;

  const selected = selection && selection.index < hours.length ? selection : null;
  const selectedPoint = selected ? hours[selected.index] : undefined;

  function select(index: number, by: SelectedBy) {
    const clamped = Math.max(0, Math.min(hours.length - 1, index));
    setSelection((current) =>
      current && current.index === clamped && current.by === by ? current : { index: clamped, by },
    );
  }

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    if (event.pointerType === "touch") return;
    const index = hourIndex(event.target);
    if (index !== undefined) select(index, "pointer");
  }

  function onPointerLeave() {
    setSelection((current) => (current?.by === "pointer" ? null : current));
  }

  function onClick(event: MouseEvent<SVGSVGElement>) {
    const index = hourIndex(event.target);
    if (index !== undefined) select(index, "tap");
  }

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === "Escape") {
      if (selected) {
        event.preventDefault();
        setSelection(null);
      }
      return;
    }
    const last = hours.length - 1;
    const current = selected?.index;
    let next: number | undefined;
    if (event.key === "ArrowRight") next = current === undefined ? 0 : current + 1;
    else if (event.key === "ArrowLeft") next = current === undefined ? 0 : current - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    if (next === undefined) return;
    event.preventDefault();
    select(next, "keyboard");
  }

  function onBlur() {
    setSelection((current) => (current && current.by !== "pointer" ? null : current));
  }

  const bars: ReactNode[] = [];
  const barRects: BarRect[] = [];
  const labelCandidates: BarLabelCandidate[] = [];
  const barWidth = Math.max(1, step - 3);
  hours.forEach((point, index) => {
    const precipitation = precipitations[index];
    if (!precipitation) return;
    const mm = barMillimetres(point);
    const height = barHeight(mm);
    const barLeft = left(index) + 1.5;
    const barTop = BASELINE - height;
    bars.push(
      <rect
        key={`bar-${point.time}`}
        className="chart-bar"
        x={barLeft}
        y={barTop}
        width={barWidth}
        height={height}
        rx={2}
        opacity={barOpacity(point.precipitationChance)}
      />,
    );
    barRects.push({
      index,
      left: barLeft,
      right: barLeft + barWidth,
      top: barTop,
    });
    const label = precipitation.amountCompact;
    if (label === undefined || mm === undefined || Math.round(mm * 10) / 10 < BAR_LABEL_FROM_MM) return;
    const x = centre(index);
    const halfWidth = barLabelWidth(label) / 2;
    labelCandidates.push({
      index,
      time: point.time,
      mm,
      x,
      y: barTop - 4,
      label,
      start: x - halfWidth,
      end: x + halfWidth,
    });
  });
  const barLabels = placeBarLabels(labelCandidates, barRects);

  const readoutPrecipitation = selected ? precipitations[selected.index] : null;
  const readoutAtRight = selected ? centre(selected.index) / width > READOUT_FLIP_AT : false;
  const readoutPosition = selected
    ? readoutAtRight
      ? { right: `calc(${(100 * (width - left(selected.index))) / width}% + 6px)` }
      : { left: `calc(${(100 * (left(selected.index) + step)) / width}% + 6px)` }
    : undefined;

  return (
    <section
      className="card hourly-chart"
      aria-labelledby={paired ? undefined : headingId}
      aria-label={regionLabel}
    >
      {showHeadingRow && (
        <div className="card-heading">
          {paired ? (
            pairedHeading ? (
              <h2 id={headingId}>{pairedHeading}</h2>
            ) : (
              showTimeZone && <span className="card-heading-zone">{paired.timeZoneLabel}</span>
            )
          ) : (
            <h2 id={headingId}>{heading}</h2>
          )}
        </div>
      )}
      <div className="chart-plot" ref={plotRef}>
        <svg
          className="chart-svg"
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label={paired ? paired.chartLabel : t("chart.label")}
          tabIndex={0}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onClick={onClick}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        >
          {hasTemperatures && (
            <defs>
              <linearGradient
                id={gradientId}
                gradientUnits="userSpaceOnUse"
                x1={0}
                x2={0}
                y1={tempY(COLD_AT_C)}
                y2={tempY(WARM_AT_C)}
              >
                <stop className="chart-cold" offset={0} />
                <stop className="chart-warm" offset={1} />
              </linearGradient>
            </defs>
          )}
          {hours.map((point, index) =>
            index > 0 && dateKeys[index] !== dateKeys[index - 1] ? (
              <g key={`day-${point.time}`}>
                <line className="chart-day-line" x1={left(index)} x2={left(index)} y1={0} y2={HEIGHT} />
                <text className="chart-weekday" x={left(index) + 5} y={WEEKDAY_Y}>
                  {format.weekday(point.time, timeZone)}
                </text>
              </g>
            ) : null,
          )}
          {selected && (
            <line
              className="chart-highlight-line"
              x1={centre(selected.index)}
              x2={centre(selected.index)}
              y1={highlightTop}
              y2={BASELINE}
            />
          )}
          {hours.map((point, index) => {
            if (index % labelStep !== 0) return null;
            return (
              <text key={`hour-${point.time}`} className="chart-hour" x={centre(index)} y={HOUR_LABEL_Y} textAnchor="middle">
                {format.hour(point.time, timeZone)}
              </text>
            );
          })}
          {hours.map((point, index) => {
            if (index % iconStep !== 0) return null;
            const url = conditionIconUrl(point.condition, point.isDaylight, isDark);
            const anchor = iconStep === 1 ? centre(index) : index + 1 < hours.length ? left(index + 1) : centre(index);
            const x = anchor - iconSize / 2;
            return (
              <image
                key={`icon-${point.time}`}
                className="condition-icon"
                href={url}
                x={x}
                y={ICON_TOP}
                width={iconSize}
                height={iconSize}
              />
            );
          })}
          {temperatures.length > 0 && (
            <path
              className="chart-temp-line"
              d={temperatureLine(hours, centre, tempY)}
              stroke={`url(#${gradientId})`}
            />
          )}
          {hours.map((point, index) =>
            index % labelStep === 0 && point.temperature !== undefined ? (
              <g key={`temp-${point.time}`}>
                <circle className="chart-temp-dot" cx={centre(index)} cy={tempY(point.temperature)} r={2.5} />
                <text
                  className="chart-temp-label"
                  x={centre(index)}
                  y={tempY(point.temperature) - 8}
                  textAnchor="middle"
                >
                  {format.degrees(point.temperature)}
                </text>
              </g>
            ) : null,
          )}
          {selectedPoint?.temperature !== undefined && selected && (
            <circle
              className="chart-temp-selected"
              cx={centre(selected.index)}
              cy={tempY(selectedPoint.temperature)}
              r={4.5}
            />
          )}
          <line className="chart-baseline" x1={PAD} x2={width - PAD} y1={BASELINE} y2={BASELINE} />
          {bars}
          {barLabels.map(({ time, x, y, label }) => (
            <text key={`bar-label-${time}`} className="chart-bar-label" x={x} y={y} textAnchor="middle">
              {label}
            </text>
          ))}
          {hours.map((point, index) => {
            if (index % labelStep !== 0) return null;
            return (
              <g key={`wind-${point.time}`}>
                {point.windDirection !== undefined && (
                  <g
                    className="chart-wind-arrow"
                    transform={`translate(${centre(index) - 6} ${WIND_ARROW_Y}) rotate(${point.windDirection} 6 6)`}
                  >
                    <path d="M6 1v10M6 11 3 8M6 11l3-3" />
                  </g>
                )}
                {point.windSpeed !== undefined && (
                  <text className="chart-wind" x={centre(index)} y={WIND_TEXT_Y} textAnchor="middle">
                    {format.windSpeedValue(point.windSpeed)}
                    {point.windGust !== undefined && (
                      <tspan className="chart-gust">({format.windSpeedValue(point.windGust)})</tspan>
                    )}
                  </text>
                )}
              </g>
            );
          })}
          {hours.map((point, index) => (
            <rect
              key={`hit-${point.time}`}
              className="chart-hit"
              data-hour-index={index}
              data-hour={point.time}
              x={left(index)}
              y={0}
              width={step}
              height={HEIGHT}
            />
          ))}
        </svg>
        <div className="chart-readout-region" role="status">
          {selectedPoint && (
            <div className="chart-readout" style={readoutPosition}>
              <p className="chart-readout-time">
                {t("chart.at", {
                  day: format.weekday(selectedPoint.time, timeZone),
                  time: format.time(selectedPoint.time, timeZone),
                })}
              </p>
              <div className="chart-readout-main">
                <span aria-hidden="true">
                  <ConditionIcon condition={selectedPoint.condition} isDaylight={selectedPoint.isDaylight} size={40} />
                </span>
                {selectedPoint.temperature !== undefined && (
                  <b className="chart-readout-temp">{format.degrees(selectedPoint.temperature)}</b>
                )}
                <span>{t(`conditions.${selectedPoint.condition}`)}</span>
              </div>
              <dl>
                {selectedPoint.feelsLike !== undefined && (
                  <>
                    <dt>{t("chart.feelsLike")}</dt>
                    <dd>{format.degrees(selectedPoint.feelsLike)}</dd>
                  </>
                )}
                {readoutPrecipitation?.amount !== undefined && (
                  <>
                    <dt>{t("chart.precipitation")}</dt>
                    <dd>{readoutPrecipitation.amount}</dd>
                  </>
                )}
                {readoutPrecipitation?.chance !== undefined && (
                  <>
                    <dt>{t("chart.chance")}</dt>
                    <dd>{readoutPrecipitation.chance}</dd>
                  </>
                )}
                {(selectedPoint.windSpeed !== undefined || selectedPoint.windDirection !== undefined) && (
                  <>
                    <dt>{t("chart.wind")}</dt>
                    <dd>
                      {selectedPoint.windDirection !== undefined && (
                        <WindArrow degrees={selectedPoint.windDirection} size={11} />
                      )}
                      {selectedPoint.windSpeed !== undefined && ` ${format.windSpeed(selectedPoint.windSpeed)}`}
                      {selectedPoint.windDirection !== undefined && (
                        <span aria-hidden="true"> {format.windDirectionShort(selectedPoint.windDirection)}</span>
                      )}
                    </dd>
                  </>
                )}
                {selectedPoint.windGust !== undefined && (
                  <>
                    <dt>{t("chart.gusts")}</dt>
                    <dd>{format.windSpeed(selectedPoint.windGust)}</dd>
                  </>
                )}
              </dl>
            </div>
          )}
        </div>
      </div>
      {chartFooter && <div className="card-footer chart-footer">{chartFooter}</div>}
    </section>
  );
}
