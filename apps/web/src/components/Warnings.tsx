import type { Warning, WarningsSource } from "@vindy/core";
import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { useFormatter } from "../AppContext.tsx";
import { warningsSourceName } from "../sources.ts";

export const VISIBLE_WARNINGS = 2;

export type WarningsState =
  | { kind: "none" }
  | { kind: "unavailable"; source: WarningsSource }
  | { kind: "shown"; warnings: readonly Warning[] };

export interface WarningsProps {
  state: WarningsState;
  timeZone: string;
  now: Date;
  onOpen?: (warning: Warning) => void;
}

export function WarningTriangle({ size = 18 }: { size?: number }) {
  return (
    <svg className="warn-tri" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 3 1.8 20.5h20.4L12 3z" fill="currentColor" />
      <path d="M12 9.5v5" stroke="var(--warn-glyph)" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="17.4" r="1.25" fill="var(--warn-glyph)" />
    </svg>
  );
}

export function hasEnded(warning: Warning, now: Date): boolean {
  return warning.ends !== undefined && Date.parse(warning.ends) <= now.getTime();
}

export function useWarningTime(timeZone: string, now: Date) {
  const { t } = useTranslation();
  const format = useFormatter();
  const at = (iso: string) => t("warnings.at", { day: format.weekday(iso, timeZone), time: format.time(iso, timeZone) });
  return (warning: Warning) => {
    const active = Date.parse(warning.onset) <= now.getTime();
    if (warning.ends === undefined) {
      return active ? t("warnings.untilFurtherNotice") : t("warnings.fromUntilFurtherNotice", { start: at(warning.onset) });
    }
    return active
      ? t("warnings.activeRange", { end: at(warning.ends) })
      : t("warnings.range", { start: at(warning.onset), end: at(warning.ends) });
  };
}

interface StripProps {
  warning: Warning;
  when: string;
  onOpen: ((warning: Warning) => void) | undefined;
}

function WarningStrip({ warning, when, onOpen }: StripProps) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <li>
      <button
        type="button"
        className="warn"
        data-warning-level={warning.level}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-when`}
        onClick={() => onOpen?.(warning)}
      >
        <WarningTriangle />
        <span className="warn-tx">
          <b id={`${id}-title`}>
            <span className="visually-hidden">{t(`warnings.level.${warning.level}`)}: </span>
            {warning.event}
          </b>
          <span id={`${id}-when`}>{when}</span>
        </span>
        <span className="warn-chev" aria-hidden="true">
          ›
        </span>
      </button>
    </li>
  );
}

export function Warnings({ state, timeZone, now, onOpen }: WarningsProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const listRef = useRef<HTMLUListElement | null>(null);
  const when = useWarningTime(timeZone, now);

  if (state.kind === "unavailable") {
    return (
      <section className="warnings" aria-label={t("warnings.title")}>
        <p className="quiet">{t("warnings.unavailable", { source: warningsSourceName(state.source, t) })}</p>
      </section>
    );
  }

  const current = state.kind === "shown" ? state.warnings.filter((w) => !hasEnded(w, now)) : [];
  if (current.length === 0) return null;

  const hidden = expanded ? 0 : Math.max(0, current.length - VISIBLE_WARNINGS);
  const shown = hidden > 0 ? current.slice(0, VISIBLE_WARNINGS) : current;

  function expand() {
    flushSync(() => setExpanded(true));
    listRef.current?.querySelectorAll("button")[VISIBLE_WARNINGS]?.focus();
  }

  return (
    <section className="warnings" aria-label={t("warnings.title")}>
      <ul ref={listRef}>
        {shown.map((warning, index) => (
          <WarningStrip
            key={`${warning.id}:${index}`}
            warning={warning}
            when={when(warning)}
            onOpen={onOpen}
          />
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="warn-more" onClick={expand}>
          {t("warnings.more", { count: hidden })}
        </button>
      )}
    </section>
  );
}
