"use client";

import { useState, type FormEvent } from "react";
import GiftDialog from "./gift-dialog";
import StitchedButton from "./stitched-button";
import { useWords } from "./controls";
import styles from "./workshop-dashboard.module.css";

/**
 * Opened from the locked "make a new calendar" card in the workshop.
 *
 * Two ways in: paste a promo link (the same link the promo PR hands out) or
 * take the paid plan. The paid button is deliberately inert until the Polar PR
 * lands -- it must never charge or pretend an unlock happened, so it only
 * reports "coming soon" instead of calling any API.
 */
export default function UnlockDialog({ onClose, onClaimPromo }: {
  onClose: () => void;
  /** Called with the promo token once the link parses as one of this site's promo links. */
  onClaimPromo: (token: string) => void;
}) {
  const { w } = useWords();
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const raw = link.trim();
    if (!raw) { setError(w("請貼上優惠連結。", "Paste a promo link.")); return; }
    let token = "";
    try {
      // Accept a full URL or the bare path; the origin must be this site.
      const url = new URL(raw, window.location.origin);
      if (url.origin !== window.location.origin) throw new Error("origin");
      const match = /^\/promo\/([^/]+)\/?$/.exec(url.pathname);
      if (!match) throw new Error("shape");
      token = decodeURIComponent(match[1]);
    } catch {
      setError(w("這不是本站的優惠連結，請確認後再試。", "That isn’t a promo link from this site. Please check it and try again."));
      return;
    }
    setError("");
    onClaimPromo(token);
  }

  return <GiftDialog title={w("解鎖更多日曆", "Unlock more calendars")} variant="unlock" onClose={onClose} dismissOutside>
    <p className="v15-editor-line">{w("免費額度已用完。用優惠連結解鎖，或選擇付費方案。",
      "You’ve used your free calendars. Unlock with a promo link, or pick the paid plan.")}</p>
    <form className={styles.claim} onSubmit={submit}>
      <label htmlFor="unlock-link">{w("貼上優惠連結", "Paste a promo link")}</label>
      <div className={styles.claimRow}>
        <input id="unlock-link" value={link} onChange={event => { setLink(event.target.value); setError(""); setNotice(""); }}
          placeholder={w("貼上連結", "Paste link")} autoCapitalize="none" inputMode="url" />
        <button type="submit">{w("解鎖", "Unlock")}</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
    <div className={styles.unlockPaid}>
      <p className="v15-editor-line">{w("付費解鎖：解鎖所有功能並製作無限日曆。", "Paid plan: unlock every feature and make unlimited calendars.")}</p>
      <button type="button" className={styles.paidButton} aria-disabled="true"
        onClick={() => setNotice(w("付費方案即將推出。", "Paid plans are coming soon."))}>
        {w("付費解鎖 · NT$88", "Paid unlock · US$2.99")}
        <small>{w("即將推出", "Coming soon")}</small>
      </button>
      {notice && <p role="status">{notice}</p>}
    </div>
    <div className="wrap-action"><StitchedButton standalone onClick={onClose}>{w("稍後再說", "Not now")}</StitchedButton></div>
  </GiftDialog>;
}
