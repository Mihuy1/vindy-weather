import { useQuery } from "@tanstack/react-query";
import { METEOALARM_WRAPPER, METIE_WARNINGS_ATTRIBUTION, warningsSource, type Warning, type WarningsSource } from "@vindy/core";
import { useCallback, useId, useRef, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useFormatter, useServices, useUiLanguage } from "../AppContext.tsx";
import { useMinuteClock } from "../clock.ts";
import { warningsQuery } from "../query.ts";
import { OfficialBadge } from "./SourceBadge.tsx";
import { warningsSourceName } from "../sources.ts";
import type { Place } from "../store/places.ts";
import { useWarningTime, WarningTriangle } from "./Warnings.tsx";

export interface WarningSheetProps {
  place: Place;
  warningId: string;
  onClose: () => void;
}

function openModal(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector<HTMLElement>(".warn-sheet-close")?.focus();
  return () => {
    if (dialog.open) dialog.close();
    if (opener?.isConnected) opener.focus();
  };
}

export function WarningSheet({ place, warningId, onClose }: WarningSheetProps) {
  const { api, now } = useServices();
  const lang = useUiLanguage();
  const warnings = useQuery(warningsQuery(api, now, place, lang));
  const data = warnings.data;
  const source = warningsSource(place.country);
  if (!data || !("fetchedAt" in data) || !source) return null;
  const warning = data.warnings.find((candidate) => candidate.id === warningId);
  if (!warning) return null;
  return (
    <SheetContent
      warning={warning}
      source={source}
      fetchedAt={data.fetchedAt}
      timeZone={place.timeZone}
      onClose={onClose}
    />
  );
}

interface SheetContentProps {
  warning: Warning;
  source: WarningsSource;
  fetchedAt: string;
  timeZone: string;
  onClose: () => void;
}

function SheetContent({ warning, source, fetchedAt, timeZone, onClose }: SheetContentProps) {
  const { t } = useTranslation();
  const format = useFormatter();
  const clock = useMinuteClock();
  const when = useWarningTime(timeZone, clock);
  const id = useId();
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

  function onBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) close();
  }

  const issued = t("warnings.at", { day: format.weekday(warning.issued, timeZone), time: format.time(warning.issued, timeZone) });
  const ago = format.ago(fetchedAt, clock);
  const sourceName = warningsSourceName(source, t);
  const meteoalarm = source.wrapper === METEOALARM_WRAPPER;

  return (
    <dialog
      ref={dialogRef}
      className="warn-sheet"
      aria-labelledby={`${id}-level ${id}-title`}
      onKeyDown={onKeyDown}
      onCancel={onCancel}
      onClick={onBackdropClick}
    >
      <div className="warn-sheet-body">
        <div className="warn-grab" aria-hidden="true" />
        <button type="button" className="iconbtn warn-sheet-close" onClick={close} aria-label={t("warnings.close")}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M2 2l10 10M12 2 2 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
        <span id={`${id}-level`} className="warn-lvl" data-warning-level={warning.level}>
          <WarningTriangle size={14} />
          {t(`warnings.level.${warning.level}`)}
        </span>
        <h2 id={`${id}-title`}>{warning.event}</h2>
        <p className="warn-when">{when(warning)}</p>
        <p className="warn-area">{warning.area}</p>
        {warning.description !== undefined && (
          <>
            <h3 className="warn-k">{t("warnings.whatToExpect")}</h3>
            <p className="warn-text">{warning.description}</p>
          </>
        )}
        {warning.instruction && (
          <>
            <h3 className="warn-k">{t("warnings.whatToDo")}</h3>
            <p className="warn-text">
              {/^https?:\/\/\S+$/.test(warning.instruction) ? (
                <a href={warning.instruction} target="_blank" rel="noreferrer">
                  {warning.instruction}
                </a>
              ) : (
                warning.instruction
              )}
            </p>
          </>
        )}
        <p className="warn-issued">
          {ago ? t("warnings.issued", { time: issued, ago }) : t("warnings.issuedJustChecked", { time: issued })}
        </p>
        {source.id === "smhi" && <p className="warn-notice">{t("warnings.smhiNotice")}</p>}
        {source.id === "dwd" && <p className="warn-notice">{t("warnings.dwdSourceNote")}</p>}
        {source.id === "metie" && <p className="warn-notice">{METIE_WARNINGS_ATTRIBUTION.text}</p>}
        {meteoalarm && (
          <p className="warn-notice">
            <Trans
              i18nKey="warnings.meteoalarmNotice"
              components={{ site: <a href={METEOALARM_WRAPPER.url} target="_blank" rel="noreferrer" /> }}
            />
          </p>
        )}
        <div className="warn-src">
          <span>
            <OfficialBadge country={source.country} wrapper={source.wrapper} /> {sourceName}
          </span>
          <a href={warning.web} target="_blank" rel="noreferrer">
            {meteoalarm ? t("warnings.meteoalarmLink") : t("warnings.sourceLink", { source: sourceName })}
            <span aria-hidden="true"> ↗</span>
          </a>
        </div>
      </div>
    </dialog>
  );
}
