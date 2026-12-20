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
import { ConditionIcon } from "./ConditionIcon.tsx";
import {
  BAR_LABEL_FROM_MM,
  COLD_SCALE_C,
  WARM_SCALE_C,
  computeGuideBounds,
  estimateHourLabelWidth,
  estimateTempLabelWidth,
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
  type Point2D,
} from "./chartGeometry.ts";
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

interface PrecipReadout {
  text: string;
  aria: string;
  className: string;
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
  idx: number;
  interval: ForecastInterval;
  cx: number;
  isMulti: boolean;
}

const HOUR_MS = 3_600_000;
const DEFAULT_DESKTOP_WIDTH = 540;
const DEFAULT_PHONE_WIDTH = 334;
const MIN_OBSERVED_WIDTH = 240;
const TOUCH_INTENT_THRESHOLD_PX = 6;
const HOUR_LABEL_GAP_PX = 7;
const PILL_GAP_PX = 4;
const MIXED_COLUMN_GAP_PX = 26;
const PILL_PADDING_PX = 12;
const COLUMN_FADE_DISTANCE_PX = 28;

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
    padX: 22,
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
  idx: number,
  interval: ForecastInterval,
  startX: number,
  endX: number,
): IntervalColumn {
  const isMulti = interval.durationHours > 1;
  return { idx, interval, cx: isMulti ? (startX + endX) / 2 : startX, isMulti };
}

function barMillimetres(interval: ForecastInterval): number | undefined {
  if (Number.isFinite(interval.precipitation) && interval.precipitation! > 0) return interval.precipitation;
  if (Number.isFinite(interval.precipitationMax) && interval.precipitationMax! > 0) return interval.precipitationMax;
  if (Number.isFinite(interval.precipitation)) return interval.precipitation;
  return undefined;
}

function formatIntervalReadoutPrecip(
  interval: ForecastInterval,
  formatted: ReturnType<Formatter["precipitation"]>,
  intervalPrecipUnit: string,
  format: Formatter,
  t: ReturnType<typeof useTranslation>["t"],
): PrecipReadout | null {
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
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const stageCallbackRef = useCallback((node: HTMLDivElement | null) => {
    stageRef.current = node;
    if (!node) {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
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
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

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
      intervalColumn(i, interval, Math.max(xLeft, intervalXs[i]!), intervalEndXs[i]!),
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

    const rawSegments: { startIdx: number; endIdx: number; pts: Point2D[] }[] = [];
    let currentPts: Point2D[] = [];
    let currentStart = -1;
    for (let i = 0; i < intervals.length; i += 1) {
      const temp = intervals[i]!.temperature;
      if (temp !== undefined && Number.isFinite(temp)) {
        if (currentPts.length === 0) currentStart = i;
        currentPts.push({ x: intervalXs[i]!, y: tempY(temp) });
      } else if (currentPts.length > 0) {
        rawSegments.push({ startIdx: currentStart, endIdx: i - 1, pts: currentPts });
        currentPts = [];
      }
    }
    if (currentPts.length > 0) {
      rawSegments.push({ startIdx: currentStart, endIdx: intervals.length - 1, pts: currentPts });
    }

    const curveSegments: CurveSegmentSpec[] = rawSegments.map((seg) => {
      const attachesTail = hasTailExtension && seg.endIdx === intervals.length - 1 && nextDayFirst !== undefined;
      const pts = attachesTail
        ? [...seg.pts, { x: xForMs(nextMs), y: tempY(nextDayFirst.temperature) }]
        : seg.pts;
      const d = monotoneCubicPath(pts);
      const firstPt = pts[0];
      const lastPt = pts.at(-1);
      const areaD =
        firstPt && lastPt && pts.length > 1
          ? `${d} L${lastPt.x.toFixed(1)},${g.baseline} L${firstPt.x.toFixed(1)},${g.baseline} Z`
          : "";
      return {
        key: `${seg.startIdx}-${seg.endIdx}`,
        d,
        areaD,
        hasTail: attachesTail,
        ...(attachesTail && { tailStartX: seg.pts.at(-1)!.x }),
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

      const barScale = interval.durationHours === 6 ? 2.5 : 1.6;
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

      if (largerScreen && Math.round(mm * 10) / 10 >= BAR_LABEL_FROM_MM) {
        barLabelCandidates.push({
          index: i,
          x: barX + barW / 2,
          y: barTop - 5,
          mm,
          label: precip.amountCompact,
        });
      }
    }

    const placedBarLabels = placeBarLabels(barLabelCandidates);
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
      curveSegments,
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

  const selIsMulti = selInterval.durationHours > 1;
  const selBandStart = Math.max(xLeft, selX);
  const selBandW = selIsMulti ? Math.max(4, geometry.intervalEndXs[sel]! - selBandStart) : 0;
  const guideBounds =
    !selIsMulti && selDotY !== undefined
      ? computeGuideBounds(selX, selDotY, g.baseline, geometry.placedBarLabels, geometry.barTopByIndex.get(sel))
      : undefined;

  const isMixedLengths = geometry.uniqueDurations.length > 1;
  const chartTitle = geometry.uniqueDurations
    .map((d) => (d === 1 ? t("daily.intervalHourly") : t("daily.intervalEveryHours", { hours: d })))
    .join(" · ");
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

  const selPrecipUnit =
    selIsMulti || isMixedLengths
      ? t("daySheet.unitPerHours", {
          unit: format.precipitationUnit(),
          hours: selInterval.durationHours,
        })
      : format.precipitationUnit();
  const selPrecipReadout = formatIntervalReadoutPrecip(
    selInterval,
    geometry.precipitations[sel] ?? null,
    selPrecipUnit,
    format,
    t,
  );
  const selEndIso = new Date(selEndMs).toISOString();
  const rangeTag = selIsMulti
    ? `${format.hour(selInterval.time, timeZone)}\u2013${format.hour(selEndIso, timeZone)}`
    : format.time(selInterval.time, timeZone);
  const selPillText = geometry.hourTexts[sel]!;
  const selPillWidth = Math.max(26, estimateHourLabelWidth(selPillText) + PILL_PADDING_PX);
  const shownColumns = geometry.shownIndices.map((idx) => geometry.columns[idx]!);
  if (!selIsMulti && !geometry.shownIndices.includes(sel)) shownColumns.push(geometry.columns[sel]!);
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
    if (event.pointerType !== "mouse" || dragCleanupRef.current !== null) return;
    selectIndex(pickNearestIndex(event.clientX));
  }

  function onStagePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragCleanupRef.current?.();

    const pointerId = event.pointerId;
    const isMouse = event.pointerType === "mouse";
    const startX = event.clientX;
    const startY = event.clientY;
    let engaged = isMouse;
    let cancelled = false;

    if (isMouse) {
      event.preventDefault();
      selectIndex(pickNearestIndex(event.clientX));
    }

    const onWindowMove = (moveEvent: globalThis.PointerEvent) => {
      if (moveEvent.pointerId !== pointerId || cancelled) return;
      if (!engaged) {
        const dx = Math.abs(moveEvent.clientX - startX);
        const dy = Math.abs(moveEvent.clientY - startY);
        if (Math.max(dx, dy) < TOUCH_INTENT_THRESHOLD_PX) return;
        if (dy > dx) {
          cancelled = true;
          return;
        }
        engaged = true;
      }
      moveEvent.preventDefault();
      selectIndex(pickNearestIndex(moveEvent.clientX));
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onWindowMove);
      window.removeEventListener("pointerup", onWindowEnd);
      window.removeEventListener("pointercancel", onWindowEnd);
      dragCleanupRef.current = null;
    };

    const onWindowEnd = (endEvent: globalThis.PointerEvent) => {
      if (endEvent.pointerId !== pointerId) return;
      cleanup();
      if (!isMouse && !engaged && !cancelled && endEvent.type === "pointerup") {
        selectIndex(pickNearestIndex(endEvent.clientX));
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onWindowMove, { passive: false });
    window.addEventListener("pointerup", onWindowEnd);
    window.addEventListener("pointercancel", onWindowEnd);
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
  const tailSeg = geometry.curveSegments.find((seg) => seg.hasTail);

  return (
    <div className="day-chart-card">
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
              <>
                <linearGradient
                  id={gradId}
                  gradientUnits="userSpaceOnUse"
                  x1={0}
                  x2={0}
                  y1={geometry.tempY(COLD_SCALE_C)}
                  y2={geometry.tempY(WARM_SCALE_C)}
                >
                  <stop offset="0%" className="day-chart-stop-cold" />
                  <stop offset="100%" className="day-chart-stop-warm" />
                </linearGradient>
                <linearGradient
                  id={areaGradId}
                  gradientUnits="userSpaceOnUse"
                  x1={0}
                  x2={0}
                  y1={g.tempTop}
                  y2={g.baseline}
                >
                  <stop offset="0%" className="day-chart-area-top" />
                  <stop offset="68%" className="day-chart-area-mid" />
                  <stop offset="100%" className="day-chart-area-bot" />
                </linearGradient>
              </>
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
              <mask id={zeroMaskId} maskUnits="userSpaceOnUse" x={0} y={0} width={g.w} height={g.h}>
                <rect x={0} y={0} width={g.w} height={g.h} fill="#fff" />
                {geometry.tickTemps.map((tp) => {
                  const mw = estimateTempLabelWidth(tp.text) + 14;
                  const isFaded = Math.abs(tp.cx - selX) < COLUMN_FADE_DISTANCE_PX;
                  return (
                    <rect
                      key={`zmask-${tp.idx}`}
                      x={tp.cx - mw / 2}
                      y={tp.labelY - 13}
                      width={mw}
                      height={17}
                      rx={3}
                      fill="#000"
                      opacity={isFaded ? 0 : 1}
                    />
                  );
                })}
                {selTempText && selTempLabelY !== undefined && (
                  <rect
                    x={selX - (estimateTempLabelWidth(selTempText) + 14) / 2}
                    y={selTempLabelY - 13}
                    width={estimateTempLabelWidth(selTempText) + 14}
                    height={17}
                    rx={3}
                    fill="#000"
                  />
                )}
              </mask>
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
            guideBounds && (
              <line
                className="day-chart-sel-guide"
                x1={0}
                y1={guideBounds.guideTop}
                x2={0}
                y2={guideBounds.guideBot}
                opacity={guideBounds.visible ? 0.65 : 0}
                style={{ transform: `translateX(${selX.toFixed(1)}px)` }}
              />
            )
          )}

          {geometry.curveSegments.map(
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
            <>
              <line
                className="day-chart-zero-line"
                x1={xLeft - 6}
                y1={geometry.zeroY}
                x2={xRight + 2}
                y2={geometry.zeroY}
                mask={`url(#${zeroMaskId})`}
              />
              <text
                x={xLeft - 9}
                y={geometry.zeroY + 3.5}
                textAnchor="end"
                className="day-chart-zero-label day-chart-halo"
              >
                {format.degrees(0)}
              </text>
            </>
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

          {geometry.curveSegments.map((seg) =>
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

          {geometry.tickTemps.map((tp) => {
            const faded = !selIsMulti && tp.idx !== sel && Math.abs(tp.cx - selX) < COLUMN_FADE_DISTANCE_PX;
            return (
              <circle
                key={`dot-${tp.idx}`}
                className={faded ? "day-chart-dot is-faded" : "day-chart-dot"}
                cx={tp.cx}
                cy={tp.ty}
                r={2.4}
              />
            );
          })}

          {selDotY !== undefined && (
            <circle
              className="day-chart-sel-dot"
              cx={0}
              cy={0}
              r={4.5}
              style={{ transform: `translate(${selX.toFixed(1)}px, ${selDotY.toFixed(1)}px)` }}
            />
          )}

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

          {geometry.tickTemps.map((tp) => {
            const isFaded = Math.abs(tp.cx - selX) < COLUMN_FADE_DISTANCE_PX;
            return (
              <text
                key={`temp-${tp.idx}`}
                x={tp.cx}
                y={tp.labelY}
                textAnchor="middle"
                className={
                  isFaded ? "day-chart-temp day-chart-halo is-faded" : "day-chart-temp day-chart-halo"
                }
              >
                {tp.text}
              </text>
            );
          })}

          {selTempText && selTempLabelY !== undefined && (
            <g
              className="day-chart-sel-temp-group"
              style={{
                transform: `translate(${selX.toFixed(1)}px, ${selTempLabelY.toFixed(1)}px)`,
              }}
            >
              <text className="day-chart-sel-temp day-chart-halo" x={0} y={0} textAnchor="middle">
                {selTempText}
              </text>
            </g>
          )}

          {geometry.hourLabels.map((label) => {
            const faded =
              !selIsMulti &&
              Math.abs(label.x - selX) <
                (selPillWidth + estimateHourLabelWidth(label.text)) / 2 + PILL_GAP_PX;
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
                x={label.x}
                y={g.hourY}
                textAnchor="middle"
                className={cls}
              >
                {label.text}
              </text>
            );
          })}

          {!selIsMulti && (
            <g
              className="day-chart-sel-hour-group"
              style={{ transform: `translate(${selX.toFixed(1)}px, ${g.hourY}px)` }}
            >
              <rect
                className="day-chart-sel-hour-bg"
                x={-selPillWidth / 2}
                y={-11.5}
                width={selPillWidth}
                height={15}
                rx={5}
              />
              <text className="day-chart-sel-hour-txt" x={0} y={0} textAnchor="middle">
                {selPillText}
              </text>
            </g>
          )}

          {shownColumns.map((item) => {
            const isSel = item.idx === sel;
            const active = item.isMulti && isSel;
            const faded =
              !selIsMulti && !isSel && Math.abs(item.cx - selX) < COLUMN_FADE_DISTANCE_PX;
            const cls = `${active ? " selected" : ""}${faded ? " is-faded" : ""}`;
            return (
              <g key={`wind-${item.interval.time}`}>
                {item.interval.windDirection !== undefined && (
                  <g
                    className={`day-chart-wind-arrow${cls}`}
                    transform={`translate(${(item.cx - 6).toFixed(1)} ${g.windArrowY}) rotate(${item.interval.windDirection} 6 6)`}
                  >
                    <path d="M6 1v10M6 11 3 8M6 11l3-3" />
                  </g>
                )}
                {item.interval.windSpeed !== undefined && (
                  <text
                    x={item.cx}
                    y={g.windTextY}
                    textAnchor="middle"
                    className={`day-chart-wind${cls}`}
                  >
                    {format.windSpeedValue(item.interval.windSpeed)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        <div className="day-chart-icons-layer" aria-hidden="true">
          {shownColumns.map((item) => {
            const isSel = item.idx === sel;
            const faded =
              !selIsMulti && !isSel && Math.abs(item.cx - selX) < COLUMN_FADE_DISTANCE_PX;
            return (
              <div
                key={`ico-${item.interval.time}`}
                className={faded ? "day-chart-ico is-faded" : "day-chart-ico"}
                style={{
                  left: `${((item.cx / g.w) * 100).toFixed(3)}%`,
                  top: `${g.iconTop}px`,
                }}
              >
                <ConditionIcon
                  condition={item.interval.condition}
                  isDaylight={item.interval.isDaylight}
                  size={g.iconSize}
                  decorative
                />
              </div>
            );
          })}
        </div>
      </div>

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
    </div>
  );
}
