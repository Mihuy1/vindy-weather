import type { SummaryDescription, UiLanguage } from "@vindy/core";
import { renderEnglish } from "./english.ts";

/** What a renderer needs from the formatting module: clock times in the locale's style and the user's units. */
export interface SummaryRenderContext {
  clockHour(isoTime: string): string;
  degrees(celsius: number): string;
  windSpeed(ms: number): string;
}

/**
 * Words core's forecast summary description as sentences in one UI language. Each renderer words every
 * clause kind as a whole phrase with its own tables of word forms, rather than gluing English-shaped
 * fragments together.
 */
export type SummaryRenderer = (description: SummaryDescription, context: SummaryRenderContext) => string;

/**
 * The forecast summary's wording, by UI language. A UI language without a renderer shows no forecast
 * summary; adding a language means writing its renderer and adding it here.
 */
export const SUMMARY_RENDERERS: Readonly<Partial<Record<UiLanguage, SummaryRenderer>>> = {
  en: renderEnglish,
};
