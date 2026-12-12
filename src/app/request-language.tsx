import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";

import { LANG_COOKIE, languageFromRequestSignals } from "@/lib/request-language";
import { LanguageRoot } from "./studio/controls";

// Reads signals already on this request. No extra lookup, and the call sits
// inside the page's existing Suspense boundary so only that subtree waits.
export default async function RequestLanguage({ children }: { children: ReactNode }) {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const decision = languageFromRequestSignals({
    country: headerStore.get("x-vercel-ip-country"),
    cookie: cookieStore.get(LANG_COOKIE)?.value,
  });
  return <LanguageRoot initialLang={decision.lang} manual={decision.manual}>{children}</LanguageRoot>;
}
