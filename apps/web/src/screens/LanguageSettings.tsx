import { useId } from "react";
import { useTranslation } from "react-i18next";
import { usePlaces, useServices } from "../AppContext.tsx";
import {
  applyUiLanguage,
  resolveUiLanguage,
  UI_LANGUAGE_NAMES,
  UI_LANGUAGES,
  type UiLanguage,
} from "../i18n/index.ts";

export interface LanguageSettingsProps {
  onClose: () => void;
}

interface LanguageOption {
  value: "auto" | UiLanguage;
  language: UiLanguage | null;
  label: string;
  detail?: string;
}

export function LanguageSettings({ onClose }: LanguageSettingsProps) {
  const { t } = useTranslation();
  const { places, language } = useServices();
  const { uiLanguage } = usePlaces();
  const name = useId();
  const resolved = resolveUiLanguage(language());

  const options: readonly LanguageOption[] = [
    {
      value: "auto",
      language: null,
      label: t("language.automatic"),
      detail: UI_LANGUAGE_NAMES[resolved],
    },
    ...UI_LANGUAGES.map((code) => ({
      value: code,
      language: code,
      label: UI_LANGUAGE_NAMES[code],
    })),
  ];

  function pick(choice: UiLanguage | null) {
    places.setUiLanguage(choice);
    void applyUiLanguage(choice ?? resolveUiLanguage(language()));
  }

  return (
    <main className="screen language-screen">
      <div className="top top-start">
        <button type="button" className="iconbtn" onClick={onClose} aria-label={t("settings.back")}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" />
          </svg>
        </button>
        <h1>{t("language.title")}</h1>
      </div>
      <div className="scroll">
        <fieldset className="language-fieldset">
          <legend className="visually-hidden">{t("language.title")}</legend>
          <ul className="list">
            {options.map((option) => {
              const isSelected = option.language === uiLanguage;
              const labelId = `${name}-${option.value}-label`;
              const detailId = option.detail ? `${name}-${option.value}-detail` : undefined;
              return (
                <li key={option.value}>
                  <label className="row language-option">
                    <input
                      type="radio"
                      name={name}
                      value={option.value}
                      checked={isSelected}
                      aria-labelledby={labelId}
                      aria-describedby={detailId}
                      onChange={() => pick(option.language)}
                    />
                    <span className="n">
                      <b id={labelId} lang={option.language ?? undefined}>
                        {option.label}
                      </b>
                      {option.detail && (
                        <span id={detailId} lang={resolved}>
                          {option.detail}
                        </span>
                      )}
                    </span>
                    {isSelected && (
                      <span className="source-check" aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </label>
                </li>
              );
            })}
          </ul>
        </fieldset>
      </div>
    </main>
  );
}
