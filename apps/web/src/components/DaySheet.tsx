import { describeDayForecast, type DailyPoint, type ForecastInterval, type IntervalDurationHours } from "@vindy/core";
import {
  useCallback,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type SyntheticEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, useUiLanguage } from "../AppContext.tsx";
import { SUMMARY_RENDERERS } from "../summary/renderer.ts";
import { useLargerScreen } from "../viewport.ts";
import { ConditionIcon } from "./ConditionIcon.tsx";
import { DayHighlights } from "./DayHighlights.tsx";
import { DayIntervalsChart } from "./DayIntervalsChart.tsx";
import { WindArrow } from "./WindArrow.tsx";

export interface DaySheetProps {
  days: readonly DailyPoint[];
  intervalsByDate: ReadonlyMap<string, ForecastInterval[]>;
  selectedDate: string;
  todayDate: string;
  onSelectDate: (date: string) => void;
  timeZone: string;
  opener: HTMLElement | null;
  onClose: () => void;
}

const MIN_INTERVAL_COLUMNS = 8;
const MIN_CHART_INTERVALS = 3;
const ENTER_FALLBACK_MS = 300;
const EXIT_FALLBACK_MS = 220;
const DRAG_DISMISS_DISTANCE_PX = 55;
const DRAG_FLICK_DISTANCE_PX = 24;
const DRAG_FLICK_VELOCITY = 0.4;
const FOCUSABLE_SELECTOR =
  'button:not([disabled]):not([tabindex="-1"]), [href]:not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

interface IntervalRun {
  durationHours: IntervalDurationHours;
  intervals: ForecastInterval[];
}

function groupIntervalRuns(intervals: readonly ForecastInterval[]): IntervalRun[] {
  const runs: IntervalRun[] = [];
  for (const interval of intervals) {
    const last = runs.at(-1);
    if (last && last.durationHours === interval.durationHours) {
      last.intervals.push(interval);
    } else {
      runs.push({ durationHours: interval.durationHours, intervals: [interval] });
    }
  }
  return runs;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function DayIntervals({ intervals, timeZone }: { intervals: readonly ForecastInterval[]; timeZone: string }) {
  const { t } = useTranslation();
  const format = useFormatter();

  if (intervals.length === 0) return null;

  const precipitations = intervals.map((interval) =>
    format.precipitation({
      amount: interval.precipitation,
      min: interval.precipitationMin,
      max: interval.precipitationMax,
      chance: interval.precipitationChance,
      condition: interval.condition,
    }),
  );
  const hasChanceLine = precipitations.some((item) => item?.chance !== undefined);
  const hasAmountLine = precipitations.some((item) => item?.amountCompact !== undefined);
  const precipitationHeading = hasAmountLine
    ? t("precipitation.headingWithUnit", { unit: format.precipitationUnit() })
    : hasChanceLine
      ? t("precipitation.heading")
      : undefined;

  const runs = groupIntervalRuns(intervals);
  let offset = 0;

  return (
    <>
      {runs.map((run, runIndex) => {
        const startOffset = offset;
        offset += run.intervals.length;
        const lengthLabel =
          run.durationHours === 1
            ? t("daily.intervalHourly")
            : t("daily.intervalEveryHours", { hours: run.durationHours });
        const cols = String(Math.max(run.intervals.length, MIN_INTERVAL_COLUMNS));

        return (
          <div key={`${run.durationHours}-${run.intervals[0]!.time}`} className="daily-expand-group">
            <div className="daily-expand-head">
              <span className="daily-expand-length">{lengthLabel}</span>
              {runIndex === 0 && precipitationHeading && (
                <span className="card-heading-aside">{precipitationHeading}</span>
              )}
            </div>
            <ol className="daily-intervals" style={{ "--interval-cols": cols } as CSSProperties}>
              {run.intervals.map((interval, index) => {
                const precip = precipitations[startOffset + index];
                const precipLabel = precip
                  ? [precip.chance && t("precipitation.chance", { chance: precip.chance }), precip.amountSpoken]
                      .filter(Boolean)
                      .join(", ")
                  : undefined;
                const hasWind = interval.windSpeed !== undefined || interval.windDirection !== undefined;

                return (
                  <li key={interval.time} className="daily-interval">
                    <time className="daily-interval-time" dateTime={interval.time}>
                      {format.hour(interval.time, timeZone)}
                    </time>
                    <ConditionIcon condition={interval.condition} isDaylight={interval.isDaylight} size={36} />
                    {interval.temperature !== undefined && (
                      <span className="daily-interval-temp">{format.degrees(interval.temperature)}</span>
                    )}
                    {hasChanceLine && (
                      <span
                        className={precip?.chanceIsHigh ? "daily-interval-chance high" : "daily-interval-chance"}
                        aria-hidden="true"
                      >
                        {precip?.chance}
                      </span>
                    )}
                    {hasAmountLine && (
                      <span className="daily-interval-precip" aria-hidden="true">
                        {precip?.amountCompact}
                      </span>
                    )}
                    {precipLabel && <span className="daily-interval-precip-label visually-hidden">{precipLabel}</span>}
                    {hasWind && (
                      <span className="daily-interval-wind">
                        {interval.windDirection !== undefined && <WindArrow degrees={interval.windDirection} size={10} />}
                        {interval.windSpeed !== undefined && (
                          <>
                            <span aria-hidden="true">{format.windSpeedValue(interval.windSpeed)}</span>
                            <span className="visually-hidden">{format.windSpeed(interval.windSpeed)}</span>
                          </>
                        )}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
    </>
  );
}

export function DaySheet({
  days,
  intervalsByDate,
  selectedDate,
  todayDate,
  onSelectDate,
  timeZone,
  opener,
  onClose,
}: DaySheetProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const lang = useUiLanguage();
  const largerScreen = useLargerScreen();
  const id = useId();
  const closingRef = useRef(false);
  const closeCleanupRef = useRef<(() => void) | null>(null);
  const openerRef = useRef(opener);
  const dialogElRef = useRef<HTMLDialogElement | null>(null);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const [hasMoreRight, setHasMoreRight] = useState(false);

  const selectedIndex = Math.max(
    0,
    days.findIndex((day) => day.date === selectedDate),
  );
  const selectedDay = days[selectedIndex];

  const close = useCallback(
    (dismissStartPx?: number) => {
      if (closingRef.current) return;
      closingRef.current = true;
      const dialog = dialogElRef.current;
      if (!dialog || prefersReducedMotion()) {
        onClose();
        return;
      }
      if (dismissStartPx && dismissStartPx > 0) {
        dialog.style.setProperty("--dismiss-start", `${dismissStartPx}px`);
      }
      dialog.classList.remove("is-entering");
      dialog.classList.add("is-closing");
      const animName =
        typeof window.getComputedStyle === "function" ? window.getComputedStyle(dialog).animationName : "none";
      if (!animName || animName === "none") {
        onClose();
        return;
      }
      let exitTimer: number | null = null;
      const cleanup = () => {
        dialog.removeEventListener("animationend", onAnimationEnd);
        if (exitTimer !== null) {
          window.clearTimeout(exitTimer);
          exitTimer = null;
        }
        closeCleanupRef.current = null;
      };
      const finish = () => {
        cleanup();
        onClose();
      };
      const onAnimationEnd = (event: AnimationEvent) => {
        if (event.target === dialog) finish();
      };
      closeCleanupRef.current = cleanup;
      dialog.addEventListener("animationend", onAnimationEnd);
      exitTimer = window.setTimeout(finish, EXIT_FALLBACK_MS);
    },
    [onClose],
  );

  const dialogRef = useCallback((dialog: HTMLDialogElement | null) => {
    if (!dialog) return;
    dialogElRef.current = dialog;
    const returnTarget =
      openerRef.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);

    if (!dialog.open) dialog.showModal();

    let enterTimer: number | null = null;
    const clearEntering = () => {
      dialog.removeEventListener("animationend", onAnimationEnd);
      if (enterTimer !== null) {
        window.clearTimeout(enterTimer);
        enterTimer = null;
      }
      dialog.classList.remove("is-entering");
    };
    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target === dialog) clearEntering();
    };

    if (!prefersReducedMotion()) {
      dialog.classList.add("is-entering");
      dialog.addEventListener("animationend", onAnimationEnd);
      enterTimer = window.setTimeout(clearEntering, ENTER_FALLBACK_MS);
    }

    const activePill = dialog.querySelector<HTMLElement>('.day-pill[aria-selected="true"]');
    activePill?.scrollIntoView({ inline: "nearest", block: "nearest" });
    (activePill ?? dialog.querySelector<HTMLElement>(".day-sheet-close"))?.focus({ preventScroll: true });

    return () => {
      clearEntering();
      closeCleanupRef.current?.();
      closeCleanupRef.current = null;
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
      if (dialog.open) dialog.close();
      if (returnTarget?.isConnected) returnTarget.focus();
      dialogElRef.current = null;
    };
  }, []);

  const watchSwitcher = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    switcherRef.current = node;
    const updateFade = () => {
      const more = node.scrollWidth - node.clientWidth - node.scrollLeft > 4;
      setHasMoreRight((previous) => (previous === more ? previous : more));
    };
    updateFade();
    node.addEventListener("scroll", updateFade, { passive: true });
    window.addEventListener("resize", updateFade);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(updateFade) : undefined;
    observer?.observe(node);
    return () => {
      node.removeEventListener("scroll", updateFade);
      window.removeEventListener("resize", updateFade);
      observer?.disconnect();
      switcherRef.current = null;
    };
  }, []);

  if (!selectedDay) return null;

  function dayTitle(day: DailyPoint): string {
    const heading = format.dayHeading(day.date);
    return day.date === todayDate ? t("daySheet.todayTitle", { date: heading }) : heading;
  }

  function selectDay(date: string, focusPill: boolean) {
    if (date !== selectedDay!.date) onSelectDate(date);
    const pill = switcherRef.current?.querySelector<HTMLElement>(`[data-date="${CSS.escape(date)}"]`);
    pill?.scrollIntoView({ inline: "nearest", block: "nearest" });
    if (focusPill) pill?.focus({ preventScroll: true });
  }

  function onSwitcherKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let next: number | undefined;
    if (event.key === "ArrowRight") next = Math.min(days.length - 1, selectedIndex + 1);
    else if (event.key === "ArrowLeft") next = Math.max(0, selectedIndex - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = days.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    const target = days[next];
    if (target) selectDay(target.date, true);
  }

  function onDialogKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
    if (focusables.length === 0) return;
    const first = focusables[0]!;
    const last = focusables[focusables.length - 1]!;
    if (event.shiftKey) {
      if (document.activeElement === first || !event.currentTarget.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function onCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    close();
  }

  function onBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) close();
  }

  function onGrabPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (largerScreen) return;
    if (event.button !== 0 && event.pointerType === "mouse") return;
    const dialog = dialogElRef.current;
    if (!dialog) return;

    event.preventDefault();
    dragCleanupRef.current?.();
    const pointerId = event.pointerId;
    const startY = event.clientY;
    const startTime = performance.now();
    let dy = 0;

    dialog.classList.remove("is-entering");
    dialog.style.transition = "none";

    const onPointerMove = (moveEvent: globalThis.PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      dy = Math.max(0, moveEvent.clientY - startY);
      dialog.style.transform = `translateY(${dy}px)`;
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      dragCleanupRef.current = null;
      dialog.style.transition = "";
      dialog.style.transform = "";
    };

    const onPointerEnd = (endEvent: globalThis.PointerEvent) => {
      if (endEvent.pointerId !== pointerId) return;
      const elapsed = Math.max(1, performance.now() - startTime);
      const velocity = dy / elapsed;
      const shouldDismiss =
        endEvent.type === "pointerup" &&
        (dy > DRAG_DISMISS_DISTANCE_PX || (dy > DRAG_FLICK_DISTANCE_PX && velocity > DRAG_FLICK_VELOCITY));
      cleanup();
      if (shouldDismiss) close(dy);
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
  }

  const headingId = `${id}-title`;
  const panelId = `${id}-panel`;
  const selectedTabId = `${id}-tab-${selectedDay.date}`;
  const selectedIsToday = selectedDay.date === todayDate;
  const selectedHeading = format.dayHeading(selectedDay.date);
  const selectedTitle = dayTitle(selectedDay);
  const chartDayLabel = selectedIsToday ? `${t("daily.todayInLabel")} · ${selectedHeading}` : selectedHeading;
  const selectedIntervals = intervalsByDate.get(selectedDay.date) ?? [];
  const nextDay = days[selectedIndex + 1];
  const nextFirstInterval = nextDay ? intervalsByDate.get(nextDay.date)?.[0] : undefined;
  const nextDayFirst =
    nextFirstInterval && Number.isFinite(nextFirstInterval.temperature)
      ? { time: nextFirstInterval.time, temperature: nextFirstInterval.temperature! }
      : undefined;
  const renderSummary = SUMMARY_RENDERERS[lang];
  const summaryDescription = renderSummary
    ? describeDayForecast(selectedIntervals, selectedDay.date, timeZone)
    : undefined;
  const summaryText =
    renderSummary && summaryDescription
      ? renderSummary(
          summaryDescription,
          {
            clockHour: (isoTime) => format.clockHour(isoTime, timeZone),
            degrees: format.degrees,
            windSpeed: format.windSpeed,
          },
          { omitTemperature: true },
        )
      : undefined;

  return (
    <dialog
      ref={dialogRef}
      className="day-sheet"
      data-layout={largerScreen ? "modal" : "sheet"}
      aria-labelledby={headingId}
      onKeyDown={onDialogKeyDown}
      onCancel={onCancel}
      onClick={onBackdropClick}
    >
      <div className="day-sheet-surface">
        {!largerScreen && (
          <div className="day-sheet-grab-zone" aria-hidden="true" onPointerDown={onGrabPointerDown}>
            <div className="day-sheet-grab" />
          </div>
        )}
        <div className="day-switcher-wrap">
          <div
            ref={watchSwitcher}
            className="day-switcher"
            role="tablist"
            aria-label={t("daySheet.chooseDay")}
            onKeyDown={onSwitcherKeyDown}
          >
            {days.map((day) => {
              const isSelected = day.date === selectedDay.date;
              const isToday = day.date === todayDate;
              return (
                <button
                  key={day.date}
                  id={`${id}-tab-${day.date}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={panelId}
                  tabIndex={isSelected ? 0 : -1}
                  data-date={day.date}
                  data-today={isToday ? "true" : undefined}
                  aria-label={dayTitle(day)}
                  className={`day-pill${isSelected ? " active" : ""}${isToday ? " is-today" : ""}`}
                  onClick={() => selectDay(day.date, true)}
                >
                  <span className="day-pill-dow" aria-hidden="true">
                    {format.dayWeekday(day.date)}
                  </span>
                  <span className="day-pill-dom" aria-hidden="true">
                    {format.dayNumber(day.date)}
                  </span>
                  <span className="day-pill-ico" aria-hidden="true">
                    <ConditionIcon condition={day.condition} isDaylight={true} size={largerScreen ? 24 : 22} />
                  </span>
                  <span className="day-pill-today-dot" aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <div className={hasMoreRight ? "day-switcher-fade visible" : "day-switcher-fade"} aria-hidden="true" />
        </div>
        <div className="day-sheet-body">
          <div className="day-sheet-head">
            <h2 id={headingId} className="day-sheet-title">
              {selectedTitle}
            </h2>
            <div className="day-sheet-head-right">
              <div className="day-sheet-hero">
                <ConditionIcon condition={selectedDay.condition} isDaylight={true} size={28} />
                {selectedDay.temperatureMax !== undefined && (
                  <span
                    className="day-sheet-high"
                    aria-label={t("daily.high", { value: format.degrees(selectedDay.temperatureMax) })}
                  >
                    {format.degrees(selectedDay.temperatureMax)}
                  </span>
                )}
                {selectedDay.temperatureMin !== undefined && (
                  <span
                    className="day-sheet-low"
                    aria-label={t("daily.low", { value: format.degrees(selectedDay.temperatureMin) })}
                  >
                    {format.degrees(selectedDay.temperatureMin)}
                  </span>
                )}
              </div>
              <button type="button" className="day-sheet-close" onClick={() => close()} aria-label={t("daySheet.close")}>
                <span className="day-sheet-close-circle" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                    <path
                      d="M3 3l8 8M11 3l-8 8"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </button>
            </div>
          </div>
          {renderSummary && (
            <p className="day-sheet-summary" aria-hidden={!summaryText || undefined}>
              {summaryText ?? ""}
            </p>
          )}
          <div id={panelId} role="tabpanel" aria-labelledby={selectedTabId} className="day-sheet-intervals">
            {selectedIntervals.length >= MIN_CHART_INTERVALS ? (
              <DayIntervalsChart
                key={selectedDay.date}
                intervals={selectedIntervals}
                nextDayFirst={nextDayFirst}
                date={selectedDay.date}
                isToday={selectedIsToday}
                chartDayLabel={chartDayLabel}
                timeZone={timeZone}
                largerScreen={largerScreen}
              />
            ) : (
              <DayIntervals intervals={selectedIntervals} timeZone={timeZone} />
            )}
          </div>
          <DayHighlights intervals={selectedIntervals} />
        </div>
      </div>
    </dialog>
  );
}
