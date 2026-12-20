import { useQuery } from "@tanstack/react-query";
import type { RadarResponse } from "@vindy/api";
import { roundCoordinates } from "@vindy/core";
import { useCallback, useRef, useState, useSyncExternalStore, type KeyboardEvent, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { useFormatter, useServices } from "../AppContext.tsx";
import { useMinuteClock } from "../clock.ts";
import { radarQuery, roundToArea } from "../query.ts";
import { createRadarLoop } from "../radar/loop.ts";
import type { Place } from "../store/places.ts";
import { PlayIcon, RadarCredit, radarSourceName, radarState } from "./RadarCard.tsx";

export const FULLSCREEN_RADAR_ZOOM = 7;

export interface RadarFullscreenProps {
  place: Place;
  onClose: () => void;
}

function openModal(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector<HTMLElement>(".radar-full-close")?.focus();
  return () => {
    if (dialog.open) dialog.close();
    if (opener?.isConnected) opener.focus();
  };
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M2 2l10 10M12 2 2 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function RecenterIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      <path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function RadarFullscreen({ place, onClose }: RadarFullscreenProps) {
  const { t } = useTranslation();
  const { api, now } = useServices();
  const clock = useMinuteClock();
  const radar = useQuery(radarQuery(api, now, place.country));
  const state = radarState(place.country, radar, clock);
  const closing = useRef(false);
  const dialogRef = useCallback(openModal, []);

  function close() {
    if (closing.current) return;
    closing.current = true;
    onClose();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation();
    if (event.key !== "Escape") return;
    event.preventDefault();
    close();
  }

  function onCancel(event: SyntheticEvent<HTMLDialogElement>) {
    event.preventDefault();
    close();
  }

  const areaKey = `${roundToArea(place.coordinates.lat)},${roundToArea(place.coordinates.lon)}`;
  return (
    <dialog ref={dialogRef} className="radar-full" aria-label={t("radar.title")} onKeyDown={onKeyDown} onCancel={onCancel}>
      {state.kind === "shown" && <FullscreenMap key={areaKey} radar={state.radar} place={place} />}
      {state.kind === "loading" && <p className="radar-full-status sub">{t("radar.loading")}</p>}
      {state.kind === "unavailable" && (
        <p className="radar-full-status sub">{t("radar.unavailable", { source: radarSourceName(state.source, t) })}</p>
      )}
      <button type="button" className="radar-full-close radar-full-btn" onClick={close} aria-label={t("radar.close")}>
        <CloseIcon />
      </button>
    </dialog>
  );
}

function FullscreenMap({ radar, place }: { radar: RadarResponse; place: Place }) {
  const { t } = useTranslation();
  const format = useFormatter();
  const { radarMap } = useServices();
  const [loop] = useState(() => createRadarLoop(radarMap));
  const snapshot = useSyncExternalStore(loop.subscribe, loop.getSnapshot);
  const wantsPlay = useRef(true);
  const [initialCenter] = useState(() => roundCoordinates(place.coordinates));
  const attach = useCallback(
    (element: HTMLDivElement) => {
      const cleanup = loop.attach(element, { center: initialCenter, zoom: FULLSCREEN_RADAR_ZOOM, interactive: true });
      if (wantsPlay.current) loop.play();
      return cleanup;
    },
    [loop, initialCenter],
  );
  const syncRadar = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      loop.setRadar(radar);
      if (wantsPlay.current) loop.play();
    },
    [loop, radar],
  );
  const last = radar.frames.length - 1;
  const index = snapshot.index >= 0 && snapshot.index <= last ? snapshot.index : last;
  const frame = radar.frames[index];
  const playing = snapshot.playing;
  const time = frame ? format.time(frame.time, place.timeZone) : "";

  function togglePlay() {
    wantsPlay.current = !playing;
    if (playing) loop.pause();
    else loop.play();
  }

  function select(next: number) {
    wantsPlay.current = false;
    loop.select(next);
  }

  return (
    <div className="radar-full-body" ref={syncRadar}>
      <div className="radar-full-map" ref={attach} />
      <div className="radar-bar">
        <div className="radar-bar-row">
          {radar.frames.length > 1 && (
            <button
              type="button"
              className="radar-play radar-bar-play"
              onClick={togglePlay}
              aria-label={playing ? t("radar.pause") : t("radar.play")}
            >
              <PlayIcon playing={playing} size={16} />
            </button>
          )}
          {radar.frames.length > 1 && (
            <input
              type="range"
              className="radar-scrubber"
              min={0}
              max={last}
              step={1}
              value={index}
              aria-label={t("radar.scrubber")}
              aria-valuetext={time}
              onChange={(event) => select(Number(event.currentTarget.value))}
            />
          )}
          {frame && (
            <span className="radar-time radar-bar-time">
              <span className="visually-hidden">{t("radar.frameTime")} </span>
              <time dateTime={frame.time}>{time}</time>
            </span>
          )}
          <button
            type="button"
            className="radar-full-btn radar-recenter"
            onClick={() => loop.recenter()}
            aria-label={t("radar.recenter")}
            title={t("radar.recenter")}
          >
            <RecenterIcon />
          </button>
        </div>
        <div className="radar-bar-row radar-bar-meta">
          <div className="radar-legend" data-radar-source={radar.source}>
            <span className="visually-hidden">{t("radar.legend")} </span>
            <span>{t("radar.light")}</span>
            <span className="radar-legend-scale" aria-hidden="true" />
            <span>{t("radar.heavy")}</span>
          </div>
          <RadarCredit radar={radar} className="radar-bar-credit" />
        </div>
      </div>
    </div>
  );
}
