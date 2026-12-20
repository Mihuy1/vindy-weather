export interface Point2D {
  x: number;
  y: number;
}

export interface TemperatureDomain {
  min: number;
  max: number;
  rawMin: number;
  rawMax: number;
}

export interface BarLabelCandidate {
  index: number;
  x: number;
  y: number;
  mm: number;
  label: string;
}

export interface BarRect {
  index: number;
  left: number;
  right: number;
  top: number;
}

export interface PrecipitationFields {
  precipitation?: number;
  precipitationMax?: number;
}

export interface CurveSegment {
  startIndex: number;
  endIndex: number;
  points: Point2D[];
}

export interface BarLabelLayoutOptions {
  bars?: readonly BarRect[];
  padding?: number;
  minDy?: number;
  minX?: number;
  maxX?: number;
}

export interface TempLabelInput {
  key: number;
  x: number;
  y: number;
  tempCelsius: number;
}

export interface TempLabelLayoutOptions {
  minTempLabelY: number;
  baseline: number;
  crossesZero: boolean;
  zeroY: number;
  barTopByKey: ReadonlyMap<number, number>;
  placedBarLabels: readonly BarLabelCandidate[];
}

export interface HourLabel {
  key: string;
  ms: number;
  hour: number;
  x: number;
  text: string;
}

export interface HourTickOptions {
  hours: number;
  pxPerHour: number;
  maxColumns: number;
  minGap: number;
}

export interface GuideBounds {
  guideTop: number;
  guideBot: number;
  visible: boolean;
}

export const COLD_SCALE_C = 0;
export const WARM_SCALE_C = 20;
export const HOURLY_BAR_SCALE = 1.6;

const BAR_LABEL_FROM_MM = 0.5;
const BAR_LABEL_GAP = 1.5;
const BAR_LABEL_DESCENDER = 2;

const HOUR_TICK_STEPS = [1, 2, 3, 4, 6, 12] as const;

const localHourFormatters = new Map<string, Intl.DateTimeFormat>();

function localHourFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = localHourFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    });
    localHourFormatters.set(timeZone, formatter);
  }
  return formatter;
}

const localDateTimeFormatters = new Map<string, Intl.DateTimeFormat>();

function localDateTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = localDateTimeFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    localDateTimeFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function localWallClockAsUtcMs(utcMs: number, timeZone: string): number {
  const parts = localDateTimeFormatter(timeZone).formatToParts(new Date(utcMs));
  let year = 0;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    if (part.type === "year") year = Number(part.value);
    else if (part.type === "month") month = Number(part.value);
    else if (part.type === "day") day = Number(part.value);
    else if (part.type === "hour") hour = Number(part.value);
    else if (part.type === "minute") minute = Number(part.value);
    else if (part.type === "second") second = Number(part.value);
  }
  if (hour === 24) hour = 0;
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

function localMidnightMs(year: number, month: number, day: number, timeZone: string): number {
  const targetUtc = Date.UTC(year, month - 1, day, 0, 0, 0);
  let guess = targetUtc;
  for (let i = 0; i < 2; i += 1) {
    const localAsUtc = localWallClockAsUtcMs(guess, timeZone);
    const diff = localAsUtc - targetUtc;
    if (diff === 0) break;
    guess -= diff;
  }
  return guess;
}

export interface LocalDayBounds {
  startMs: number;
  endMs: number;
}

export function localDayBounds(isoDate: string, timeZone: string): LocalDayBounds {
  const [yStr, mStr, dStr] = isoDate.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const startMs = localMidnightMs(year, month, day, timeZone);
  const nextUtc = new Date(Date.UTC(year, month - 1, day + 1));
  const endMs = localMidnightMs(
    nextUtc.getUTCFullYear(),
    nextUtc.getUTCMonth() + 1,
    nextUtc.getUTCDate(),
    timeZone,
  );
  return { startMs, endMs };
}

export function localHourOfDay(isoTime: string, timeZone: string): number {
  const parts = localHourFormatter(timeZone).formatToParts(new Date(isoTime));
  let hour = 0;
  let minute = 0;
  for (const part of parts) {
    if (part.type === "hour") hour = Number(part.value);
    else if (part.type === "minute") minute = Number(part.value);
  }
  if (hour === 24) hour = 0;
  return hour + minute / 60;
}

export function temperatureDomain(
  temperatures: readonly number[],
  pad = 0.3,
  minSpan = 5,
): TemperatureDomain {
  if (temperatures.length === 0) {
    return { min: COLD_SCALE_C, max: WARM_SCALE_C, rawMin: COLD_SCALE_C, rawMax: WARM_SCALE_C };
  }
  const rawMin = Math.min(...temperatures);
  const rawMax = Math.max(...temperatures);
  let min = rawMin - pad;
  let max = rawMax + pad;
  if (max - min < minSpan) {
    const mid = (rawMin + rawMax) / 2;
    min = mid - minSpan / 2;
    max = mid + minSpan / 2;
  }
  return { min, max, rawMin, rawMax };
}

export function monotoneCubicPath(coords: readonly Point2D[]): string {
  const n = coords.length;
  if (n === 0) return "";
  if (n === 1) return `M${coords[0]!.x.toFixed(1)},${coords[0]!.y.toFixed(1)}`;
  if (n === 2) {
    return `M${coords[0]!.x.toFixed(1)},${coords[0]!.y.toFixed(1)} L${coords[1]!.x.toFixed(1)},${coords[1]!.y.toFixed(1)}`;
  }

  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const d = coords[i + 1]!.x - coords[i]!.x;
    dx.push(d);
    m.push(d === 0 ? 0 : (coords[i + 1]!.y - coords[i]!.y) / d);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = m[0]!;
  tangents[n - 1] = m[n - 2]!;
  for (let i = 1; i < n - 1; i += 1) {
    if (m[i - 1]! * m[i]! <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i]! + dx[i - 1]!;
      const w2 = dx[i]! + 2 * dx[i - 1]!;
      tangents[i] = (w1 + w2) / (w1 / m[i - 1]! + w2 / m[i]!);
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    if (m[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i]! / m[i]!;
      const b = tangents[i + 1]! / m[i]!;
      const h = Math.hypot(a, b);
      if (h > 3) {
        const tau = 3 / h;
        tangents[i] = tau * a * m[i]!;
        tangents[i + 1] = tau * b * m[i]!;
      }
    }
  }

  let d = `M${coords[0]!.x.toFixed(1)},${coords[0]!.y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const segDx = dx[i]!;
    const p0 = coords[i]!;
    const p1 = coords[i + 1]!;
    const c1x = p0.x + segDx / 3;
    const c1y = p0.y + (tangents[i]! * segDx) / 3;
    const c2x = p1.x - segDx / 3;
    const c2y = p1.y - (tangents[i + 1]! * segDx) / 3;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }
  return d;
}

export function curveSegments(points: readonly (Point2D | undefined)[]): CurveSegment[] {
  const segments: CurveSegment[] = [];
  let current: CurveSegment | undefined;
  points.forEach((point, index) => {
    if (!point) {
      current = undefined;
      return;
    }
    if (!current) {
      current = { startIndex: index, endIndex: index, points: [] };
      segments.push(current);
    }
    current.points.push(point);
    current.endIndex = index;
  });
  return segments;
}

export function areaPath(curve: string, points: readonly Point2D[], baseline: number): string {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < 2) return "";
  return `${curve} L${last.x.toFixed(1)},${baseline} L${first.x.toFixed(1)},${baseline} Z`;
}

export function barMillimetres(fields: PrecipitationFields): number | undefined {
  const { precipitation, precipitationMax } = fields;
  if (Number.isFinite(precipitation) && precipitation! > 0) return precipitation;
  if (Number.isFinite(precipitationMax) && precipitationMax! > 0) return precipitationMax;
  if (Number.isFinite(precipitation)) return precipitation;
  return undefined;
}

export function hasBarLabel(mm: number): boolean {
  return Math.round(mm * 10) / 10 >= BAR_LABEL_FROM_MM;
}

export function precipitationBarHeight(
  mm: number | undefined,
  maxBar: number,
  minBar: number,
  scale: number,
): number {
  if (mm === undefined || !Number.isFinite(mm) || mm <= 0) return minBar;
  return Math.max(minBar, maxBar * (1 - Math.exp(-mm / scale)));
}

export function precipitationBarOpacity(chance: number | undefined, maxOpacity = 0.92): number {
  const effectiveChance = chance !== undefined && Number.isFinite(chance) ? chance : 60;
  return Math.min(maxOpacity, 0.36 + effectiveChance / 155);
}

export function estimateTempLabelWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (ch === "°") width += 5.5;
    else if (ch === "\u2212" || ch === "-") width += 8.5;
    else width += 7.6;
  }
  return Math.ceil(width);
}

export function estimateHourLabelWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (ch >= "0" && ch <= "9") width += 7.2;
    else if (/[\s.:]/.test(ch)) width += 3.6;
    else width += 9;
  }
  return Math.ceil(width);
}

export function pickHourTickStep({ hours, pxPerHour, maxColumns, minGap }: HourTickOptions): number {
  const step = HOUR_TICK_STEPS.find(
    (candidate) => Math.ceil(hours / candidate) <= maxColumns && candidate * pxPerHour >= minGap,
  );
  return step ?? HOUR_TICK_STEPS.at(-1)!;
}

export function placeHourLabels(candidates: readonly HourLabel[], minGap: number): HourLabel[] {
  const placed: HourLabel[] = [];
  for (const candidate of candidates) {
    const previous = placed.at(-1);
    const needed = previous
      ? (estimateHourLabelWidth(previous.text) + estimateHourLabelWidth(candidate.text)) / 2 + minGap
      : 0;
    if (!previous || candidate.x - previous.x >= needed) placed.push(candidate);
  }
  return placed;
}

export function estimateBarLabelWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    if (ch >= "0" && ch <= "9") width += 7.8;
    else if (ch === "." || ch === "," || ch === " ") width += 3.8;
    else if (ch === "\u2013" || ch === "-" || ch === "\u2212") width += 7.2;
    else width += 8;
  }
  return Math.ceil(width);
}

function hitsOtherBar(label: BarLabelCandidate, width: number, bars: readonly BarRect[]): boolean {
  const reach = width / 2 + BAR_LABEL_GAP;
  return bars.some(
    (bar) =>
      bar.index !== label.index &&
      label.x - reach < bar.right &&
      bar.left < label.x + reach &&
      bar.top < label.y + BAR_LABEL_DESCENDER,
  );
}

export function placeBarLabels(
  candidates: readonly BarLabelCandidate[],
  options: BarLabelLayoutOptions = {},
): BarLabelCandidate[] {
  const { bars = [], padding = 6, minDy = 14, minX, maxX } = options;
  const ordered = [...candidates]
    .map((candidate) => {
      const width = estimateBarLabelWidth(candidate.label);
      const halfWidth = width / 2;
      let x = candidate.x;
      if (minX !== undefined && maxX !== undefined && maxX - minX < width) {
        x = (minX + maxX) / 2;
      } else {
        if (minX !== undefined) x = Math.max(minX + halfWidth, x);
        if (maxX !== undefined) x = Math.min(maxX - halfWidth, x);
      }
      return { candidate: x === candidate.x ? candidate : { ...candidate, x }, width };
    })
    .sort((a, b) => b.candidate.mm - a.candidate.mm || a.candidate.index - b.candidate.index);

  const placed: { candidate: BarLabelCandidate; width: number }[] = [];
  for (const item of ordered) {
    if (hitsOtherBar(item.candidate, item.width, bars)) continue;
    const collides = placed.some(
      (existing) =>
        Math.abs(item.candidate.x - existing.candidate.x) < (item.width + existing.width) / 2 + padding &&
        Math.abs(item.candidate.y - existing.candidate.y) < minDy,
    );
    if (!collides) placed.push(item);
  }
  return placed.map((item) => item.candidate).sort((a, b) => a.index - b.index);
}

function canPlaceBelow(point: TempLabelInput, options: TempLabelLayoutOptions): boolean {
  const belowY = point.y + 18;
  const barTop = options.barTopByKey.get(point.key);
  const clearsBaseline = belowY <= options.baseline - 5;
  const clearsBar = barTop === undefined || belowY <= barTop - 4;
  const clearsBarLabels = !options.placedBarLabels.some(
    (label) =>
      Math.abs(label.x - point.x) < Math.max(26, estimateBarLabelWidth(label.label) / 2 + 14) &&
      Math.abs(label.y - belowY) < 16,
  );
  return clearsBaseline && clearsBar && clearsBarLabels;
}

function hitsZeroLineAbove(aboveY: number, options: TempLabelLayoutOptions): boolean {
  return options.zeroY >= aboveY - 10 && options.zeroY <= aboveY + 7;
}

export function resolveSingleTempLabelY(point: TempLabelInput, options: TempLabelLayoutOptions): number {
  const aboveY = Math.max(options.minTempLabelY, point.y - 9);
  if (!options.crossesZero || point.tempCelsius >= 0) return aboveY;
  if (!hitsZeroLineAbove(aboveY, options)) return aboveY;
  return canPlaceBelow(point, options) ? point.y + 18 : aboveY;
}

export function resolveTempLabelPositions(
  points: readonly TempLabelInput[],
  options: TempLabelLayoutOptions,
): number[] {
  const below = points.map((point) => {
    const aboveY = Math.max(options.minTempLabelY, point.y - 9);
    if (!options.crossesZero || point.tempCelsius >= 0) return false;
    return hitsZeroLineAbove(aboveY, options) && canPlaceBelow(point, options);
  });

  if (options.crossesZero) {
    for (let i = 1; i < points.length; i += 1) {
      if (!below[i] && below[i - 1] && points[i]!.tempCelsius < 0 && canPlaceBelow(points[i]!, options)) {
        below[i] = true;
      }
    }
    for (let i = points.length - 2; i >= 0; i -= 1) {
      if (!below[i] && below[i + 1] && points[i]!.tempCelsius < 0 && canPlaceBelow(points[i]!, options)) {
        below[i] = true;
      }
    }
  }

  return points.map((point, index) =>
    below[index] ? point.y + 18 : Math.max(options.minTempLabelY, point.y - 9),
  );
}

export function computeGuideBounds(
  selX: number,
  selDotY: number,
  baseline: number,
  placedBarLabels: readonly BarLabelCandidate[],
  selBarTop?: number,
  selLabelY = 0,
): GuideBounds {
  const guideTop = Math.max(selDotY + 6, selLabelY > selDotY ? selLabelY + 5 : 0);
  let guideBot = baseline;

  for (const label of placedBarLabels) {
    if (Math.abs(label.x - selX) < Math.max(18, estimateBarLabelWidth(label.label) / 2 + 4)) {
      guideBot = Math.min(guideBot, label.y - 16);
    }
  }

  if (selBarTop !== undefined) {
    guideBot = Math.min(guideBot, selBarTop - 4);
  }

  return { guideTop, guideBot, visible: guideBot > guideTop + 4 };
}
