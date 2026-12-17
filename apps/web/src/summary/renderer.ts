import type { SummaryDescription, UiLanguage } from "@vindy/core";
import { renderEnglish } from "./english.ts";

export interface SummaryRenderContext {
  clockHour(isoTime: string): string;
  degrees(celsius: number): string;
  windSpeed(ms: number): string;
}

export type SummaryRenderer = (description: SummaryDescription, context: SummaryRenderContext) => string;

export const SUMMARY_RENDERERS: Readonly<Partial<Record<UiLanguage, SummaryRenderer>>> = {
  en: renderEnglish,
};
