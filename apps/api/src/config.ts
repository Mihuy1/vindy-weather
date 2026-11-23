export interface Config {
  contact: string;
}

/** Reads the operator's settings. An instance refuses to run without CONTACT. */
export function readConfig(env: { CONTACT?: string }): Config {
  const contact = env.CONTACT?.trim();
  if (!contact) {
    throw new Error(
      "CONTACT is not set. Set it to your email address or a URL: MET Norway and NWS require it in the User-Agent.",
    );
  }
  return { contact };
}
