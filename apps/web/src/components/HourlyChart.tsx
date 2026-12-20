import type { HourlyPoint } from "@vindy/core";
import { useCallback, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, useServices } from "../AppContext.tsx";
import { localDateKey, type FormattedPrecipitation } from "../format.ts";
import {
  ChartGradients,
  ChartIcons,
  ChartWind,
  FreezingLine,
  FreezingLineMask,
  SelectedDot,
  SelectedGuide,
  SelectedHourPill,
  SelectedTemperatureLabel,
  TickDots,
  TickTemperatureLabels,
  collidesWithHourPill,
  type SelectedTemperature,
} from "./ChartParts.tsx";
import {
  HOURLY_BAR_SCALE,
  areaPath,
  barMillimetres,
  computeGuideBounds,
  curveSegments,
  hasBarLabel,
  localDayBounds,
  monotoneCubicPath,
  placeBarLabels,
  precipitationBarHeight,
  precipitationBarOpacity,
  resolveSingleTempLabelY,
  resolveTempLabelPositions,
  temperatureDomain,
  type BarLabelCandidate,
  type BarRect,
} from "./chartGeometry.ts";
import { ConditionIcon } from "./ConditionIcon.tsx";
import type { PairedHourlyWindow } from "./HourlyStrip.tsx";
import { precipitationReadout } from "./precipitationReadout.ts";
import { useChartScrub } from "./useChartScrub.ts";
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
  time: string;
  by: SelectedBy;
}

interface HourBar extends BarRect {
  time: string;
  height: number;
  opacity: number;
}

const HOUR_MS = 3_600_000;
const MAX_HOURS = 48;
const PAIRED_HOURS = 24;
const DEFAULT_WIDTH = 960;
const MIN_WIDTH = 200;
const HEIGHT = 276;
const PAD_X = 26;
const WEEKDAY_Y = 10;
const HOUR_Y = 29;
const ICON_TOP = 37;
const MAX_ICON = 34;
const TEMP_LABEL_CLEARANCE = 19;
const TEMP_CLEARANCE = 28;
const TEMP_BOTTOM_WET = 160;
const TEMP_BOTTOM_DRY = 182;
const BASELINE = 226;
const MAX_BAR = 46;
const MIN_BAR = 4;
const MAX_BAR_WIDTH = 14;
const WIND_ARROW_Y = 235;
const WIND_TEXT_Y = 267;
const BAR_LABEL_EDGE = 2;
const READOUT_FLIP_AT = 0.6;

function axisBounds(
  hours: readonly HourlyPoint[],
  timeZone: string,
  paired: PairedHourlyChartWindow | undefined,
): { startMs: number; endMs: number } {
  const firstMs = Date.parse(hours[0]!.time);
  const lastEndMs = Date.parse(hours.at(-1)!.time) + HOUR_MS;
  if (paired?.window === "tomorrow") {
    const day = localDayBounds(localDateKey(hours[0]!.time, timeZone), timeZone);
    return { startMs: Math.min(firstMs, day.startMs), endMs: Math.max(lastEndMs, day.endMs) };
  }
  const windowHours = paired ? PAIRED_HOURS : MAX_HOURS;
  return { startMs: firstMs, endMs: Math.max(lastEndMs, firstMs + windowHours * HOUR_MS) };
}

function knownTemperature(point: HourlyPoint): number | undefined {
  return Number.isFinite(point.temperature) ? point.temperature : undefined;
}

function hourIndex(target: EventTarget): number | undefined {
  if (!(target instanceof Element)) return undefined;
  const value = target.closest("[data-hour-index]")?.getAttribute("data-hour-index");
  return value === null || value === undefined ? undefined : Number(value);
}

export function HourlyChart({ hourly, timeZone, paired }: HourlyChartProps) {
  const { t } = useTranslation();
  const { timeZone: getDeviceTimeZone } = useServices();
  const format = useFormatter();
  const headingId = useId();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [selection, setSelection] = useState<Selection | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const scrub = useChartScrub((clientX) => {
    const index = nearestIndex(clientX);
    if (index !== undefined) select(index, "tap");
  });
  const stopScrub = scrub.stop;
  const hours = paired ? hourly : hourly.slice(0, MAX_HOURS);

  const stageCallbackRef = useCallback(
    (element: HTMLDivElement | null) => {
      stageRef.current = element;
      if (!element) return;
      const observer =
        typeof ResizeObserver === "function"
          ? new ResizeObserver((entries) => {
              const observed = entries[0]?.contentRect.width;
              if (observed && observed >= MIN_WIDTH) setWidth(Math.round(observed));
            })
          : undefined;
      observer?.observe(element);
      const clearOnOutsideTap = (event: Event) => {
        if (event.target instanceof Node && !element.contains(event.target)) setSelection(null);
      };
      document.addEventListener("pointerdown", clearOnOutsideTap);
      return () => {
        stageRef.current = null;
        observer?.disconnect();
        stopScrub();
        document.removeEventListener("pointerdown", clearOnOutsideTap);
      };
    },
    [stopScrub],
  );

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

  const bounds = axisBounds(hours, timeZone, paired);
  const xLeft = PAD_X;
  const xRight = width - PAD_X;
  const xForMs = (ms: number) =>
    xLeft + ((ms - bounds.startMs) / (bounds.endMs - bounds.startMs)) * (xRight - xLeft);
  const step = xForMs(bounds.startMs + HOUR_MS) - xLeft;
  const lefts = hours.map((point) => xForMs(Date.parse(point.time)));
  const centres = lefts.map((left) => left + step / 2);

  const tickEvery = paired ? 2 : 3;
  const iconEvery = paired ? 1 : tickEvery;
  const iconSize = Math.max(1, Math.min(MAX_ICON, Math.floor(step * iconEvery - 4)));
  const tempTop = ICON_TOP + MAX_ICON + TEMP_CLEARANCE;
  const tempBottom = hasAmount ? TEMP_BOTTOM_WET : TEMP_BOTTOM_DRY;

  const temperatures = hours.flatMap((point) => knownTemperature(point) ?? []);
  const domain = temperatureDomain(temperatures);
  const tempY = (celsius: number) =>
    tempTop + ((domain.max - celsius) / (domain.max - domain.min)) * (tempBottom - tempTop);
  const crossesZero = temperatures.length > 0 && domain.rawMin < 0 && domain.rawMax > 0;
  const curves = curveSegments(
    hours.map((point, index) => {
      const temperature = knownTemperature(point);
      return temperature === undefined ? undefined : { x: centres[index]!, y: tempY(temperature) };
    }),
  ).map(({ startIndex, points }) => {
    const d = monotoneCubicPath(points);
    return { key: hours[startIndex]!.time, d, areaD: areaPath(d, points, BASELINE) };
  });

  const bars: HourBar[] = [];
  const barLabelCandidates: BarLabelCandidate[] = [];
  const barWidth = Math.max(1, Math.min(MAX_BAR_WIDTH, step - 3));
  hours.forEach((point, index) => {
    const precipitation = precipitations[index];
    if (!precipitation) return;
    const mm = barMillimetres(point);
    const height = precipitationBarHeight(mm, MAX_BAR, MIN_BAR, HOURLY_BAR_SCALE);
    const x = centres[index]!;
    const top = BASELINE - height;
    bars.push({
      index,
      time: point.time,
      left: x - barWidth / 2,
      right: x + barWidth / 2,
      top,
      height,
      opacity: precipitationBarOpacity(point.precipitationChance),
    });
    const label = precipitation.amountCompact;
    if (label === undefined || mm === undefined || !hasBarLabel(mm)) return;
    barLabelCandidates.push({ index, x, y: top - 5, mm, label });
  });
  const barLabels = placeBarLabels(barLabelCandidates, {
    bars,
    minX: BAR_LABEL_EDGE,
    maxX: width - BAR_LABEL_EDGE,
  });
  const barTopByIndex = new Map(bars.map((bar) => [bar.index, bar.top]));

  const tempLayoutOptions = {
    minTempLabelY: ICON_TOP + MAX_ICON + TEMP_LABEL_CLEARANCE,
    baseline: BASELINE,
    crossesZero,
    zeroY: tempY(0),
    barTopByKey: barTopByIndex,
    placedBarLabels: barLabels,
  };
  const ticks = hours.flatMap((point, index) => (index % tickEvery === 0 ? [{ point, index }] : []));
  const tickTempInputs = ticks.flatMap(({ point, index }) => {
    const temperature = knownTemperature(point);
    return temperature === undefined
      ? []
      : [{ key: index, x: centres[index]!, y: tempY(temperature), tempCelsius: temperature }];
  });
  const tickTempLabelYs = resolveTempLabelPositions(tickTempInputs, tempLayoutOptions);
  const tickTemps = tickTempInputs.map((input, position) => ({
    idx: input.key,
    cx: input.x,
    ty: input.y,
    labelY: tickTempLabelYs[position]!,
    text: format.degrees(input.tempCelsius),
  }));
  const hourLabels = ticks.map(({ point, index }) => ({
    index,
    x: centres[index]!,
    text: format.hour(point.time, timeZone),
  }));
  const dateKeys = hours.map((point) => localDateKey(point.time, timeZone));

  const foundIndex = selection ? hours.findIndex((point) => point.time === selection.time) : -1;
  const selectedIndex = foundIndex >= 0 ? foundIndex : undefined;
  const selectedPoint = selectedIndex !== undefined ? hours[selectedIndex] : undefined;
  const selectedX = selectedIndex !== undefined ? centres[selectedIndex] : undefined;
  const selectedCelsius = selectedPoint ? knownTemperature(selectedPoint) : undefined;
  const selectedHourText = selectedPoint ? format.hour(selectedPoint.time, timeZone) : "";
  let selectedTemperature: SelectedTemperature | undefined;
  if (selectedIndex !== undefined && selectedX !== undefined && selectedCelsius !== undefined) {
    const dotY = tempY(selectedCelsius);
    selectedTemperature = {
      x: selectedX,
      dotY,
      labelY: resolveSingleTempLabelY(
        { key: selectedIndex, x: selectedX, y: dotY, tempCelsius: selectedCelsius },
        tempLayoutOptions,
      ),
      text: format.degrees(selectedCelsius),
    };
  }
  const guideBounds =
    selectedTemperature && selectedIndex !== undefined
      ? computeGuideBounds(
          selectedTemperature.x,
          selectedTemperature.dotY,
          BASELINE,
          barLabels,
          barTopByIndex.get(selectedIndex),
          selectedTemperature.labelY,
        )
      : undefined;

  const isHourLabelFaded = (label: { x: number; text: string }) =>
    selectedX !== undefined && collidesWithHourPill(label, { x: selectedX, text: selectedHourText });

  const readoutPrecipitation = selectedPoint
    ? precipitationReadout(selectedPoint, format.precipitationUnit(), format, t)
    : null;
  const readoutPosition =
    selectedIndex === undefined
      ? undefined
      : centres[selectedIndex]! / width > READOUT_FLIP_AT
        ? { right: `calc(${(100 * (width - lefts[selectedIndex]!)) / width}% + 10px)` }
        : { left: `calc(${(100 * (lefts[selectedIndex]! + step)) / width}% + 10px)` };

  function select(index: number, by: SelectedBy) {
    const time = hours[Math.max(0, Math.min(hours.length - 1, index))]!.time;
    setSelection((current) => (current?.time === time && current.by === by ? current : { time, by }));
  }

  function nearestIndex(clientX: number): number | undefined {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return undefined;
    const x = ((clientX - rect.left) / rect.width) * width;
    let nearest = 0;
    centres.forEach((centre, index) => {
      if (Math.abs(centre - x) < Math.abs(centres[nearest]! - x)) nearest = index;
    });
    return nearest;
  }

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    if (event.pointerType === "touch" || scrub.isActive()) return;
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
      if (selectedPoint) {
        event.preventDefault();
        setSelection(null);
      }
      return;
    }
    let next: number | undefined;
    if (event.key === "ArrowRight") next = selectedIndex === undefined ? 0 : selectedIndex + 1;
    else if (event.key === "ArrowLeft") next = selectedIndex === undefined ? 0 : selectedIndex - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = hours.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    select(next, "keyboard");
  }

  function onBlur() {
    setSelection((current) => (current && current.by !== "pointer" ? null : current));
  }

  const curveId = `hc-curve-${uid}`;
  const areaId = `hc-area-${uid}`;
  const freezingMaskId = `hc-freezing-${uid}`;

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
      <div className="day-chart-stage" ref={stageCallbackRef} style={{ height: `${HEIGHT}px` }}>
        <svg
          className="day-chart-svg"
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-label={paired ? paired.chartLabel : t("chart.label")}
          tabIndex={0}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onPointerDown={scrub.start}
          onClick={onClick}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        >
          <defs>
            {temperatures.length > 0 && (
              <ChartGradients
                curveId={curveId}
                areaId={areaId}
                tempY={tempY}
                top={tempTop}
                baseline={BASELINE}
              />
            )}
            {crossesZero && (
              <FreezingLineMask
                id={freezingMaskId}
                width={width}
                height={HEIGHT}
                ticks={tickTemps}
                selected={selectedTemperature}
              />
            )}
          </defs>

          {hours.map((point, index) =>
            index > 0 && dateKeys[index] !== dateKeys[index - 1] ? (
              <g key={`day-${point.time}`}>
                <line className="chart-day-line" x1={lefts[index]} x2={lefts[index]} y1={0} y2={HEIGHT} />
                <text className="chart-weekday" x={lefts[index]! + 5} y={WEEKDAY_Y}>
                  {format.weekday(point.time, timeZone)}
                </text>
              </g>
            ) : null,
          )}

          {selectedX !== undefined && guideBounds && <SelectedGuide x={selectedX} bounds={guideBounds} />}

          {curves.map(
            ({ key, areaD }) => areaD && <path key={`area-${key}`} d={areaD} fill={`url(#${areaId})`} />,
          )}

          {crossesZero && (
            <FreezingLine maskId={freezingMaskId} xLeft={xLeft} xRight={xRight} y={tempY(0)} />
          )}

          <line className="day-chart-baseline" x1={xLeft - 2} x2={xRight + 2} y1={BASELINE} y2={BASELINE} />

          {bars.map((bar) => (
            <rect
              key={`bar-${bar.time}`}
              className="day-chart-bar"
              x={bar.left}
              y={bar.top}
              width={barWidth}
              height={bar.height}
              rx={3}
              opacity={bar.index === selectedIndex ? Math.min(1, bar.opacity + 0.14) : bar.opacity}
            />
          ))}

          {curves.map(({ key, d }) => (
            <path key={`curve-${key}`} className="day-chart-curve" d={d} stroke={`url(#${curveId})`} />
          ))}

          <TickDots ticks={tickTemps} selected={selectedTemperature} selectedIndex={selectedIndex} />
          {selectedTemperature && <SelectedDot {...selectedTemperature} />}

          {barLabels.map((label) => (
            <text
              key={`bar-label-${hours[label.index]!.time}`}
              className="day-chart-mm day-chart-halo"
              x={label.x}
              y={label.y}
              textAnchor="middle"
            >
              {label.label}
            </text>
          ))}

          <TickTemperatureLabels ticks={tickTemps} selected={selectedTemperature} />
          {selectedTemperature && <SelectedTemperatureLabel {...selectedTemperature} />}

          {hourLabels.map((label) => (
            <text
              key={`hour-${hours[label.index]!.time}`}
              className={isHourLabelFaded(label) ? "day-chart-hour is-faded" : "day-chart-hour"}
              x={label.x}
              y={HOUR_Y}
              textAnchor="middle"
            >
              {label.text}
            </text>
          ))}
          {selectedX !== undefined && <SelectedHourPill x={selectedX} y={HOUR_Y} text={selectedHourText} />}

          {ticks.map(({ point, index }) => (
            <ChartWind
              key={`wind-${point.time}`}
              point={point}
              x={centres[index]!}
              arrowY={WIND_ARROW_Y}
              textY={WIND_TEXT_Y}
            >
              {point.windGust !== undefined && (
                <tspan className="chart-gust">({format.windSpeedValue(point.windGust)})</tspan>
              )}
            </ChartWind>
          ))}

          {hours.map((point, index) => (
            <rect
              key={`hit-${point.time}`}
              className="chart-hit"
              data-hour-index={index}
              data-hour={point.time}
              x={lefts[index]}
              y={0}
              width={step}
              height={HEIGHT}
            />
          ))}
        </svg>

        <ChartIcons
          columns={hours.flatMap((point, index) =>
            index % iconEvery === 0 ? [{ point, cx: centres[index]! }] : [],
          )}
          chartWidth={width}
          top={ICON_TOP + (MAX_ICON - iconSize) / 2}
          size={iconSize}
        />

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
                {selectedCelsius !== undefined && (
                  <b className="chart-readout-temp">{format.degrees(selectedCelsius)}</b>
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
                {readoutPrecipitation && (
                  <>
                    <dt>{t(readoutPrecipitation.isChanceOnly ? "chart.chance" : "chart.precipitation")}</dt>
                    <dd>{readoutPrecipitation.text}</dd>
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
