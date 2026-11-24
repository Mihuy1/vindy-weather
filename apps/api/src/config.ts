import { DEFAULT_NOMINATIM_URL } from "@vindy/core";

export interface Config {
  contact: string;
  nominatimUrl?: string | null;
}

function parseNominatimUrl(raw: string | undefined): string | null {
  if (raw === undefined) return DEFAULT_NOMINATIM_URL;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("NOMINATIM_URL must be a valid http(s) URL, or empty to turn off current location.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("NOMINATIM_URL must be a valid http(s) URL, or empty to turn off current location.");
  }
  return trimmed;
}

export function readConfig(env: { CONTACT?: string; NOMINATIM_URL?: string }): Config {
  const contact = env.CONTACT?.trim();
  if (!contact) {
    throw new Error(
      "CONTACT is not set. Set it to your email address or a URL: MET Norway and NWS require it in the User-Agent.",
    );
  }
  return { contact, nominatimUrl: parseNominatimUrl(env.NOMINATIM_URL) };
}
