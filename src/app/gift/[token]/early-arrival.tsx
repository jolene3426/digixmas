"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useWords } from "../../studio/controls";
import { appleReminderIcs } from "@/lib/calendar-reminder";
import CountdownOptions from "../../studio/countdown-options";
import StitchedButton from "../../studio/stitched-button";
import GiftDialog from "../../studio/gift-dialog";
import "./early-arrival.css";

export default function EarlyArrival({ start, onChoose, busy, days, emailConsent, onEmail, notice, giftLink }: {
  start: string; onChoose?: (early: boolean) => Promise<void>; busy: boolean;
  days: number; emailConsent: boolean; onEmail: (enabled: boolean) => Promise<string | undefined>; notice: string; giftLink?: string | null;
}) {
  const router = useRouter();
  const { w, lang } = useWords();
  const [choice, setChoice] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [exported, setExported] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const eventId = useRef<string | null>(null);
  function exportCalendar() {
    try {
      eventId.current ??= crypto.randomUUID();
      const event = appleReminderIcs(eventId.current, new Date(), giftLink, start, lang);
      const href = URL.createObjectURL(new Blob([event], { type: "text/calendar;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = href;
      link.download = "digixmas-reminder.ics";
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 60000);
      setExported(true);
      setExportError(false);
    } catch { setExportError(true); }
  }
  if (onChoose) return <main className="gift-workshop r04-early r04-choice" lang={lang === "zh" ? "zh-Hant" : "en"}>
    <div className="v15-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    <header><h1 className="r04-choice-title">{w("這是你的倒數禮物，\n是否選擇現在開啟？", "This is your countdown gift.\nStart opening it now?")}</h1></header>
    <CountdownOptions recipient value={choice} onChange={setChoice} disabled={busy} />
    <p>{w("選擇後就不能更改囉！", "You won’t be able to change this later.")}</p>
    {notice && <p role="alert">{notice}</p>}
    <div className="studio r04-action"><StitchedButton standalone disabled={choice === null || busy} onClick={() => {
      if (choice !== null) void onChoose(choice);
    }}>{w("確認選擇", "Confirm")}</StitchedButton></div>
  </main>;
  return <><main className="gift-workshop r04-early" lang={lang === "zh" ? "zh-Hant" : "en"}>
    <div className="v15-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    <a className="r04-back" href="/studio"><span aria-hidden="true">‹</span>{w("回到我的工作坊", "Back to my workshop")}</a>
    <header>
      <h1>{lang === "zh" ? <>Oops 來早了<br />倒數日曆還不能開</> : "Ooh, you're early!"}</h1>
      <p>{w(`你的禮物還有${days}天才能開啟`, `${days} ${days === 1 ? "day" : "days"} until you can open your first gift`)}</p>
    </header>
    <div className="r04-mail-stage">
      <div className="r04-mail">
        {/* The exported layers share a crop and must stay registered. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/v14/receiver-mailbox-0.webp" alt={w("薑餅郵筒", "Gingerbread mailbox")} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/v14/receiver-mailbox-1.png" alt="" />
      </div>
    </div>
    <section className="r04-reminders">
      <h2>{w("怕忘記嗎？讓我們提醒你", "Need a reminder?")}</h2>
      <div>
        <button type="button" aria-pressed={emailConsent} disabled={saving} onClick={async () => {
          setSaving(true);
          try {
            const confirmationEmail = await onEmail(!emailConsent);
            if (confirmationEmail === "sent" || confirmationEmail === "unknown") setConfirmationOpen(true);
          } finally { setSaving(false); }
        }}><span aria-hidden="true">{emailConsent && <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m3 8 3.2 3.2L13 4.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>{w("發郵件提醒我", "Email reminder")}</button>
        <button type="button" aria-pressed={exported} onClick={exportCalendar}>
          <span aria-hidden="true">{exported && <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m3 8 3.2 3.2L13 4.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}</span>{w("在行事曆上提醒我", "Add to calendar")}
        </button>
      </div>
      {(notice || exportError) && <p role="alert">{notice || w("無法建立行事曆檔案。", "Could not create the calendar file.")}</p>}
    </section>
    <div className="studio r04-create"><StitchedButton standalone onClick={() => router.push("/studio?create=1")}>
      {w("我也要製作驚喜！", "I want to make one too!")}
    </StitchedButton></div>
  </main>
  {confirmationOpen && <div className="studio" data-lang={lang}>
    <GiftDialog title={w("確認信寄出囉", "Confirmation sent")} variant="reminder-confirmation" onClose={() => setConfirmationOpen(false)} dismissOutside>
      <p className="v15-editor-line">{w("我們已經寄出確認信，請檢查你的信箱；也可能在「推廣」或垃圾郵件裡。", "We’ve sent a confirmation email. Please check your inbox — it may be in Promotions or Spam.")}</p>
      <StitchedButton standalone onClick={() => setConfirmationOpen(false)}>{w("知道了", "Got it")}</StitchedButton>
    </GiftDialog>
  </div>}
  </>;
}
