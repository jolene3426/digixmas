"use client";

import { useRef, useState, type FormEvent } from "react";
import { withPreviewLanguage } from "@/lib/preview-language";
import { useWords } from "./controls";
import GiftDialog from "./gift-dialog";
import StitchedButton from "./stitched-button";
import { WorkshopBackdrop } from "./gift-workshop";
import "./sender-share.css";

import BackAction from "./back-action";

function DisplayTitle({ value }: { value: string }) {
  const { lang } = useWords();
  const mark = lang === "zh" && /[！？]$/u.test(value) ? value.slice(-1) : "";
  return mark ? <span className="sender-optical">{value.slice(0, -1)}<span>{mark}</span></span> : value;
}

const burstShapes = [
  <path key="snow" d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 4l3 3 3-3M9 20l3-3 3 3M4 11l4-1-1-4M20 13l-4 1 1 4M4 13l4 1-1 4M20 11l-4-1 1-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  <path key="ribbon" d="M5 2C21 1 20 11 10 10S2 19 19 22" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />,
  <path key="star" d="M12 1l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="currentColor" />,
  <circle key="dot" cx="12" cy="12" r="6" fill="currentColor" />,
  <rect key="strip" x="7" y="3" width="9" height="18" rx="2" fill="currentColor" />,
];
const burstPattern = [0, 1, 2, 3, 4, 1, 3, 4, 0, 2, 4, 3];

export function WrapConfirmation({ onCancel, onConfirm, onBack, sending, wrapped, error, onUnlock, unlockPending, unlockError }: {
  onCancel: () => void; onConfirm: () => void; onBack: () => void; sending: boolean; wrapped: boolean; error: string;
  /** 免費額度用完時才傳：點了就去 Polar 結帳解鎖無限日曆。 */
  onUnlock?: () => void; unlockPending?: boolean; unlockError?: string;
}) {
  const { w } = useWords();
  return <GiftDialog title={<DisplayTitle value={w("準備好了嗎？", "Ready to wrap?")} />} variant="wrap"
    onClose={onCancel} closeDisabled={sending}>
    <p className="wrap-warning">{w("打包好就不能修改囉～", "Once your calendar is wrapped,\nyou can’t make any changes")}</p>
    {error && <p role="alert">{error}</p>}
    <div className="wrap-action" data-wrapped={wrapped} aria-busy={sending}>
      <StitchedButton standalone disabled={sending} onClick={onConfirm}>
        <span className="wrap-submit-label">
          <span aria-hidden="true">{error ? w("重試送出", "Try again") : w("確認打包", "Confirm & wrap")}</span>
          <span aria-hidden="true"><i className="wrap-spinner" />{w("打包中…", "Wrapping…")}</span>
          <span className="wrap-submit-current" aria-live="polite">
            {sending
              ? <><i className="wrap-spinner" aria-hidden="true" />{w("打包中…", "Wrapping…")}</>
              : error ? w("重試送出", "Try again") : w("確認打包", "Confirm & wrap")}
          </span>
        </span>
      </StitchedButton>
      {wrapped && <span className="wrap-burst" aria-hidden="true">
        {Array.from({ length: 24 }, (_, index) => <svg viewBox="0 0 24 24" key={index} style={{
          "--angle": `${182 + index * 7.6}deg`, "--distance": `${48 + (index * 29) % 84}px`,
          "--particle": ["#a12f2b", "#ddb45b", "#8eadc3"][index % 3],
        } as React.CSSProperties}>{burstShapes[burstPattern[index % burstPattern.length]]}</svg>)}
      </span>}
    </div>
    {onUnlock && <>
      <p className="wrap-warning">{w("付一次即可無限建立日曆（台灣 NT$88，其他地區 US$2.99，實際金額由 Polar 依地區決定）。", "Pay once for unlimited calendars (NT$88 in Taiwan, US$2.99 elsewhere — Polar sets the price by region).")}</p>
      {unlockError && <p role="alert">{unlockError}</p>}
      <div className="wrap-action">
        <StitchedButton standalone disabled={sending || unlockPending} onClick={onUnlock}>
          {w("解鎖無限日曆", "Unlock unlimited calendars")}
        </StitchedButton>
      </div>
    </>}
    <BackAction label={error ? w("返回修改", "Back to edit") : w("我再看一下", "One last look")} disabled={sending} onClick={error ? onBack : onCancel} />
  </GiftDialog>;
}

export function ShareCalendar({ url, onBack, fromSent }: { url: string; fromSent?: boolean; onBack: () => void }) {
  const { lang, w } = useWords();
  const shareUrl = withPreviewLanguage(url, lang);
  const link = useRef<HTMLInputElement>(null);
  const copying = useRef(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const sendingNote = useRef(false);
  const requestId = useRef<string | null>(null);
  const [noteState, setNoteState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [canSend, setCanSend] = useState(false);

  async function sendNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sendingNote.current || noteState === "saved") return;
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    sendingNote.current = true;
    setNoteState("saving");
    try {
      requestId.current ??= crypto.randomUUID();
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, requestId: requestId.current }),
      });
      if (!response.ok) throw new Error("feedback save failed");
      setNoteState("saved");
    } catch {
      setNoteState("failed");
    } finally {
      sendingNote.current = false;
    }
  }
  const [hasCopied, setHasCopied] = useState(false);
  const copyLabel = w("複製連結", "Copy link");
  const copiedLabel = w("快去發給你朋友！", "Send it to your friend!");
  async function copy() {
    if (copying.current) return;
    copying.current = true;
    try {
      // Start both operations inside the tap, before awaiting clipboard permissions.
      const clipboard = navigator.clipboard?.writeText(shareUrl);
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const data = { url: shareUrl };
      const sharing = (async () => {
        if (ios && navigator.share && (!navigator.canShare || navigator.canShare(data))) {
          await navigator.share(data);
        }
      })().catch(() => undefined);
      if (!clipboard) throw new Error("Clipboard unavailable");
      await clipboard;
      setCopied(true);
      setHasCopied(true);
      setCopyError(false);
      await sharing;
    } catch {
      setCopied(false);
      link.current?.focus();
      link.current?.select();
      setCopyError(true);
    } finally {
      copying.current = false;
    }
  }

  return <section className="gift-workshop sender-share">
    <WorkshopBackdrop decorations={false} />
    <div className="v15-scroll sender-share-scroll">
      <header>
        <h1><DisplayTitle value={w("驚喜完成囉！", "Sweeet!")} /></h1>
        <p>{w("快去分享吧", "Your surprise is ready to share")}</p>
      </header>
      <div className="share-link-group">
        <label htmlFor="share-url">{w("收件人連結", "Recipient link")}</label>
        <input ref={link} id="share-url" readOnly value={shareUrl} onFocus={event => event.target.select()} />
        <StitchedButton standalone onClick={() => void copy()}>
          <span className="share-copy-label">
            <span aria-hidden="true">{copyLabel}</span><span aria-hidden="true">{copiedLabel}</span>
            <span className="share-copy-current" aria-live="polite">{copied ? copiedLabel : copyLabel}</span>
          </span>
        </StitchedButton>
        {copyError && <p role="alert">{w("請手動複製已選取的連結。", "Copy the selected link manually.")}</p>}
        <BackAction label={w("回到我的工作坊", "Back to my workshop")} onClick={onBack} />
      </div>
      {hasCopied && <section className="share-coffee" aria-labelledby="coffee-prompt">
        <p id="coffee-prompt">{w("喜歡這次製作的小驚喜嗎？", "Enjoyed making your surprise?")}</p>
        <a className="secondary share-coffee-button" href="https://ko-fi.com/digixmas" target="_blank" rel="noreferrer">{w("請我們喝杯咖啡！", "Buy us a coffee!")}</a>
      </section>}
      {!fromSent && <section className="share-feedback" aria-labelledby="share-note-title">
        <h2 id="share-note-title">{w("留言給開發者", "Leave us a note")}</h2>
        <p>{w("給我們一點建議，或打聲招呼！", "A suggestion or just a hello")}</p>
        <form onSubmit={sendNote} onInput={event => {
          const fields = new FormData(event.currentTarget);
          setCanSend(["name", "role", "note"].every(key => String(fields.get(key) ?? "").trim()));
          requestId.current = null;
          if (noteState === "failed") setNoteState("idle");
        }}>
        <fieldset disabled={noteState === "saving" || noteState === "saved"}>
          <label>{w("名字", "Name")} *<input name="name" maxLength={80} required /></label>
          <label>{w("你是…", "I am…")} *
            <select name="role" defaultValue="" required>
              <option value="">{w("請選擇", "Select an option")}</option>
              <option value="sender">{w("做禮物的", "Gift maker")}</option>
              <option value="receiver">{w("收禮物的", "Gift receiver")}</option>
              <option value="both">{w("兩個都有", "Both")}</option>
            </select>
          </label>
          <label>{w("留言", "Note")} *<textarea name="note" maxLength={2000} required /></label>
          <StitchedButton standalone type="submit" disabled={!canSend || noteState === "saving" || noteState === "saved"}>{w("送出", "Send it")}</StitchedButton>
        </fieldset>
        </form>
        {noteState === "saved" && <p className="share-note-availability" role="status">{w("謝謝你！", "Thank you!")}</p>}
        {noteState === "failed" && <p className="share-note-availability" role="alert">{w("留言未能送出，請再試一次。", "Could not send your note. Please try again.")}</p>}
      </section>}
    </div>
  </section>;
}
