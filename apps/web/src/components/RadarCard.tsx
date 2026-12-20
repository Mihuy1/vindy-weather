import type { UseQueryResult } from "@tanstack/react-query";
import type { RadarResponse } from "@vindy/api";
import { RADAR_SOURCE_NAMES, radarSource, type Coordinates, type RadarSourceId } from "@vindy/core";
import type { TFunction } from "i18next";
import { useCallback, useId, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, useServices } from "../AppContext.tsx";
import { OPENSTREETMAP_ATTRIBUTION } from "../attributions.ts";
import { createRadarLoop } from "../radar/loop.ts";

export const COMPACT_RADAR_ZOOM = 6.5;
const NEAR_VIEW_MARGIN = "25% 0px";

export type RadarState =
  | { kind: "loading" }
  | { kind: "unavailable"; source: RadarSourceId }
  | { kind: "shown"; radar: RadarResponse };

export interface RadarCardProps {
  state: RadarState;
  center: Coordinates;
  timeZone: string;
  isActive?: boolean | undefined;
  isCovered?: boolean | undefined;
  onExpand?: (() => void) | undefined;
}

export function radarState(country: string, query: UseQueryResult<RadarResponse>, now: Date): RadarState {
  const data = query.data;
  const fresh = data !== undefined && now.getTime() < Date.parse(data.expiresAt);
  if (fresh) return { kind: "shown", radar: data };
  if (query.fetchStatus === "fetching") return { kind: "loading" };
  if (query.isError || query.fetchStatus === "paused" || data !== undefined) {
    return { kind: "unavailable", source: radarSource(country) };
  }
  return { kind: "loading" };
}

function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

function observeNearView(element: HTMLElement, onChange: (near: boolean) => void): () => void {
  if (typeof IntersectionObserver === "undefined") {
    onChange(true);
    return () => undefined;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      const latest = entries.at(-1);
      if (latest) onChange(latest.isIntersecting);
    },
    { root: scrollParent(element), rootMargin: NEAR_VIEW_MARGIN },
  );
  observer.observe(element);
  return () => observer.disconnect();
}

export function radarSourceName(source: RadarSourceId, t: TFunction): string {
  return source === "fmi" ? t("source.names.fmi") : RADAR_SOURCE_NAMES[source];
}

export function PlayIcon({ playing, size = 14 }: { playing: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {playing ? (
        <path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor" />
      ) : (
        <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="currentColor" />
      )}
    </svg>
  );
}

export function RadarCredit({ radar, className }: { radar: RadarResponse; className: string }) {
  const { t } = useTranslation();
  return (
    <p className={className}>
      <a href={radar.attribution.url} target="_blank" rel="noreferrer">
        {radarSourceName(radar.source, t)}
      </a>
      {" · "}
      <a href={OPENSTREETMAP_ATTRIBUTION.url} target="_blank" rel="noreferrer">
        {OPENSTREETMAP_ATTRIBUTION.text}
      </a>
    </p>
  );
}

function ExpandIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface RadarMapViewProps {
  radar: RadarResponse;
  center: Coordinates;
  timeZone: string;
  isLive: boolean;
  onExpand: (() => void) | undefined;
}

function RadarMapView({ radar, center, timeZone, isLive, onExpand }: RadarMapViewProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const { radarMap } = useServices();
  const [loop] = useState(() => createRadarLoop(radarMap));
  const snapshot = useSyncExternalStore(loop.subscribe, loop.getSnapshot);
  const [initialCenter] = useState(() => ({ lat: center.lat, lon: center.lon }));
  const attach = useCallback(
    (element: HTMLDivElement) =>
      loop.attach(element, { center: initialCenter, zoom: COMPACT_RADAR_ZOOM, interactive: false }),
    [loop, initialCenter],
  );
  const syncRadar = useCallback(
    (element: HTMLDivElement | null) => {
      if (element) loop.setRadar(radar);
    },
    [loop, radar],
  );
  const last = radar.frames.length - 1;
  const index = snapshot.index >= 0 && snapshot.index <= last ? snapshot.index : last;
  const frame = radar.frames[index];
  const playing = snapshot.playing;

  function expand() {
    if (!onExpand) return;
    loop.pause();
    onExpand();
  }

  return (
    <div className="radar-frame" ref={syncRadar}>
      <div
        className={onExpand ? "radar-map radar-map-expandable" : "radar-map"}
        ref={isLive ? attach : undefined}
        role="img"
        aria-label={t("radar.map")}
        onClick={expand}
      />
      {onExpand && (
        <button type="button" className="radar-expand" onClick={expand} aria-label={t("radar.expand")}>
          <ExpandIcon />
        </button>
      )}
      <div className="radar-controls">
        {radar.frames.length > 1 && (
          <button
            type="button"
            className="radar-play"
            onClick={() => (playing ? loop.pause() : loop.play())}
            aria-label={playing ? t("radar.pause") : t("radar.play")}
          >
            <PlayIcon playing={playing} />
          </button>
        )}
        {frame && (
          <span className="radar-time">
            <span className="visually-hidden">{t("radar.frameTime")} </span>
            <time dateTime={frame.time}>{format.time(frame.time, timeZone)}</time>
          </span>
        )}
      </div>
      <RadarCredit radar={radar} className="radar-credit" />
    </div>
  );
}

export function RadarCard({ state, center, timeZone, isActive = true, isCovered = false, onExpand }: RadarCardProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const [nearView, setNearView] = useState(false);
  const watchView = useCallback((element: HTMLElement) => observeNearView(element, setNearView), []);
  return (
    <section className="card radar" aria-labelledby={headingId} ref={watchView}>
      <h2 id={headingId}>{t("radar.title")}</h2>
      {state.kind === "shown" &&
        (isActive ? (
          <RadarMapView radar={state.radar} center={center} timeZone={timeZone} isLive={nearView && !isCovered} onExpand={onExpand} />
        ) : (
          <div className="radar-frame" />
        ))}
      {state.kind === "loading" && (
        <div className="radar-frame radar-empty">
          <p className="sub">{t("radar.loading")}</p>
        </div>
      )}
      {state.kind === "unavailable" && (
        <p className="radar-unavailable">{t("radar.unavailable", { source: radarSourceName(state.source, t) })}</p>
      )}
    </section>
  );
}
