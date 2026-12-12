import { describe, expect, it } from "vitest";
import { resources, UI_LANGUAGES } from "./index.ts";

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
const PLACEHOLDER = /\{\{\s*([^}\s]+)\s*\}\}/g;

function flatten(node: Record<string, unknown>, prefix = ""): Record<string, string> {
  const entries: Record<string, string> = {};
  for (const [key, value] of Object.entries(node)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      entries[full] = value;
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      Object.assign(entries, flatten(value as Record<string, unknown>, full));
    }
  }
  return entries;
}

function placeholders(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1]!))].sort();
}

function pluralGroups(keys: readonly string[]): Record<string, string[]> {
  const groups: Record<string, string[]> = {};
  for (const key of keys) {
    const match = key.match(PLURAL_SUFFIX);
    if (!match) continue;
    const base = key.slice(0, -match[0].length);
    (groups[base] ??= []).push(match[1]!);
  }
  for (const forms of Object.values(groups)) forms.sort();
  return groups;
}

describe("language files", () => {
  it("keeps the same placeholders and plural keys as English in every language file", () => {
    const english = flatten(resources.en.translation);
    const englishKeys = Object.keys(english).sort();
    const englishPlurals = pluralGroups(englishKeys);

    for (const lang of UI_LANGUAGES) {
      if (lang === "en") continue;
      const messages = flatten(resources[lang].translation);
      const keys = Object.keys(messages).sort();
      expect(keys, `${lang} keys`).toEqual(englishKeys);
      expect(pluralGroups(keys), `${lang} plural keys`).toEqual(englishPlurals);
      for (const key of englishKeys) {
        expect(placeholders(messages[key]!), `${lang}:${key}`).toEqual(placeholders(english[key]!));
      }
    }
  });
});
