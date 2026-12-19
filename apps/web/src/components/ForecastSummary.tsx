import { describeDayForecast, type ForecastInterval, type SummaryDescription } from "@vindy/core";
import { useCallback, useRef, type KeyboardEvent } from "react";
import { useFormatter, useUiLanguage } from "../AppContext.tsx";
import { localDateKey } from "../format.ts";
import { SUMMARY_RENDERERS, SUMMARY_WINDOW_LABELS } from "../summary/renderer.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
const SLIDE_DURATION_MS = 200;

export type ForecastWindow = "next-24-hours" | "tomorrow";

export function nextDateKey(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
}

export function tomorrowIntervals(
  intervals: readonly ForecastInterval[] | undefined,
  todayDate: string,
  timeZone: string,
): { date: string; intervals: ForecastInterval[] } {
  const date = nextDateKey(todayDate);
  if (!intervals || intervals.length === 0) return { date, intervals: [] };
  const hours = intervals.filter(
    (interval) => interval.durationHours === 1 && localDateKey(interval.time, timeZone) === date,
  );
  return { date, intervals: hours };
}

export interface ForecastSummaryProps {
  next24Description?: SummaryDescription | undefined;
  tomorrowDate: string;
  tomorrowHours: readonly ForecastInterval[];
  timeZone: string;
  activeWindow: ForecastWindow;
  onWindowChange: (window: ForecastWindow) => void;
  isActive?: boolean | undefined;
}

export function ForecastSummary({
  next24Description,
  tomorrowDate,
  tomorrowHours,
  timeZone,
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
  const scrollAnimFrameRef = useRef<number | null>(null);
  const pendingFocusRef = useRef<{ window: ForecastWindow; kind: "button" | "dot" } | null>(null);
  const onWindowChangeRef = useRef(onWindowChange);
  onWindowChangeRef.current = onWindowChange;
  const activeWindowRef = useRef(activeWindow);
  activeWindowRef.current = activeWindow;

  const hasTomorrow = tomorrowHours.length > 0;
  const onNext24 = activeWindow === "next-24-hours";
  const onTomorrow = activeWindow === "tomorrow";

  const toTomorrowCallbackRef = useCallback(
    (node: HTMLButtonElement | null) => {
      if (node && onNext24 && pendingFocusRef.current?.window === "next-24-hours" && pendingFocusRef.current.kind === "button") {
        pendingFocusRef.current = null;
        node.focus({ preventScroll: true });
      }
    },
    [onNext24],
  );
  const toNext24CallbackRef = useCallback(
    (node: HTMLButtonElement | null) => {
      if (node && onTomorrow && pendingFocusRef.current?.window === "tomorrow" && pendingFocusRef.current.kind === "button") {
        pendingFocusRef.current = null;
        node.focus({ preventScroll: true });
      }
    },
    [onTomorrow],
  );
  const dotNext24CallbackRef = useCallback(
    (node: HTMLButtonElement | null) => {
      if (node && onNext24 && pendingFocusRef.current?.window === "next-24-hours" && pendingFocusRef.current.kind === "dot") {
        pendingFocusRef.current = null;
        node.focus({ preventScroll: true });
      }
    },
    [onNext24],
  );
  const dotTomorrowCallbackRef = useCallback(
    (node: HTMLButtonElement | null) => {
      if (node && onTomorrow && pendingFocusRef.current?.window === "tomorrow" && pendingFocusRef.current.kind === "dot") {
        pendingFocusRef.current = null;
        node.focus({ preventScroll: true });
      }
    },
    [onTomorrow],
  );

  const renderContext = {
    clockHour: (isoTime: string) => format.clockHour(isoTime, timeZone),
    degrees: format.degrees,
    windSpeed: format.windSpeed,
  };

  const tomorrowDescription = render && hasTomorrow ? describeDayForecast(tomorrowHours, tomorrowDate, timeZone) : undefined;
  const next24Text = render && next24Description ? render(next24Description, renderContext) : undefined;
  const tomorrowText = render && tomorrowDescription ? render(tomorrowDescription, renderContext) : undefined;

  const trackRef = useCallback((container: HTMLDivElement | null) => {
    trackRefEl.current = container;
    if (!container) return;
    let disconnected = false;
    let reconcileFrame: number | null = null;
    let sawScrollSinceInterrupt = false;
    programmaticTargetRef.current = null;
    if (container.clientWidth > 0) {
      container.scrollLeft = activeWindowRef.current === "tomorrow" ? container.clientWidth : 0;
    }

    function snappedWindow(): ForecastWindow {
      return container!.scrollLeft >= container!.clientWidth / 2 ? "tomorrow" : "next-24-hours";
    }

    function cancelReconcile() {
      if (reconcileFrame !== null) {
        cancelAnimationFrame(reconcileFrame);
        reconcileFrame = null;
      }
    }

    function commitWindowChange(next: ForecastWindow) {
      if (next === activeWindowRef.current) return;
      const outgoing = activeWindowRef.current;
      const outgoingSlide = container!.querySelector<HTMLElement>(`[data-summary-window="${outgoing}"]`);
      if (outgoingSlide?.contains(document.activeElement)) {
        pendingFocusRef.current = { window: next, kind: "button" };
      }
      onWindowChangeRef.current(next);
    }

    function reconcilePosition() {
      if (disconnected || container!.clientWidth <= 0) return;
      commitWindowChange(snappedWindow());
    }

    function onScroll() {
      sawScrollSinceInterrupt = true;
      cancelReconcile();
    }

    function cancelScrollAnim() {
      if (scrollAnimFrameRef.current !== null) {
        cancelAnimationFrame(scrollAnimFrameRef.current);
        scrollAnimFrameRef.current = null;
      }
      container!.style.scrollSnapType = "";
    }

    function clearProgrammatic() {
      if (disconnected) return;
      const hadPending = programmaticTargetRef.current !== null;
      cancelScrollAnim();
      programmaticTargetRef.current = null;
      if (!hadPending) return;
      sawScrollSinceInterrupt = false;
      cancelReconcile();
      reconcileFrame = requestAnimationFrame(() => {
        reconcileFrame = null;
        if (!sawScrollSinceInterrupt) reconcilePosition();
      });
    }

    function onScrollEnd() {
      if (disconnected || scrollAnimFrameRef.current !== null) return;
      cancelReconcile();
      programmaticTargetRef.current = null;
      reconcilePosition();
    }

    container.addEventListener("scroll", onScroll, { passive: true });
    container.addEventListener("pointerdown", clearProgrammatic, { passive: true });
    container.addEventListener("touchstart", clearProgrammatic, { passive: true });
    container.addEventListener("wheel", clearProgrammatic, { passive: true });
    container.addEventListener("scrollend", onScrollEnd);

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          if (disconnected) return;
          let best: IntersectionObserverEntry | undefined;
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
              if (!best || entry.intersectionRatio > best.intersectionRatio) best = entry;
            }
          }
          const windowId = (best?.target as HTMLElement | undefined)?.dataset.summaryWindow;
          if (windowId !== "next-24-hours" && windowId !== "tomorrow") return;
          if (programmaticTargetRef.current !== null) {
            if (windowId === programmaticTargetRef.current && scrollAnimFrameRef.current === null) {
              programmaticTargetRef.current = null;
            }
            return;
          }
          commitWindowChange(windowId);
        },
        { root: container, threshold: 0.5 },
      );

      for (const slide of container.querySelectorAll<HTMLElement>("[data-summary-window]")) {
        observer.observe(slide);
      }
    }

    return () => {
      disconnected = true;
      cancelScrollAnim();
      cancelReconcile();
      observer?.disconnect();
      container.removeEventListener("scroll", onScroll);
      container.removeEventListener("pointerdown", clearProgrammatic);
      container.removeEventListener("touchstart", clearProgrammatic);
      container.removeEventListener("wheel", clearProgrammatic);
      container.removeEventListener("scrollend", onScrollEnd);
      programmaticTargetRef.current = null;
      trackRefEl.current = null;
    };
  }, []);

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

  function slideTrackTo(container: HTMLDivElement, target: ForecastWindow) {
    const targetLeft = target === "tomorrow" ? container.clientWidth : 0;
    if (scrollAnimFrameRef.current !== null) {
      cancelAnimationFrame(scrollAnimFrameRef.current);
      scrollAnimFrameRef.current = null;
    }
    const reducedMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion || typeof requestAnimationFrame !== "function") {
      container.style.scrollSnapType = "";
      container.scrollLeft = targetLeft;
      programmaticTargetRef.current = null;
      return;
    }
    const startLeft = container.scrollLeft;
    if (startLeft === targetLeft) {
      container.style.scrollSnapType = "";
      programmaticTargetRef.current = null;
      return;
    }
    programmaticTargetRef.current = target;
    container.style.scrollSnapType = "none";
    let startTime: number | null = null;
    function step(now: number) {
      if (trackRefEl.current !== container || programmaticTargetRef.current !== target) {
        scrollAnimFrameRef.current = null;
        container.style.scrollSnapType = "";
        return;
      }
      if (startTime === null) startTime = now;
      const progress = Math.min(1, (now - startTime) / SLIDE_DURATION_MS);
      const eased = 1 - (1 - progress) ** 3;
      container.scrollLeft = startLeft + (targetLeft - startLeft) * eased;
      if (progress < 1) {
        scrollAnimFrameRef.current = requestAnimationFrame(step);
      } else {
        scrollAnimFrameRef.current = null;
        container.scrollLeft = targetLeft;
        container.style.scrollSnapType = "";
        programmaticTargetRef.current = null;
      }
    }
    scrollAnimFrameRef.current = requestAnimationFrame(step);
  }

  function switchWindow(target: ForecastWindow, focusKind?: "button" | "dot") {
    const container = trackRefEl.current;
    if (target === activeWindow) {
      if (!container || container.clientWidth <= 0) return;
      const snapped: ForecastWindow = container.scrollLeft >= container.clientWidth / 2 ? "tomorrow" : "next-24-hours";
      if (snapped === target) return;
      slideTrackTo(container, target);
      return;
    }
    if (container && container.clientWidth > 0) {
      slideTrackTo(container, target);
    }
    if (focusKind) pendingFocusRef.current = { window: target, kind: focusKind };
    onWindowChange(target);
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
                ref={toTomorrowCallbackRef}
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
                ref={toNext24CallbackRef}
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
          ref={dotNext24CallbackRef}
          type="button"
          className={onNext24 ? "summary-dot-btn on" : "summary-dot-btn"}
          aria-label={labels.next24HoursPage}
          aria-current={onNext24 ? "true" : undefined}
          onClick={() => switchWindow("next-24-hours", "dot")}
        >
          <span className="summary-dot" aria-hidden="true" />
        </button>
        <button
          ref={dotTomorrowCallbackRef}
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
