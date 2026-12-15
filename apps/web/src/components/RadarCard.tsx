import type { RadarResponse } from "@vindy/api";
import { RADAR_SOURCE_NAMES, type Coordinates, type RadarSourceId } from "@vindy/core";
import type { TFunction } from "i18next";
import { useCallback, useId, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, useServices } from "../AppContext.tsx";
import { OPENSTREETMAP_ATTRIBUTION } from "../attributions.ts";
import { createRadarLoop } from "../radar/loop.ts";

export const COMPACT_RADAR_ZOOM = 6.5;

export type RadarState =
  | { kind: "loading" }
  | { kind: "unavailable"; source: RadarSourceId }
  | { kind: "shown"; radar: RadarResponse };

export interface RadarCardProps {
  state: RadarState;
  center: Coordinates;
  timeZone: string;
}

export function radarSourceName(source: RadarSourceId, t: TFunction): string {
  return source === "fmi" ? t("source.names.fmi") : RADAR_SOURCE_NAMES[source];
}

function PlayIcon({ playing }: { playing: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      {playing ? (
        <path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor" />
      ) : (
        <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="currentColor" />
      )}
    </svg>
  );
}

function RadarMapView({ radar, center, timeZone }: { radar: RadarResponse; center: Coordinates; timeZone: string }) {
  const { t } = useTranslation();
  const format = useFormatter();
  const { radarMap } = useServices();
  const [loop] = useState(() => createRadarLoop(radarMap));
  const snapshot = useSyncExternalStore(loop.subscribe, loop.getSnapshot);
  const { lat, lon } = center;
  const attach = useCallback(
    (element: HTMLDivElement) => loop.attach(element, { center: { lat, lon }, zoom: COMPACT_RADAR_ZOOM, interactive: false }),
    [loop, lat, lon],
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

  return (
    <div className="radar-frame" ref={syncRadar}>
      <div className="radar-map" ref={attach} role="img" aria-label={t("radar.map")} />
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
      <p className="radar-credit">
        <a href={radar.attribution.url} target="_blank" rel="noreferrer">
          {radarSourceName(radar.source, t)}
        </a>
        {" · "}
        <a href={OPENSTREETMAP_ATTRIBUTION.url} target="_blank" rel="noreferrer">
          {OPENSTREETMAP_ATTRIBUTION.text}
        </a>
      </p>
    </div>
  );
}

export function RadarCard({ state, center, timeZone }: RadarCardProps) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section className="card radar" aria-labelledby={headingId}>
      <h2 id={headingId}>{t("radar.title")}</h2>
      {state.kind === "shown" && <RadarMapView radar={state.radar} center={center} timeZone={timeZone} />}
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
