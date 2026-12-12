export const LANG_COOKIE = "digixmas-lang";

export type Lang = "zh" | "en";

export type LanguageDecision = { lang: Lang; manual: boolean };

// A saved choice always wins. Otherwise only a Taiwan request starts in
// Traditional Chinese; every other country, and a missing country, stay English.
export function languageFromRequestSignals(input: {
  country: string | null | undefined;
  cookie: string | null | undefined;
}): LanguageDecision {
  if (input.cookie === "zh" || input.cookie === "en") return { lang: input.cookie, manual: true };
  return { lang: input.country?.toUpperCase() === "TW" ? "zh" : "en", manual: false };
}
