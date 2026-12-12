import type { UiLanguage } from "@vindy/core";
import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";
import fi from "./fi.json";
import nb from "./nb.json";
import sv from "./sv.json";

export const UI_LANGUAGES = ["en", "fi", "sv", "nb"] as const satisfies readonly UiLanguage[];
export type { UiLanguage };

export const UI_LANGUAGE_NAMES: Readonly<Record<UiLanguage, string>> = {
  en: "English",
  fi: "Suomi",
  sv: "Svenska",
  nb: "Norsk bokmål",
};

type TranslationTree<T> = {
  [K in keyof T]: T[K] extends Record<string, unknown> ? TranslationTree<T[K]> : string;
};

type SameKeys<A, B> = A extends TranslationTree<B> ? (B extends TranslationTree<A> ? A : never) : never;

function checkTranslation<T>(translation: SameKeys<T, typeof en>): T {
  return translation;
}

export const defaultNS = "translation";
export const resources = {
  en: { translation: en },
  fi: { translation: checkTranslation(fi) },
  sv: { translation: checkTranslation(sv) },
  nb: { translation: checkTranslation(nb) },
} as const;

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: typeof defaultNS;
    resources: (typeof resources)["en"];
  }
}

function baseLanguage(tag: string): string | undefined {
  const trimmed = tag.trim();
  if (!trimmed) return undefined;
  try {
    return new Intl.Locale(trimmed).language.toLowerCase();
  } catch {
    const fallback = trimmed.split(/[-_]/)[0]?.toLowerCase();
    return fallback || undefined;
  }
}

export function resolveUiLanguage(preferredLanguages: readonly string[]): UiLanguage {
  for (const entry of preferredLanguages) {
    const base = baseLanguage(entry);
    if (base === "en" || base === "fi" || base === "sv") return base;
    if (base === "nb" || base === "no" || base === "nn") return "nb";
  }
  return "en";
}

export const i18n = i18next.createInstance();

i18n.use(initReactI18next).init({
  lng: "en",
  fallbackLng: "en",
  supportedLngs: [...UI_LANGUAGES],
  defaultNS,
  resources,
  initAsync: false,
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function currentUiLanguage(instance: Pick<typeof i18n, "language"> = i18n): UiLanguage {
  const language = instance.language;
  return (UI_LANGUAGES as readonly string[]).includes(language) ? (language as UiLanguage) : "en";
}

export async function applyUiLanguage(language: UiLanguage): Promise<void> {
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
  }
  if (i18n.language !== language) {
    await i18n.changeLanguage(language);
  }
}
