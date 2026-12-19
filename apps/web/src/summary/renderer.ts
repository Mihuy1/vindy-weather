import type { SummaryDescription, UiLanguage } from "@vindy/core";
import { ENGLISH_SUMMARY_LABELS, renderEnglish } from "./english.ts";

export interface SummaryRenderContext {
  clockHour(isoTime: string): string;
  degrees(celsius: number): string;
  windSpeed(ms: number): string;
}

export interface SummaryWindowLabels {
  next24Hours: string;
  tomorrow(weekday: string): string;
  toTomorrow: string;
  toNext24Hours: string;
  switcherLabel: string;
  next24HoursPage: string;
  tomorrowPage: string;
}

export type SummaryRenderer = (description: SummaryDescription, context: SummaryRenderContext) => string;

export const SUMMARY_RENDERERS: Readonly<Partial<Record<UiLanguage, SummaryRenderer>>> = {
  en: renderEnglish,
};

export const SUMMARY_WINDOW_LABELS: Readonly<Partial<Record<UiLanguage, SummaryWindowLabels>>> = {
  en: ENGLISH_SUMMARY_LABELS,
};
