"use client";

import { useCallback, useEffect, useState } from "react";
import { allowanceLabel } from "./allowance-label";
import GiftDialog from "./gift-dialog";
import StitchedButton from "./stitched-button";
import { useWords } from "./controls";
import styles from "./workshop-dashboard.module.css";

export type QuotaInfo = { limit: number | null; used: number; remaining: number | null; exempt: boolean };

export function QuotaLine({ quota }: { quota: QuotaInfo }) {
  const { w } = useWords();
  const label = allowanceLabel(quota);
  return label && <span className={styles.allowance} aria-live="polite">{w(label.zh, label.en)}</span>;
}

/** Loads the account's allowance; null while loading or when signed out.
 *  Returns a [quota, refresh] pair so callers can re-read the counter after a
 *  send or a promo claim instead of waiting for the sign-in state to change. */
export function useQuota(signedIn: boolean): [QuotaInfo | null, () => void] {
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    fetch("/api/account/quota", { cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (active && data && typeof data === "object") setQuota({ limit: data.limit ?? null, used: Number(data.used ?? 0), remaining: data.remaining ?? null, exempt: Boolean(data.exempt) }); })
      .catch(() => { /* The studio still works without the counter. */ });
    return () => { active = false; };
  }, [signedIn, nonce]);
  const refresh = useCallback(() => setNonce(value => value + 1), []);
  return [quota, refresh];
}

/**
 * Shown when the server refuses a send with quota-exceeded. The user has two
 * ways out and neither may strand them: unlock now (promo link), or go back
 * and edit the calendar they already have open. Saying only "Got it" left
 * people staring at a preview they could not leave.
 */
export function QuotaExceededDialog({ onClose, onReturnToEditing, onUnlock }: {
  onClose: () => void;
  onReturnToEditing: () => void;
  onUnlock: () => void;
}) {
  const { w } = useWords();
  return <GiftDialog title={w("免費額度已用完", "Free slots used up")} variant="quota" onClose={onClose} dismissOutside>
    <p className="v15-editor-line">{w("這份日曆還在你手上，只是目前沒有額度可以送出。用優惠連結解鎖，或先返回修改。", "This calendar is still yours — you're just out of slots right now. Unlock with a promo link, or go back and edit.")}</p>
    <div className="wrap-action">
      <StitchedButton standalone onClick={onUnlock}>{w("優惠連結解鎖", "Unlock with a link")}</StitchedButton>
    </div>
    <div className="wrap-action">
      <button type="button" className={styles.secondaryButton} onClick={onReturnToEditing}>
        {w("返回修改", "Back to editing")}
      </button>
    </div>
  </GiftDialog>;
}
