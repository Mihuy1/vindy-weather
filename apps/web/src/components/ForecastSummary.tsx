import { describeDayForecast, describeForecast, type ForecastInterval, type HourlyPoint } from "@vindy/core";
import { useCallback, useRef, type KeyboardEvent } from "react";
import { useFormatter, useUiLanguage } from "../AppContext.tsx";
import { localDateKey } from "../format.ts";
import { SUMMARY_RENDERERS, SUMMARY_WINDOW_LABELS } from "../summary/renderer.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NEXT_HOURS = 24;

export type ForecastWindow = "next-24-hours" | "tomorrow";

export function nextDateKey(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

export function next24Hours(hourly: readonly HourlyPoint[], now: Date): HourlyPoint[] {
  const nowMs = now.getTime();
  return hourly.filter((point) => Date.parse(point.time) + HOUR_MS > nowMs).slice(0, NEXT_HOURS);
}

export function tomorrowIntervals(
  intervals: readonly ForecastInterval[] | undefined,
  now: Date,
  timeZone: string,
): { date: string; intervals: ForecastInterval[] } {
  const date = nextDateKey(localDateKey(now.toISOString(), timeZone));
  const hours = (intervals ?? []).filter(
    (interval) => interval.durationHours === 1 && localDateKey(interval.time, timeZone) === date,
  );
  return { date, intervals: hours };
}

export interface ForecastSummaryProps {
  hourly: readonly HourlyPoint[];
  tomorrowDate: string;
  tomorrowHours: readonly ForecastInterval[];
  timeZone: string;
  now: Date;
  activeWindow: ForecastWindow;
  onWindowChange: (window: ForecastWindow) => void;
  isActive?: boolean | undefined;
}

export function ForecastSummary({
  hourly,
  tomorrowDate,
  tomorrowHours,
  timeZone,
  now,
  activeWindow,
  onWindowChange,
  isActive = true,
}: ForecastSummaryProps) {
  const format = useFormatter();
  const lang = useUiLanguage();
  const render = SUMMARY_RENDERERS[lang];
  const labels = SUMMARY_WINDOW_LABELS[lang];
  const trackRefEl = useRef<HTMLDivElement | null>(null);
  const programmaticTargetRef = useRef<ForecastWindow | null>(null);
  const onWindowChangeRef = useRef(onWindowChange);
  onWindowChangeRef.current = onWindowChange;
  const activeWindowRef = useRef(activeWindow);
  activeWindowRef.current = activeWindow;
  const toTomorrowRef = useRef<HTMLButtonElement | null>(null);
  const toNext24Ref = useRef<HTMLButtonElement | null>(null);
  const dotNext24Ref = useRef<HTMLButtonElement | null>(null);
  const dotTomorrowRef = useRef<HTMLButtonElement | null>(null);

  const hasTomorrow = tomorrowHours.length > 0;
  const renderContext = {
    clockHour: (isoTime: string) => format.clockHour(isoTime, timeZone),
    degrees: format.degrees,
    windSpeed: format.windSpeed,
  };

  const next24Description = render && describeForecast(hourly, now, timeZone);
  const tomorrowDescription = render && hasTomorrow ? describeDayForecast(tomorrowHours, tomorrowDate, timeZone) : undefined;
  const next24Text = render && next24Description ? render(next24Description, renderContext) : undefined;
  const tomorrowText = render && tomorrowDescription ? render(tomorrowDescription, renderContext) : undefined;

  const trackRef = useCallback(
    (container: HTMLDivElement | null) => {
      trackRefEl.current = container;
      if (!container) return;
      programmaticTargetRef.current = null;
      if (container.clientWidth > 0) {
        container.scrollLeft = activeWindowRef.current === "tomorrow" ? container.clientWidth : 0;
      }

      if (typeof IntersectionObserver === "undefined") {
        return () => {
          trackRefEl.current = null;
        };
      }

      const observer = new IntersectionObserver(
        (entries) => {
          let best: IntersectionObserverEntry | undefined;
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
              if (!best || entry.intersectionRatio > best.intersectionRatio) best = entry;
            }
          }
          const windowId = (best?.target as HTMLElement | undefined)?.dataset.summaryWindow;
          if (windowId !== "next-24-hours" && windowId !== "tomorrow") return;
          if (programmaticTargetRef.current !== null) {
            if (windowId === programmaticTargetRef.current) programmaticTargetRef.current = null;
            return;
          }
          onWindowChangeRef.current(windowId);
        },
        { root: container, threshold: 0.5 },
      );

      for (const slide of container.querySelectorAll<HTMLElement>("[data-summary-window]")) {
        observer.observe(slide);
      }

      return () => {
        observer.disconnect();
        trackRefEl.current = null;
      };
    },
    [],
  );

  if (!render || !labels) return null;
  if (!next24Text && !hasTomorrow) return null;

  if (!hasTomorrow) {
    return (
      <section className="summary-section" aria-label={labels.switcherLabel}>
        <div className="card summary-card">
          <div className="summary-slide" data-summary-window="next-24-hours">
            <div className="card-heading summary-head">
              <h2>{labels.next24Hours}</h2>
            </div>
            {next24Text && <p className="summary">{next24Text}</p>}
          </div>
        </div>
      </section>
    );
  }

  const tomorrowWeekday = format.weekday(`${tomorrowDate}T12:00:00Z`, "UTC");

  function switchWindow(target: ForecastWindow, focusKind?: "button" | "dot") {
    const container = trackRefEl.current;
    if (container && container.clientWidth > 0) {
      const left = target === "tomorrow" ? container.clientWidth : 0;
      if (typeof container.scrollTo === "function") {
        programmaticTargetRef.current = target;
        container.scrollTo({ left, behavior: "smooth" });
      } else {
        container.scrollLeft = left;
      }
    }
    onWindowChange(target);
    if (focusKind) {
      queueMicrotask(() => {
        const ref =
          focusKind === "dot"
            ? target === "tomorrow"
              ? dotTomorrowRef
              : dotNext24Ref
            : target === "tomorrow"
              ? toNext24Ref
              : toTomorrowRef;
        ref.current?.focus();
      });
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const target: ForecastWindow = event.key === "ArrowRight" ? "tomorrow" : "next-24-hours";
    if (target === activeWindow) return;
    const fromDot = event.target instanceof HTMLElement && event.target.classList.contains("summary-dot-btn");
    switchWindow(target, fromDot ? "dot" : "button");
  }

  const onNext24 = activeWindow === "next-24-hours";
  const onTomorrow = activeWindow === "tomorrow";

  return (
    <section className="summary-section" aria-label={labels.switcherLabel} onKeyDown={onKeyDown}>
      <div className="card summary-card">
        <div className="summary-track" ref={trackRef} key={isActive ? "active" : "inactive"}>
          <div
            className="summary-slide"
            data-summary-window="next-24-hours"
            aria-hidden={!onNext24}
            inert={!onNext24}
          >
            <div className="card-heading summary-head">
              <h2>{labels.next24Hours}</h2>
              <button
                ref={toTomorrowRef}
                type="button"
                className="summary-switch"
                onClick={() => switchWindow("tomorrow", "button")}
              >
                {labels.toTomorrow}
              </button>
            </div>
            {next24Text && <p className="summary">{next24Text}</p>}
          </div>
          <div
            className="summary-slide"
            data-summary-window="tomorrow"
            aria-hidden={!onTomorrow}
            inert={!onTomorrow}
          >
            <div className="card-heading summary-head">
              <h2>{labels.tomorrow(tomorrowWeekday)}</h2>
              <button
                ref={toNext24Ref}
                type="button"
                className="summary-switch"
                onClick={() => switchWindow("next-24-hours", "button")}
              >
                {labels.toNext24Hours}
              </button>
            </div>
            {tomorrowText && <p className="summary">{tomorrowText}</p>}
          </div>
        </div>
      </div>
      <div className="summary-dots" role="group" aria-label={labels.switcherLabel}>
        <button
          ref={dotNext24Ref}
          type="button"
          className={onNext24 ? "summary-dot-btn on" : "summary-dot-btn"}
          aria-label={labels.next24HoursPage}
          aria-current={onNext24 ? "true" : undefined}
          onClick={() => switchWindow("next-24-hours", "dot")}
        >
          <span className="summary-dot" aria-hidden="true" />
        </button>
        <button
          ref={dotTomorrowRef}
          type="button"
          className={onTomorrow ? "summary-dot-btn on" : "summary-dot-btn"}
          aria-label={labels.tomorrowPage}
          aria-current={onTomorrow ? "true" : undefined}
          onClick={() => switchWindow("tomorrow", "dot")}
        >
          <span className="summary-dot" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
