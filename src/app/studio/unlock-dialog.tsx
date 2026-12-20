"use client";

import { useState, type FormEvent } from "react";
import GiftDialog from "./gift-dialog";
import StitchedButton from "./stitched-button";
import { useWords } from "./controls";
import styles from "./workshop-dashboard.module.css";

/**
 * Opened from the locked "make a new calendar" card in the workshop (and from
 * the quota dialog after a send is refused).
 *
 * Two ways in: take the paid plan, or paste a promo link (the same link
 * the promo PR hands out). The paid button opens the Polar checkout in a new tab;
 * after paying, "我已付費" re-reads the allowance and continues into the
 * editor (or back to the calendar being wrapped).
 */
export default function UnlockDialog({ wechat, billingEnabled, onClose, onClaimPromo, onPaidUnlock, paidPending, paidError, paidOpened, onCheckPaid }: {
  /** Server-decided BILLING_ENABLED switch; false removes the paid option entirely. */
  billingEnabled: boolean;
  wechat?: boolean;
  onClose: () => void;
  /** Called with the promo token once the link parses as one of this site's promo links. */
  onClaimPromo: (token: string) => void;
  /** Opens the Polar checkout in a new tab. */
  onPaidUnlock: () => void;
  /** True while the checkout request is in flight. */
  paidPending: boolean;
  /** Checkout start failure to show under the paid button, if any. */
  paidError: string;
  /** True once the checkout tab has been opened. */
  paidOpened: boolean;
  /** Re-reads the allowance after payment; true when the account can now make calendars. */
  onCheckPaid: () => Promise<boolean>;
}) {
  const { w } = useWords();
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");

  async function confirmPaid() {
    if (checking) return;
    setChecking(true); setCheckError("");
    const ok = await onCheckPaid();
    setChecking(false);
    if (!ok) setCheckError(w("還沒看到付款紀錄，請稍等幾秒再試一次。", "We don’t see the payment yet. Please wait a few seconds and try again."));
  }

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

  return <GiftDialog title={w("解鎖更多日曆", "More Christmas surprises?")} variant="unlock" onClose={() => { if (!wechat || (!paidPending && !checking)) onClose(); }} dismissOutside>
    <p className={`v15-editor-line ${styles.unlockCentered}`}>{w("免費額度已用完",
      "You’ve used up your free calendars")}</p>
    {billingEnabled && <div className={styles.unlockPaid}>
      <p className={styles.unlockPaidTitle}>{w("無限日曆", "Unlimited calendars")}</p>
      <p className={`v15-editor-line ${styles.unlockCentered}`}>{w("一次付款，想做多少聖誕驚喜日曆都可以！", "Make as many calendar surprises as you like with a one-time payment!")}</p>
      {paidOpened ? <>
        <p className="v15-editor-line">{wechat ? w("請確認微信付款結果", "Check your WeChat payment") : w("已在新分頁開啟結帳。付款完成後，回到這裡點「我已付費」。", "Checkout is open in a new tab. After paying, come back here and tap “I’ve paid”.")}</p>
        <StitchedButton standalone className={styles.paidButton} disabled={checking || paidPending} onClick={() => void confirmPaid()}>
          {checking ? w("確認中…", "Checking…") : w("我已付費，繼續製作", "I’ve paid — continue")}
        </StitchedButton>
        <p className={styles.unlockMessage} data-unlock-message="paid-check"
          role="status">{checkError}</p>
      </> : <>
        <StitchedButton standalone className={styles.paidButton} disabled={paidPending} onClick={onPaidUnlock}>
          {wechat ? w("微信支付 ¥9.90", "WeChat Pay ¥9.90") : w("NT$88 解鎖", "Unlock for US$2.99")}
        </StitchedButton>
        <p className={styles.unlockMessage} data-unlock-message="paid-start"
          role="alert">{paidError}</p>
      </>}
    </div>}
    {billingEnabled && <hr className={styles.unlockDivider} />}
    <form className={styles.claim} onSubmit={submit}>
      <label htmlFor="unlock-link">{w("有優惠連結嗎？", "Have a promo link?")}</label>
      <div className={styles.claimRow}>
        <input id="unlock-link" value={link} onChange={event => { setLink(event.target.value); setError(""); }}
          placeholder={w("貼上連結", "Paste link")} autoCapitalize="none" inputMode="url" />
        <button type="submit">{w("解鎖", "Unlock")}</button>
      </div>
      <p className={styles.unlockMessage} data-unlock-message="promo"
        role="alert">{error}</p>
    </form>
    <div className={styles.unlockLater}><button type="button" className={styles.unlockBack} onClick={onClose}>{w("‹ 稍後再說", "‹ Maybe later")}</button></div>
    {billingEnabled && <p className={styles.unlockFinePrint}>{w("付款後 3 天內可全額退款。",
      "Full refunds within 3 days of payment.")}<br />{w("退款後，付款後建立的日曆會被停用。",
      "Calendars made after payment are disabled if refunded.")}</p>}
  </GiftDialog>;
}
