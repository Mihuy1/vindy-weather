import { useTranslation } from "react-i18next";
import { CREDITED, type Credited } from "../attributions.ts";
import { useFormatter } from "../AppContext.tsx";
import { SOURCE_COUNTRY, SOURCE_WRAPPER } from "../sources.ts";

export interface AttributionsProps {
  onClose: () => void;
}

function useCreditLabels() {
  const { t } = useTranslation();
  const format = useFormatter();
  return (entry: Credited): { name: string; use: string } => {
    if (entry.kind === "service") {
      return { name: t(`attributions.names.${entry.id}`), use: t(`attributions.uses.${entry.use}`) };
    }
    if (entry.kind === "warnings") {
      const country = format.country(entry.country);
      return {
        name: entry.name,
        use: entry.wrapper
          ? t("attributions.uses.officialWarningsVia", { country, wrapper: entry.wrapper.name })
          : t("attributions.uses.officialWarnings", { country }),
      };
    }
    const country = SOURCE_COUNTRY[entry.id];
    const wrapper = SOURCE_WRAPPER[entry.id];
    let use = t("attributions.uses.aggregatorForecasts");
    if (country && wrapper) {
      use = t("attributions.uses.officialForecastsVia", { country: format.country(country), wrapper: wrapper.name });
    } else if (country) {
      use = t("attributions.uses.officialForecasts", { country: format.country(country) });
    }
    return { name: t(`source.names.${entry.id}`), use };
  };
}

export function Attributions({ onClose }: AttributionsProps) {
  const { t } = useTranslation();
  const labels = useCreditLabels();
  return (
    <main className="screen attributions-screen">
      <div className="top top-start">
        <button type="button" className="iconbtn" onClick={onClose} aria-label={t("settings.back")}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          </svg>
        </button>
        <h1>{t("attributions.title")}</h1>
      </div>
      <div className="scroll">
        <p className="sub">{t("attributions.intro")}</p>
        <ul className="list" aria-label={t("attributions.title")}>
          {CREDITED.map((entry) => {
            const { name, use } = labels(entry);
            return (
              <li key={entry.id} className="row credit-row">
                <span className="n">
                  <b>{name}</b>
                  <span>{use}</span>
                  {entry.credits.map((credit) => (
                    <a key={credit.url} className="credit-link" href={credit.url} target="_blank" rel="noreferrer">
                      {credit.text}
                    </a>
                  ))}
                  {entry.notes?.map((note) => (
                    <span key={note} className="credit-note">
                      {note}
                    </span>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </main>
  );
}
