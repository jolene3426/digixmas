"use client";

import { useCallback, useEffect, useState } from "react";
import GiftDialog from "./gift-dialog";
import StitchedButton from "./stitched-button";
import { useWords } from "./controls";
import styles from "./workshop-dashboard.module.css";

export type QuotaInfo = { limit: number | null; used: number; remaining: number | null; exempt: boolean };

/**
 * Exempt accounts come back with limit/remaining = null. They must read as
 * "Unlimited" and never as "0 left", so the null branch is checked first and
 * never falls through to numbers.
 */
export function QuotaLine({ quota }: { quota: QuotaInfo }) {
  const { w } = useWords();
  if (quota.exempt || quota.limit === null || quota.remaining === null) {
    return <p className={styles.quota} data-quota="unlimited">{w("不限額度", "Unlimited")}</p>;
  }
  const left = Math.max(0, quota.remaining);
  const overLimit = quota.used > quota.limit;
  return <p className={styles.quota} data-quota={!overLimit && left > 0 ? "left" : "empty"}>
    {overLimit
      ? w(`已做 ${quota.used} 份`, `Made ${quota.used} ${quota.used === 1 ? "calendar" : "calendars"}`)
      : w(`已做 ${quota.used} / ${quota.limit} 份`, `Made ${quota.used} of ${quota.limit}`)}
    <span aria-hidden="true"> · </span>
    {!overLimit && left > 0 ? w(`還能再做 ${left} 份`, `${left} ${left === 1 ? "slot" : "slots"} left`) : w("額度已用完", "No slots left")}
  </p>;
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
