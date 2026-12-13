"use client";

import { useCallback, useEffect, useState } from "react";
import { allowanceLabel } from "./allowance-label";
import GiftDialog from "./gift-dialog";
import StitchedButton from "./stitched-button";
import { useWords } from "./controls";
import styles from "./workshop-dashboard.module.css";

export type QuotaInfo = { limit: number | null; used: number; remaining: number | null; exempt: boolean };

export function isCreationLocked(quota: QuotaInfo | null) {
  return Boolean(quota && !quota.exempt && quota.remaining !== null && quota.remaining <= 0);
}

export function QuotaLine({ quota }: { quota: QuotaInfo }) {
  const { w } = useWords();
  const label = allowanceLabel(quota);
  return label && <span className={styles.allowance} aria-live="polite">{w(label.zh, label.en)}</span>;
}

/** A previous balance expires as soon as an account change or refresh starts. */
export function useQuota(account: string | null): [QuotaInfo | null, () => void, boolean] {
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{ account: string; revision: number; quota: QuotaInfo | null } | null>(null);
  useEffect(() => {
    if (!account) return;
    const controller = new AbortController();
    fetch("/api/account/quota", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (controller.signal.aborted) return;
        if (!data || typeof data !== "object") {
          setSnapshot({ account, revision, quota: null });
          return;
        }
        const quota = { limit: data.limit ?? null, used: Number(data.used ?? 0), remaining: data.remaining ?? null, exempt: Boolean(data.exempt) };
        setSnapshot({ account, revision, quota });
      })
      .catch(() => { if (!controller.signal.aborted) setSnapshot({ account, revision, quota: null }); });
    return () => controller.abort();
  }, [account, revision]);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const current = snapshot?.account === account && snapshot.revision === revision ? snapshot : null;
  return [current?.quota ?? null, refresh, Boolean(current)];
}

export function QuotaExceededDialog({ onClose, recovery }: {
  onClose: () => void;
  recovery?: { onUnlock: () => void; onReturnToEditing: () => void };
}) {
  const { w } = useWords();
  return <GiftDialog title={w("免費額度已用完", "Free slots used up")} variant="quota" onClose={onClose} dismissOutside>
    <p className="v15-editor-line">{w("免費額度已用完，付費方案即將推出", "You've used your free calendars.\nPaid plans are coming soon.")}</p>
    {recovery ? <>
      <div className="wrap-action">
        <StitchedButton standalone onClick={recovery.onUnlock}>{w("優惠連結解鎖", "Unlock with a link")}</StitchedButton>
      </div>
      <div className="wrap-action">
        <button type="button" className={styles.secondaryButton} onClick={recovery.onReturnToEditing}>
          {w("返回修改", "Back to editing")}
        </button>
      </div>
    </> : <div className="wrap-action"><StitchedButton standalone onClick={onClose}>{w("知道了", "Got it")}</StitchedButton></div>}
  </GiftDialog>;
}
