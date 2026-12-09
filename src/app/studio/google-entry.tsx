"use client";

import { useId, useRef, useState, type ComponentType, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { signIn } from "next-auth/react";
import { useWords } from "./controls";
import { legalDocuments } from "./legal-documents";
import styles from "./google-entry.module.css";

export type LegalDialogProps = {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
};

export default function GoogleEntry({
  requireName = false,
  variant = "form",
  LegalDialog,
  redirectTo = "/studio",
  onStarting,
}: {
  requireName?: boolean;
  variant?: "form" | "standalone";
  redirectTo?: string;
  onStarting?: () => void;
  LegalDialog?: ComponentType<LegalDialogProps>;
}) {
  const nameId = useId();
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState(false);
  const [name, setName] = useState("");
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);
  const { w, lang } = useWords();
  const legalTrigger = useRef<HTMLButtonElement>(null);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signingIn || (requireName && !name.trim())) return;
    if (variant === "standalone") {
      setSigningIn(true);
      setSignInError(false);
      try {
        await signIn("google", { redirectTo });
      } catch {
        setSignInError(true);
      } finally {
        setSigningIn(false);
      }
      return;
    }
    try {
      if (name.trim()) sessionStorage.setItem("digixmas-pending-name", name.trim());
      else sessionStorage.removeItem("digixmas-pending-name");
    } catch { /* New users can enter their name after signing in. */ }
    onStarting?.();
    void signIn("google", { redirectTo });
  }

  function openLegal(event: MouseEvent<HTMLButtonElement>, kind: "terms" | "privacy") {
    legalTrigger.current = event.currentTarget;
    setLegal(kind);
  }

  function closeLegal() {
    setLegal(null);
    if (LegalDialog) legalTrigger.current?.focus();
  }

  function legalDialog() {
    if (!legal) return null;
    const title = legal === "terms" ? w("服務條款", "Terms of Service") : w("隱私權政策", "Privacy Policy");
    const closeLabel = w("關閉", "Close");
    const content = legalDocuments[legal][lang].map((paragraph, index) =>
      paragraph.namedStyleType === "HEADING_1" ? <h2 key={index}>{paragraph.text}</h2> :
        paragraph.namedStyleType === "HEADING_2" ? <h3 key={index}>{paragraph.text}</h3> :
          <p key={index}>{paragraph.isListItem && "• "}{paragraph.text}</p>
    );

    if (LegalDialog) {
      return <LegalDialog title={title} closeLabel={closeLabel} onClose={closeLegal}>{content}</LegalDialog>;
    }

    return (
      <div className="legal-overlay">
        <section className="legal-dialog" role="dialog" aria-modal="true" aria-label={title}>
          <button type="button" className="legal-close" onClick={closeLegal} aria-label={closeLabel}>×</button>
          <div className="legal-content">{content}</div>
        </section>
      </div>
    );
  }

  if (variant === "standalone") {
    return <form onSubmit={start}>
      <button className={styles.submit} type="submit" disabled={signingIn}>Sign in with Google</button>
      {signInError && <p role="status">{w("無法登入，請再試一次。", "Could not sign in. Please try again.")}</p>}
    </form>;
  }

  return (
    <div>
      {!requireName && <p>{w("讓我們認識你", "Let’s get to know you")}</p>}
      <form className={styles.form} onSubmit={start}>
        <label htmlFor={nameId}>
          {requireName ? w("名字*", "Name*") : w("你的名字（首次使用可先填寫）", "Your name (optional before sign-in)")}
        </label>
        <input id={nameId} maxLength={80} autoComplete="given-name" required={requireName}
          value={name} onChange={event => setName(event.target.value)} />
        <button className={styles.submit} type="submit" disabled={requireName && !name.trim()}>
          {requireName ? w("使用 Google 登入", "Continue with Google") : w("使用 Google 登入", "Sign in with Google")}
        </button>
      </form>
      <p className="note legal-links">
        {w("登入即表示你同意我們的 ", requireName ? "By signing in you agree to our " : "By signing in, you agree to our ")}
        {requireName && lang === "en" && <br />}
        <button type="button" onClick={event => openLegal(event, "terms")}>{w("服務條款", "Terms of Service")}</button>
        {w(" 及 ", " and ")}
        <button type="button" onClick={event => openLegal(event, "privacy")}>{w("隱私權政策", "Privacy Policy")}</button>
        {w("。", ".")}
      </p>
      {legalDialog()}
    </div>
  );
}
