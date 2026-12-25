import type { ForecastInterval } from "@vindy/core";
import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { usesTwelveHourClock, type Formatter } from "../format.ts";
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
  clampHourPillX,
  collidesWithHourPill,
  type SelectedTemperature,
} from "./ChartParts.tsx";
import { ConditionIcon } from "./ConditionIcon.tsx";
import {
  HOURLY_BAR_SCALE,
  areaPath,
  barMillimetres,
  computeGuideBounds,
  curveSegments,
  estimateHourLabelWidth,
  hasBarLabel,
  localDayBounds,
  localHourOfDay,
  monotoneCubicPath,
  pickHourTickStep,
  placeBarLabels,
  placeHourLabels,
  precipitationBarHeight,
  precipitationBarOpacity,
  resolveSingleTempLabelY,
  resolveTempLabelPositions,
  temperatureDomain,
  type BarLabelCandidate,
  type HourLabel,
} from "./chartGeometry.ts";
import { intervalLengthsTitle, intervalPrecipReadout, intervalTimeLabel } from "./intervalReadout.ts";
import { useChartScrub } from "./useChartScrub.ts";
import { WindArrow } from "./WindArrow.tsx";

export interface NextDayFirstPoint {
  time: string;
  temperature: number;
}

export interface DayIntervalsChartProps {
  intervals: readonly ForecastInterval[];
  nextDayFirst?: NextDayFirstPoint | undefined;
  date: string;
  isToday: boolean;
  chartDayLabel: string;
  timeZone: string;
  largerScreen: boolean;
}

interface ChartMetrics {
  w: number;
  h: number;
  padX: number;
  hourY: number;
  iconTop: number;
  iconSize: number;
  tempTop: number;
  tempBot: number;
  baseline: number;
  maxBar: number;
  windArrowY: number;
  windTextY: number;
  maxHourColumns: number;
  minColumnGap: number;
  barInset: number;
}

interface AxisBoundsMs {
  startMs: number;
  endMs: number;
}

interface CurveSegmentSpec {
  key: string;
  d: string;
  areaD: string;
  hasTail: boolean;
  tailStartX?: number;
}

interface BarGeometry {
  index: number;
  time: string;
  x: number;
  y: number;
  width: number;
  height: number;
  baseOpacity: number;
  isMulti: boolean;
}

interface IntervalColumn {
  interval: ForecastInterval;
  cx: number;
}

const HOUR_MS = 3_600_000;
const DEFAULT_DESKTOP_WIDTH = 540;
const DEFAULT_PHONE_WIDTH = 390;
const MIN_OBSERVED_WIDTH = 240;
const HOUR_LABEL_GAP_PX = 7;
const HOUR_LABEL_EDGE_PX = 4;
const MIXED_COLUMN_GAP_PX = 26;

function chartMetrics(
  width: number,
  largerScreen: boolean,
  hasPrecip: boolean,
  primaryDurationHours: number,
): ChartMetrics {
  if (largerScreen) {
    return {
      w: width,
      h: 224,
      padX: 32,
      hourY: 13,
      iconTop: 20,
      iconSize: 24,
      tempTop: 72,
      tempBot: hasPrecip ? 114 : 128,
      baseline: 168,
      maxBar: 38,
      windArrowY: 176,
      windTextY: 208,
      maxHourColumns: 8,
      minColumnGap: 44,
      barInset: 2.5,
    };
  }
  const isPhone3h = primaryDurationHours === 3;
  return {
    w: width,
    h: 180,
    padX: 16,
    hourY: 13,
    iconTop: isPhone3h ? 21 : 20,
    iconSize: isPhone3h ? 18 : 20,
    tempTop: 62,
    tempBot: hasPrecip ? 98 : 112,
    baseline: 138,
    maxBar: 28,
    windArrowY: 145,
    windTextY: 172,
    maxHourColumns: 6,
    minColumnGap: 36,
    barInset: 2,
  };
}

function axisBoundsMs(
  intervals: readonly ForecastInterval[],
  intervalStartsMs: readonly number[],
  date: string,
  timeZone: string,
  isToday: boolean,
): AxisBoundsMs {
  const dayBounds = localDayBounds(date, timeZone);
  if (isToday && intervalStartsMs.length > 0) {
    const startMs = intervalStartsMs[0]!;
    const endMs = intervals.at(-1)!.durationHours === 1 ? intervalStartsMs.at(-1)! : dayBounds.endMs;
    return { startMs, endMs: Math.max(startMs + HOUR_MS, endMs) };
  }
  return { startMs: dayBounds.startMs, endMs: Math.max(dayBounds.startMs + HOUR_MS, dayBounds.endMs) };
}

function defaultSelectedIndex(
  intervals: readonly ForecastInterval[],
  timeZone: string,
  isToday: boolean,
): number {
  if (isToday || intervals.length === 0) return 0;
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < intervals.length; i += 1) {
    const distance = Math.abs(localHourOfDay(intervals[i]!.time, timeZone) - 12);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = i;
    }
  }
  return bestIndex;
}

function formatDayEnd(endMs: number, timeZone: string, format: Formatter): string {
  const text = format.hour(new Date(endMs).toISOString(), timeZone);
  return usesTwelveHourClock(format.locale) ? text : text.replace(/(?<!\d)0{1,2}(?!\d)/, "24");
}

function intervalColumn(
  interval: ForecastInterval,
  startX: number,
  endX: number,
): IntervalColumn {
  return { interval, cx: interval.durationHours > 1 ? (startX + endX) / 2 : startX };
}

export function DayIntervalsChart({
  intervals,
  nextDayFirst,
  date,
  isToday,
  chartDayLabel,
  timeZone,
  largerScreen,
}: DayIntervalsChartProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  const [selectedTime, setSelectedTime] = useState<string | null>(() => {
    const idx = defaultSelectedIndex(intervals, timeZone, isToday);
    return intervals[idx]?.time ?? null;
  });
  const [observedWidth, setObservedWidth] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const scrub = useChartScrub((clientX) => selectIndex(pickNearestIndex(clientX)));
  const stopScrub = scrub.stop;

  const stageCallbackRef = useCallback((node: HTMLDivElement | null) => {
    stageRef.current = node;
    if (!node) {
      stopScrub();
      return;
    }
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && width >= MIN_OBSERVED_WIDTH) {
        const rounded = Math.round(width);
        setObservedWidth((prev) => (prev === rounded ? prev : rounded));
      }
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      stopScrub();
    };
  }, [stopScrub]);

  const fallbackWidth = largerScreen ? DEFAULT_DESKTOP_WIDTH : DEFAULT_PHONE_WIDTH;
  const chartWidth = observedWidth ?? fallbackWidth;

  const geometry = useMemo(() => {
    const intervalStartsMs = intervals.map((interval) => Date.parse(interval.time));
    const hours = intervals.map((interval) => localHourOfDay(interval.time, timeZone));

    const uniqueDurations: number[] = [];
    for (const interval of intervals) {
      if (!uniqueDurations.includes(interval.durationHours)) {
        uniqueDurations.push(interval.durationHours);
      }
    }
    const isUniformMulti = uniqueDurations.length === 1 && uniqueDurations[0]! > 1;
    const primaryDurationHours = uniqueDurations[0] ?? 1;

    const precipitations = intervals.map((interval) =>
      format.precipitation({
        amount: interval.precipitation,
        min: interval.precipitationMin,
        max: interval.precipitationMax,
        chance: interval.precipitationChance,
        condition: interval.condition,
      }),
    );

    const hasPrecip = intervals.some((interval, index) => {
      const mm = barMillimetres(interval);
      return precipitations[index]?.amountCompact !== undefined && mm !== undefined && mm > 0;
    });
    const hasWind = intervals.some(
      (interval) => interval.windSpeed !== undefined || interval.windDirection !== undefined,
    );

    const g = chartMetrics(chartWidth, largerScreen, hasPrecip, primaryDurationHours);
    const bounds = axisBoundsMs(intervals, intervalStartsMs, date, timeZone, isToday);
    const innerW = g.w - g.padX * 2;
    const spanMs = Math.max(HOUR_MS, bounds.endMs - bounds.startMs);
    const xForMs = (ms: number) => g.padX + ((ms - bounds.startMs) / spanMs) * innerW;

    const xLeft = xForMs(bounds.startMs);
    const xRight = xForMs(bounds.endMs);
    const intervalXs = intervalStartsMs.map((ms) => xForMs(ms));
    const intervalEndXs = intervals.map((interval, i) =>
      Math.min(xRight, xForMs(Math.min(bounds.endMs, intervalStartsMs[i]! + interval.durationHours * HOUR_MS))),
    );

    const lastInterval = intervals.at(-1);
    const lastIntervalMs = intervalStartsMs.at(-1);
    const lastIntervalX = intervalXs.at(-1);
    const nextMs = nextDayFirst ? Date.parse(nextDayFirst.time) : Number.NaN;
    const hasTailExtension =
      !isToday &&
      nextDayFirst !== undefined &&
      Number.isFinite(nextDayFirst.temperature) &&
      Number.isFinite(nextMs) &&
      lastInterval !== undefined &&
      lastInterval.temperature !== undefined &&
      Number.isFinite(lastInterval.temperature) &&
      lastIntervalMs !== undefined &&
      lastIntervalX !== undefined &&
      nextMs > lastIntervalMs &&
      lastIntervalX < xRight - 1;

    const temperatures = intervals.flatMap((interval) =>
      interval.temperature !== undefined && Number.isFinite(interval.temperature) ? [interval.temperature] : [],
    );
    if (hasTailExtension && nextDayFirst) {
      temperatures.push(nextDayFirst.temperature);
    }
    const hasTemperatures = temperatures.length > 0;
    const domain = temperatureDomain(temperatures, 0.3, 5);
    const tempSpan = Math.max(1, domain.max - domain.min);
    const tempY = (celsius: number) =>
      g.tempTop + ((domain.max - celsius) / tempSpan) * (g.tempBot - g.tempTop);

    const columns = intervals.map((interval, i) =>
      intervalColumn(interval, Math.max(xLeft, intervalXs[i]!), intervalEndXs[i]!),
    );
    const hourTexts = intervals.map((interval) => format.hour(interval.time, timeZone));
    const widestHourText = Math.max(0, ...hourTexts.map(estimateHourLabelWidth));
    const pxPerHour = (innerW * HOUR_MS) / spanMs;
    const tickStep = pickHourTickStep({
      hours: isToday ? Math.min(24, Math.floor((bounds.endMs - bounds.startMs) / HOUR_MS) + 1) : 24,
      pxPerHour,
      maxColumns: g.maxHourColumns,
      minGap: Math.max(g.minColumnGap, widestHourText + HOUR_LABEL_GAP_PX),
    });
    const isHourTick = (i: number) =>
      (isToday ? Math.round((intervalStartsMs[i]! - bounds.startMs) / HOUR_MS) : Math.round(hours[i]!)) %
        tickStep ===
      0;

    const shownIndices: number[] = [];
    for (let i = 0; i < intervals.length; i += 1) {
      const isMulti = intervals[i]!.durationHours > 1;
      if (!isMulti && !isHourTick(i)) continue;
      const previous = shownIndices.at(-1);
      if (!isUniformMulti && previous !== undefined && intervalXs[i]! - intervalXs[previous]! < MIXED_COLUMN_GAP_PX) {
        if (!isMulti || intervals[previous]!.durationHours > 1) continue;
        shownIndices.pop();
      }
      shownIndices.push(i);
    }
    if (shownIndices.length === 0 && intervals.length > 0) {
      shownIndices.push(0);
      if (intervals.length > 1) shownIndices.push(intervals.length - 1);
    }

    const labelStride = isUniformMulti
      ? Math.ceil((widestHourText + HOUR_LABEL_GAP_PX) / (primaryDurationHours * pxPerHour))
      : 1;
    const hourCandidates: HourLabel[] = shownIndices
      .filter((_, position) => position % labelStride === 0)
      .map((i) => ({
        key: intervals[i]!.time,
        ms: intervalStartsMs[i]!,
        hour: Math.round(hours[i]!),
        x: intervalXs[i]!,
        text: hourTexts[i]!,
      }));
    if (!isToday || (intervals.at(-1)?.durationHours ?? 1) > 1) {
      hourCandidates.push({
        key: "day-end",
        ms: bounds.endMs,
        hour: 24,
        x: xRight,
        text: formatDayEnd(bounds.endMs, timeZone, format),
      });
    }
    const hourLabels = placeHourLabels(hourCandidates, HOUR_LABEL_GAP_PX);

    const segments: CurveSegmentSpec[] = curveSegments(
      intervals.map((interval, i) =>
        interval.temperature !== undefined && Number.isFinite(interval.temperature)
          ? { x: intervalXs[i]!, y: tempY(interval.temperature) }
          : undefined,
      ),
    ).map((seg) => {
      const attachesTail = hasTailExtension && seg.endIndex === intervals.length - 1 && nextDayFirst !== undefined;
      const pts = attachesTail
        ? [...seg.points, { x: xForMs(nextMs), y: tempY(nextDayFirst.temperature) }]
        : seg.points;
      const d = monotoneCubicPath(pts);
      return {
        key: `${seg.startIndex}-${seg.endIndex}`,
        d,
        areaD: areaPath(d, pts, g.baseline),
        hasTail: attachesTail,
        ...(attachesTail && { tailStartX: seg.points.at(-1)!.x }),
      };
    });

    const barTopByIndex = new Map<number, number>();
    const barLabelCandidates: BarLabelCandidate[] = [];
    const barGeometries: BarGeometry[] = [];

    for (let i = 0; i < intervals.length; i += 1) {
      const interval = intervals[i]!;
      const precip = precipitations[i];
      const mm = barMillimetres(interval);
      if (!precip?.amountCompact || mm === undefined || mm <= 0) continue;

      const isMulti = interval.durationHours > 1;
      let barX: number;
      let barW: number;
      if (isMulti) {
        const rawStart = Math.max(xLeft, intervalXs[i]!);
        const rawEnd = intervalEndXs[i]!;
        barX = rawStart + g.barInset;
        barW = Math.max(4, rawEnd - g.barInset - barX);
      } else {
        barW = largerScreen ? 14 : 9;
        barX = Math.max(xLeft - barW / 2, Math.min(xRight - barW / 2, intervalXs[i]! - barW / 2));
      }

      const barScale = interval.durationHours === 6 ? 2.5 : HOURLY_BAR_SCALE;
      const bh = precipitationBarHeight(mm, g.maxBar, 4, barScale);
      const baseOpacity = precipitationBarOpacity(interval.precipitationChance);
      const barTop = g.baseline - bh;
      barTopByIndex.set(i, barTop);

      barGeometries.push({
        index: i,
        time: interval.time,
        x: barX,
        y: barTop,
        width: barW,
        height: bh,
        baseOpacity,
        isMulti,
      });

      if (largerScreen && hasBarLabel(mm)) {
        barLabelCandidates.push({
          index: i,
          x: barX + barW / 2,
          y: barTop - 5,
          mm,
          label: precip.amountCompact,
        });
      }
    }

    const placedBarLabels = placeBarLabels(barLabelCandidates, { minX: 2, maxX: g.w - 2 });
    const crossesZero = hasTemperatures && domain.rawMin < 0 && domain.rawMax > 0;
    const zeroY = tempY(0);
    const tempLayoutOptions = {
      minTempLabelY: g.iconTop + g.iconSize + 19,
      baseline: g.baseline,
      crossesZero,
      zeroY,
      barTopByKey: barTopByIndex,
      placedBarLabels,
    };

    const tickTempInputs = shownIndices.flatMap((idx) => {
      const temp = intervals[idx]!.temperature;
      if (temp === undefined || !Number.isFinite(temp)) return [];
      return [{ key: idx, x: intervalXs[idx]!, y: tempY(temp), tempCelsius: temp }];
    });
    const tickTempYs = resolveTempLabelPositions(tickTempInputs, tempLayoutOptions);
    const tickTemps = tickTempInputs.map((input, pos) => ({
      idx: input.key,
      cx: input.x,
      ty: input.y,
      labelY: tickTempYs[pos]!,
      text: format.degrees(input.tempCelsius),
    }));

    const boundaryMs = new Set<number>();
    for (let i = 0; i < intervals.length; i += 1) {
      const interval = intervals[i]!;
      if (interval.durationHours > 1) {
        boundaryMs.add(Math.max(bounds.startMs, intervalStartsMs[i]!));
        boundaryMs.add(Math.min(bounds.endMs, intervalStartsMs[i]! + interval.durationHours * HOUR_MS));
      }
    }
    const boundaryXs = [...boundaryMs].map((ms) => ({ ms, x: xForMs(ms) }));

    return {
      intervalStartsMs,
      hourTexts,
      hourLabels,
      columns,
      uniqueDurations,
      isUniformMulti,
      precipitations,
      hasPrecip,
      hasWind,
      g,
      bounds,
      xLeft,
      xRight,
      intervalXs,
      intervalEndXs,
      hasTemperatures,
      tempY,
      shownIndices,
      segments,
      barTopByIndex,
      barGeometries,
      placedBarLabels,
      crossesZero,
      zeroY,
      tempLayoutOptions,
      tickTemps,
      boundaryXs,
    };
  }, [intervals, nextDayFirst, date, isToday, timeZone, largerScreen, chartWidth, format]);

  if (intervals.length === 0) return null;

  const foundIndex = selectedTime !== null ? intervals.findIndex((i) => i.time === selectedTime) : -1;
  const sel = foundIndex >= 0 ? foundIndex : defaultSelectedIndex(intervals, timeZone, isToday);
  const selInterval = intervals[sel]!;
  const selStartMs = geometry.intervalStartsMs[sel]!;
  const selEndMs = selStartMs + selInterval.durationHours * HOUR_MS;
  const selX = geometry.intervalXs[sel]!;
  const { g, xLeft, xRight } = geometry;

  const selTemp =
    selInterval.temperature !== undefined && Number.isFinite(selInterval.temperature)
      ? selInterval.temperature
      : undefined;
  const selDotY = selTemp !== undefined ? geometry.tempY(selTemp) : undefined;
  const selTempText = selTemp !== undefined ? format.degrees(selTemp) : undefined;
  const selTempLabelY =
    selTemp !== undefined && selDotY !== undefined
      ? resolveSingleTempLabelY(
          { key: sel, x: selX, y: selDotY, tempCelsius: selTemp },
          geometry.tempLayoutOptions,
        )
      : undefined;

  const selTemperature: SelectedTemperature | undefined =
    selTempText !== undefined && selDotY !== undefined && selTempLabelY !== undefined
      ? { x: selX, dotY: selDotY, labelY: selTempLabelY, text: selTempText }
      : undefined;
  const selIsMulti = selInterval.durationHours > 1;
  const selBandStart = Math.max(xLeft, selX);
  const selBandW = selIsMulti ? Math.max(4, geometry.intervalEndXs[sel]! - selBandStart) : 0;
  const guideBounds =
    !selIsMulti && selDotY !== undefined
      ? computeGuideBounds(
          selX,
          selDotY,
          g.baseline,
          geometry.placedBarLabels,
          geometry.barTopByIndex.get(sel),
          selTempLabelY,
        )
      : undefined;

  const isMixedLengths = geometry.uniqueDurations.length > 1;
  const chartTitle = intervalLengthsTitle(geometry.uniqueDurations, t);
  const headerPrecipUnit = geometry.isUniformMulti
    ? t("daySheet.unitPerHours", { unit: format.precipitationUnit(), hours: geometry.uniqueDurations[0] })
    : isMixedLengths
      ? t("daySheet.unitPerHours", {
          unit: format.precipitationUnit(),
          hours: `${Math.min(...geometry.uniqueDurations)}\u2013${Math.max(...geometry.uniqueDurations)}`,
        })
      : format.precipitationUnit();
  const windUnitLabel = t(`units.windSpeedUnits.${format.windSpeedUnit}`);
  const chartAside = [
    geometry.hasPrecip ? t("daySheet.precipUnitHeader", { unit: headerPrecipUnit }) : undefined,
    geometry.hasWind ? t("daySheet.windUnitHeader", { unit: windUnitLabel }) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  const selPrecipReadout = intervalPrecipReadout(selInterval, isMixedLengths, format, t);
  const rangeTag = intervalTimeLabel(selInterval, timeZone, format);
  const selPillText = geometry.hourTexts[sel]!;
  const selPillX = clampHourPillX(selX, selPillText, g.w, HOUR_LABEL_EDGE_PX);
  const shownColumns = geometry.shownIndices.map((idx) => geometry.columns[idx]!);
  const condLabel = t(`conditions.${selInterval.condition}`);
  const ariaValueText = [
    rangeTag,
    condLabel,
    selTempText,
    selPrecipReadout?.aria,
    selInterval.windSpeed !== undefined
      ? t("daySheet.readoutWind", { speed: format.windSpeed(selInterval.windSpeed) })
      : undefined,
  ]
    .filter(Boolean)
    .join(", ");

  function pickNearestIndex(clientX: number): number {
    const stage = stageRef.current;
    if (!stage) return sel;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0) return sel;
    const relX = ((clientX - rect.left) / rect.width) * g.w;
    let bestIdx = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < intervals.length; i += 1) {
      const interval = intervals[i]!;
      let dist: number;
      if (interval.durationHours > 1) {
        const xStart = Math.max(xLeft, geometry.intervalXs[i]!);
        const xEnd = geometry.intervalEndXs[i]!;
        dist = relX < xStart ? xStart - relX : relX > xEnd ? relX - xEnd : 0;
      } else {
        dist = Math.abs(geometry.intervalXs[i]! - relX);
      }
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function selectIndex(next: number) {
    const clamped = Math.max(0, Math.min(intervals.length - 1, next));
    const nextTime = intervals[clamped]?.time ?? null;
    setSelectedTime((prev) => (prev === nextTime ? prev : nextTime));
  }

  function onStagePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || scrub.isActive()) return;
    selectIndex(pickNearestIndex(event.clientX));
  }

  function onStagePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button === 0) event.preventDefault();
    scrub.start(event);
  }

  function onSliderKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    const last = intervals.length - 1;
    let next: number | undefined;
    if (event.key === "ArrowRight") next = Math.min(last, sel + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, sel - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    selectIndex(next);
  }

  const gradId = `dc-grad-${uid}`;
  const areaGradId = `dc-area-${uid}`;
  const axisClipId = `dc-axis-${uid}`;
  const zeroMaskId = `dc-zmask-${uid}`;
  const solidClipId = `dc-solid-${uid}`;
  const tailClipId = `dc-tail-${uid}`;
  const bandTop = g.iconTop - 2;
  const bandH = g.windTextY + 6 - bandTop;
  const tailSeg = geometry.segments.find((seg) => seg.hasTail);

  return (
    <div className="day-chart-card">
      <div className="day-chart-readout">
        <span className="day-chart-readout-left">
          <span className="day-chart-readout-time">{rangeTag}</span>
          <ConditionIcon
            condition={selInterval.condition}
            isDaylight={selInterval.isDaylight}
            size={19}
            decorative
          />
          {largerScreen && (
            <>
              <span className="day-chart-readout-cond">{condLabel}</span>
              <span className="day-chart-readout-sep" aria-hidden="true">
                ·
              </span>
            </>
          )}
          {selTempText && <span className="day-chart-readout-temp">{selTempText}</span>}
        </span>
        {selPrecipReadout && (
          <span className={selPrecipReadout.className}>{selPrecipReadout.text}</span>
        )}
        {(selInterval.windSpeed !== undefined || selInterval.windDirection !== undefined) && (
          <span className="day-chart-readout-wind">
            {selInterval.windDirection !== undefined && (
              <WindArrow degrees={selInterval.windDirection} size={11} />
            )}
            {selInterval.windSpeed !== undefined && (
              <span>{format.windSpeed(selInterval.windSpeed)}</span>
            )}
          </span>
        )}
      </div>
      <div className="day-chart-head">
        <span className="day-chart-title">{chartTitle}</span>
        {chartAside && <span className="day-chart-aside">{chartAside}</span>}
      </div>
      <div
        ref={stageCallbackRef}
        className="day-chart-stage"
        style={{ height: `${g.h}px` }}
        onPointerMove={onStagePointerMove}
        onPointerDown={onStagePointerDown}
      >
        <svg
          className="day-chart-svg"
          viewBox={`0 0 ${g.w} ${g.h}`}
          role="slider"
          tabIndex={0}
          aria-label={t("daySheet.chartLabel", { day: chartDayLabel })}
          aria-valuemin={0}
          aria-valuemax={intervals.length - 1}
          aria-valuenow={sel}
          aria-valuetext={ariaValueText}
          onKeyDown={onSliderKeyDown}
        >
          <defs>
            {geometry.hasTemperatures && (
              <ChartGradients
                curveId={gradId}
                areaId={areaGradId}
                tempY={geometry.tempY}
                top={g.tempTop}
                baseline={g.baseline}
              />
            )}
            <clipPath id={axisClipId}>
              <rect x={xLeft} y={0} width={Math.max(0, xRight - xLeft)} height={g.h} />
            </clipPath>
            {tailSeg && tailSeg.tailStartX !== undefined && (
              <>
                <clipPath id={solidClipId}>
                  <rect x={0} y={0} width={tailSeg.tailStartX} height={g.h} />
                </clipPath>
                <clipPath id={tailClipId}>
                  <rect
                    x={tailSeg.tailStartX}
                    y={0}
                    width={Math.max(0, xRight - tailSeg.tailStartX)}
                    height={g.h}
                  />
                </clipPath>
              </>
            )}
            {geometry.crossesZero && (
              <FreezingLineMask
                id={zeroMaskId}
                width={g.w}
                height={g.h}
                ticks={geometry.tickTemps}
                selected={selTemperature}
              />
            )}
          </defs>

          {selIsMulti ? (
            <rect
              className="day-chart-sel-band"
              x={0}
              y={bandTop}
              width={selBandW}
              height={bandH}
              rx={7}
              style={{ transform: `translateX(${selBandStart.toFixed(1)}px)` }}
            />
          ) : (
            guideBounds && <SelectedGuide x={selX} bounds={guideBounds} />
          )}

          {geometry.segments.map(
            (seg) =>
              seg.areaD && (
                <path
                  key={`area-${seg.key}`}
                  d={seg.areaD}
                  fill={`url(#${areaGradId})`}
                  clipPath={`url(#${axisClipId})`}
                />
              ),
          )}

          {geometry.crossesZero && (
            <FreezingLine
              maskId={zeroMaskId}
              xLeft={xLeft}
              xRight={xRight}
              y={geometry.zeroY}
              labelInside={!largerScreen}
            />
          )}

          <line
            className="day-chart-baseline"
            x1={xLeft - 2}
            y1={g.baseline}
            x2={xRight + 2}
            y2={g.baseline}
          />

          {geometry.boundaryXs.map(({ ms, x }) => (
            <line
              key={`btick-${ms}`}
              className="day-chart-baseline"
              x1={x}
              y1={g.baseline}
              x2={x}
              y2={g.baseline + 4}
            />
          ))}

          {geometry.barGeometries.map((bar) => {
            const isSelBar = bar.index === sel;
            const opacity = isSelBar ? Math.min(1, bar.baseOpacity + 0.14) : bar.baseOpacity;
            return (
              <rect
                key={`bar-${bar.time}`}
                className={
                  bar.isMulti && isSelBar ? "day-chart-bar is-selected-multi" : "day-chart-bar"
                }
                x={bar.x}
                y={bar.y}
                width={bar.width}
                height={bar.height}
                rx={3}
                opacity={opacity}
              />
            );
          })}

          {geometry.segments.map((seg) =>
            seg.d ? (
              seg.hasTail ? (
                <g key={`curve-${seg.key}`}>
                  <path
                    className="day-chart-curve"
                    d={seg.d}
                    stroke={`url(#${gradId})`}
                    clipPath={`url(#${solidClipId})`}
                  />
                  <path
                    className="day-chart-curve-tail"
                    d={seg.d}
                    stroke={`url(#${gradId})`}
                    clipPath={`url(#${tailClipId})`}
                  />
                </g>
              ) : (
                <path
                  key={`curve-${seg.key}`}
                  className="day-chart-curve"
                  d={seg.d}
                  stroke={`url(#${gradId})`}
                />
              )
            ) : null,
          )}

          <TickDots
            ticks={geometry.tickTemps}
            selected={selIsMulti ? undefined : selTemperature}
            selectedIndex={sel}
          />

          {selTemperature && <SelectedDot {...selTemperature} />}

          {geometry.placedBarLabels.map((label) => (
            <text
              key={`mm-${label.index}`}
              x={label.x}
              y={label.y}
              textAnchor="middle"
              className="day-chart-mm day-chart-halo"
            >
              {label.label}
            </text>
          ))}

          <TickTemperatureLabels ticks={geometry.tickTemps} selected={selTemperature} />

          {selTemperature && <SelectedTemperatureLabel {...selTemperature} />}

          {geometry.hourLabels.map((label) => {
            const halfWidth = estimateHourLabelWidth(label.text) / 2;
            const minX = halfWidth + HOUR_LABEL_EDGE_PX;
            const maxX = g.w - halfWidth - HOUR_LABEL_EDGE_PX;
            const clampedX = minX <= maxX ? Math.max(minX, Math.min(maxX, label.x)) : g.w / 2;
            const faded = !selIsMulti && collidesWithHourPill({ x: clampedX, text: label.text }, { x: selPillX, text: selPillText });
            const isEdge = selIsMulti && (label.ms === selStartMs || label.ms === selEndMs);
            const cls = faded
              ? "day-chart-hour is-faded"
              : isEdge
                ? "day-chart-hour selected"
                : "day-chart-hour";
            return (
              <text
                key={`hour-${label.key}`}
                data-hour-tick={label.hour}
                x={clampedX}
                y={g.hourY}
                textAnchor="middle"
                className={cls}
              >
                {label.text}
              </text>
            );
          })}

          {!selIsMulti && <SelectedHourPill x={selPillX} y={g.hourY} text={selPillText} />}

          {shownColumns.map((item) => (
            <ChartWind
              key={`wind-${item.interval.time}`}
              point={item.interval}
              x={item.cx}
              arrowY={g.windArrowY}
              textY={g.windTextY}
            />
          ))}
        </svg>

        <ChartIcons
          columns={shownColumns.map((item) => ({ point: item.interval, cx: item.cx }))}
          chartWidth={g.w}
          top={g.iconTop}
          size={g.iconSize}
        />
      </div>
    </div>
  );
}
