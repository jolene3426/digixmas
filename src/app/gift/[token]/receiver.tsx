"use client";

import { useEffect, useRef, useState } from "react";
import { signIn, signOut } from "next-auth/react";
import type { ReceiverView } from "@/storage/types";
import type { DisplayEnvironment } from "@/lib/display-environment";
import { GiftArt, type Gift } from "../../studio/gifts";
import { Controls } from "../../studio/controls";
import CalendarReminder from "../../demo-gift/[id]/calendar-reminder";
import { remainingReminderDays } from "@/lib/calendar-reminder";
import ReceiverTree from "./receiver-tree";
import { recipientCalendar, type UnifiedRecipient } from "./unified-recipient";

/** Early connectivity screen; artwork and reminder controls remain unfinished. */
export default function GiftReceiver({ token, calendarId, environment }: { token?: string; calendarId?: string; environment: DisplayEnvironment }) {
  const [calendar, setCalendar] = useState<ReceiverView | null>(null);
  const [message, setMessage] = useState("載入中…");
  const [login, setLogin] = useState(false);
  const [switchAccount, setSwitchAccount] = useState(false);
  const [senderPreview, setSenderPreview] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [tree, setTree] = useState(false);
  const [sharePreview, setSharePreview] = useState(false);
  const giftRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [calendarOptions, setCalendarOptions] = useState(false);
  const [needsName, setNeedsName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [claimCalendarId, setClaimCalendarId] = useState<string | null>(null);
  const [emailConsent, setEmailConsent] = useState<boolean | null>(null);
  const [consentDialog, setConsentDialog] = useState(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    let active = true;
    async function bind() {
      try {
        let id = calendarId;
        const inviteToken = token ?? calendarId;
        if (inviteToken) {
          const invite = await fetch("/api/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ linkToken: inviteToken, timezone: zone() }) });
          if (invite.status === 401) { if (active) { setLogin(true); setMessage("請先使用 Google 登入。首次登入的收件者帳號會綁定這份禮物。"); } return; }
          const found = await invite.json();
          if (found.error === "not-bound") { if (active) setSwitchAccount(true); throw new Error("Oh no！這份禮物已經綁定其他帳號，請使用原本的 Google 帳號登入。"); }
          if (!invite.ok) throw new Error("這個連結無法使用。");
          id = found.calendarId;
          if (!id) throw new Error("這個連結無法使用。");
          if (found.action === "preview") { if (active) { setSenderPreview(true); setMessage("這是寄件者帳號。請切換到收件者的 Google 帳號，再領取禮物。"); } return; }
          if (found.action === "claim") { if (active) { setClaimCalendarId(id); setMessage("這份禮物還沒有人領取。按下「領取禮物」後，會永久綁定到目前的 Google 帳號。"); } return; }
          if (found.action !== "enter") throw new Error("連結服務暫時無法確認帳號狀態，請稍後再試。");
        }
        if (!id) throw new Error("無法開啟這份禮物。");
        const profileResponse = await fetch("/api/profile");
        if (profileResponse.status === 401) { if (active) { setLogin(true); setMessage("請先使用 Google 登入。首次登入的收件者帳號會綁定這份禮物。"); } return; }
        if (!profileResponse.ok) throw new Error("無法讀取帳號資料，請稍後再試。");
        const profile = await profileResponse.json();
        if (!profile.name) { if (active) { setNeedsName(true); setMessage("請填寫你的名字，繼續開啟禮物。"); } return; }
        const response = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: id, timezone: zone() }) });
        if (response.status === 401) { if (active) { setLogin(true); setMessage("請使用原本的 Google 帳號登入。"); } return; }
        if (response.status === 403) { if (active) setSwitchAccount(true); throw new Error("Oh no！這份禮物已經綁定其他帳號，請使用原本的 Google 帳號登入。"); }
        if (!response.ok) throw new Error("無法開啟這份禮物。");
        const result: UnifiedRecipient = await response.json();
        if (active) {
          if (result.action === "preview") { setSenderPreview(true); setMessage("寄件者開啟連結不會佔用收件者名額，請返回工作台查看日曆。"); }
          else { setCalendar(recipientCalendar(id, result, zone())); setEmailConsent(result.settings?.email_consent ?? false); setMessage(""); }
        }
      } catch (error) { if (active) setMessage(error instanceof Error ? error.message : "無法開啟這份禮物。"); }
    }
    void bind();
    return () => { active = false; };
  }, [token, calendarId, profileAttempt]);

  async function changeConsent(consent: boolean) {
    if (!calendar) return;
    const response = await fetch("/api/gift/recipient", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, emailConsent: consent, timezone: zone() }) }).catch(() => null);
    if (!response?.ok) { setMessage("無法儲存提醒設定，請再試一次。"); return; }
    setEmailConsent(consent); setConsentDialog(false); setMessage("");
  }

  async function saveName() {
    const name = nameInput.trim();
    if (!name) { setMessage("請填寫你的名字。"); return; }
    const response = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).catch(() => null);
    if (!response?.ok) { setMessage("無法儲存名字，請再試一次。"); return; }
    setNeedsName(false);
    if (claimCalendarId) { setMessage("載入中…"); await claimGift(); return; }
    setMessage("載入中…"); setProfileAttempt(value => value + 1);
  }

  async function claimGift() {
    if (!claimCalendarId || busy) return;
    setBusy(true); setMessage("正在領取禮物…");
    try {
      const profileResponse = await fetch("/api/profile");
      if (profileResponse.status === 401) { setLogin(true); setMessage("請先使用 Google 登入。"); return; }
      if (!profileResponse.ok) throw new Error("無法讀取帳號資料，請稍後再試。");
      const profile = await profileResponse.json();
      if (!profile.name) { setNeedsName(true); setMessage("請先填寫你的名字，再領取禮物。"); return; }
      const response = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: claimCalendarId, timezone: zone() }) });
      if (response.status === 403) { setSwitchAccount(true); throw new Error("這份禮物已綁定其他帳號，請使用原本的 Google 帳號登入。"); }
      if (!response.ok) throw new Error("無法領取這份禮物，請稍後再試。");
      const result: UnifiedRecipient = await response.json();
      if (result.action === "preview") { setSenderPreview(true); setMessage("寄件者不能領取自己送出的禮物，請切換到收件者的 Google 帳號。"); return; }
      setCalendar(recipientCalendar(claimCalendarId, result, zone())); setEmailConsent(result.settings?.email_consent ?? false);
      setClaimCalendarId(null); setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "無法領取這份禮物。"); }
    finally { setBusy(false); }
  }

  async function progress(id: number, action: "opened" | "hanging") {
    if (!calendar || busy) return;
    if (action === "opened") setMediaUrl("");
    setBusy(true);
    try {
      const response = await fetch("/api/gift/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, day: id, action: action === "hanging" ? "hang" : "open", timezone: zone() }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error("無法儲存進度，請再試一次。");
      const refreshed = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, timezone: zone() }) });
      if (!refreshed.ok) throw new Error("無法讀取最新進度，請再試一次。");
      setCalendar(recipientCalendar(calendar.id, await refreshed.json(), zone()));
      if (action === "opened") setSelected(id);
      setMessage("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "無法儲存進度。"); }
    finally { setBusy(false); }
  }

  function goToTree() {
    const source = giftRef.current;
    if (!source || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !source.animate) { setTree(true); return; }
    const rect = source.getBoundingClientRect();
    const clone = source.cloneNode(true) as HTMLElement;
    Object.assign(clone.style, { position: "fixed", left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, zIndex: "1000", pointerEvents: "none", margin: "0" });
    document.body.append(clone); source.style.visibility = "hidden";
    const animation = clone.animate([{ transform: "translate(0,0) scale(1)" }, { transform: `translate(${window.innerWidth / 2 - (rect.left + rect.width / 2)}px,${window.innerHeight * 5 / 6 - (rect.top + rect.height / 2)}px) scale(.22)` }], { duration: 650, easing: "ease-in-out" });
    animation.onfinish = () => { clone.remove(); source.style.visibility = ""; setTree(true); };
    animation.oncancel = () => { clone.remove(); source.style.visibility = ""; };
  }

  function downloadShareImage() {
    const canvas = document.createElement("canvas");
    canvas.width = 1080; canvas.height = 1080;
    const context = canvas.getContext("2d");
    if (!context) { setMessage("無法產生分享圖片，請稍後再試。"); return; }
    context.fillStyle = "#f8f6ef"; context.fillRect(0, 0, 1080, 1080);
    context.textAlign = "center"; context.fillStyle = "#253f31";
    context.font = "bold 76px sans-serif"; context.fillText("DigiXmas", 540, 240);
    if (tree && calendar) {
      context.beginPath(); context.moveTo(540, 300); context.lineTo(335, 620); context.lineTo(745, 620); context.closePath(); context.fill();
      const positions = [[540, 385], [475, 465], [605, 465], [425, 550], [500, 550], [580, 550], [655, 550]];
      [...calendar.slots].sort((a, b) => a.date.localeCompare(b.date)).forEach((item, index) => {
        const [x, y] = positions[index];
        context.beginPath(); context.arc(x, y, 20, 0, Math.PI * 2);
        context.fillStyle = item.progress.hangingAt ? "#e8c97e" : "#253f31"; context.fill();
        context.strokeStyle = "#e8c97e"; context.lineWidth = 3; context.stroke();
      });
    } else { context.font = "180px sans-serif"; context.fillText("🎁", 540, 550); }
    context.fillStyle = "#253f31";
    context.font = "48px sans-serif";
    context.fillText(tree ? `已掛上 ${calendar?.slots.filter(item => item.progress.hangingAt).length ?? 0} / 7 份禮物` : `${slot?.date ?? ""} 的禮物`, 540, 710);
    const link = document.createElement("a");
    link.download = "digixmas-share.png"; link.href = canvas.toDataURL("image/png"); link.click();
  }

  const slot = calendar?.slots.find(item => item.id === selected);
  const firstOpenedAt = calendar?.slots.map(item => item.progress.openedAt).filter((date): date is string => !!date).sort()[0] ?? null;
  const content = slot?.content;
  const needsMedia = !!(content?.image || content?.audio);
  useEffect(() => {
    if (!calendar?.id || selected === null || !needsMedia) return;
    let active = true;
    fetch(`/api/gift/media/access?code=${encodeURIComponent(calendar.id)}&day=${selected}`)
      .then(async response => { if (!response.ok) throw new Error("媒體暫時無法讀取，請稍後再試。"); return response.json(); })
      .then(result => { if (active) setMediaUrl(result.url); })
      .catch(error => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [calendar?.id, selected, needsMedia]);
  const gift: Gift | null = content?.kind ? { type: content.kind, text: content.note, signature: content.signature, caption: content.caption, frame: content.frame, dough: content.dough, photo: content.image ? mediaUrl : undefined, audio: content.audio ? mediaUrl : undefined } : null;

  return <Controls><main className="studio"><div className="studio-inner">{environment !== "production" && <p className="demo-label">測試環境 · 請僅使用假資料</p>}<div className="prototype-screen"><header className="proto-header"><h1>{calendar ? `給 ${calendar.recipientName} 的禮物` : "DigiXmas"}</h1></header><div className="proto-content">
    {message && <p role="status">{message}</p>}
    {login && <button onClick={() => void signIn("google", { redirectTo: window.location.href }, { prompt: "select_account" })}>使用 Google 登入</button>}
    {needsName && <div><label htmlFor="receiver-name">你的名字</label><input id="receiver-name" maxLength={80} value={nameInput} onChange={event=>setNameInput(event.target.value)}/><button onClick={() => void saveName()}>儲存名字並繼續</button></div>}
    {switchAccount && <button onClick={() => void signOut({ redirectTo: window.location.href })}>切換 Google 帳號</button>}
    {senderPreview && <><button onClick={() => void signOut({ redirectTo: window.location.href })}>切換到收件者帳號領取</button><a href="/studio">返回工作台</a></>}
    {claimCalendarId && <button disabled={busy} onClick={() => void claimGift()}>領取禮物</button>}
    {calendar && !slot && <><a href="/studio">返回工作台</a><p>點選已到日期的禮物。</p><div className="grid-preview">{calendar.slots.map(item => <button key={item.id} className={item.content ? "gift-available" : "gift-locked"} disabled={busy} onClick={() => item.content ? (item.progress.openedAt ? (setMediaUrl(""), setSelected(item.id)) : void progress(item.id, "opened")) : setMessage("還沒到開禮物的日期。")}><time dateTime={item.date} aria-label={item.date}>{item.date.slice(5).replace("-", "/")}</time><br/>{item.progress.hangingAt ? "已掛上" : item.progress.openedAt ? "已打開" : item.content ? "可開啟" : "尚未解鎖"}</button>)}</div>{calendar.slots.every(item => !item.content) && <><label><input type="checkbox" checked={calendarOptions} onChange={event => setCalendarOptions(event.target.checked)}/> 顯示行事曆提醒選項</label>{calendarOptions && <CalendarReminder calendarId={calendar.id}/>}</>}<label><input type="checkbox" checked={emailConsent === true} disabled={emailConsent === null} onChange={event => event.target.checked ? setConsentDialog(true) : void changeConsent(false)}/> 電子郵件提醒</label><p>目前只記錄選擇，提醒信尚未啟用；行事曆邀請需自行確認。</p>{consentDialog && <div className="overlay"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="consent-title"><button className="secondary" aria-label="關閉提醒說明" onClick={() => setConsentDialog(false)}>✕</button><h2 id="consent-title">電子郵件提醒</h2><p>我們會在可以開禮物的當天，以及忘記開禮物時的隔天用郵件提醒，寄到登入的 Google 信箱。你可以隨時取消。</p><p>目前只記錄你的選擇，尚不會寄信。</p><button onClick={() => void changeConsent(true)}>確認</button><button className="secondary" onClick={() => setConsentDialog(false)}>取消</button></section></div>}</>}
    {slot && gift && !tree && <><h2>{slot.date} 的禮物</h2>{slot.label && <p>{slot.label}</p>}{content?.title && <h3>{content.title}</h3>}<div ref={giftRef}><GiftArt gift={gift}/></div><button className="secondary" onClick={() => setSharePreview(true)}>分享</button><button onClick={goToTree}>前往聖誕樹</button>{firstOpenedAt && remainingReminderDays(new Date(firstOpenedAt), zone()).length > 0 && <CalendarReminder calendarId={calendar?.id} openedAt={firstOpenedAt}/>}<button className="secondary" onClick={() => setSelected(null)}>返回日曆</button></>}
    {calendar && slot && tree && <ReceiverTree calendar={calendar} selected={slot.id} busy={busy} onHang={() => void progress(slot.id, "hanging")} onBack={() => { setTree(false); setSelected(null); }} onShare={() => setSharePreview(true)}/>}
    {sharePreview && <div className="overlay"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="share-title"><h2 id="share-title">Share your joy</h2><p>{tree ? `🎄 已掛上 ${calendar?.slots.filter(item => item.progress.hangingAt).length ?? 0} / 7 份禮物` : `🎁 ${slot?.date ?? ""} 的禮物`}</p><strong>DigiXmas</strong><p>可下載分享圖片，再自行分享到社群；圖片不包含禮物內容。</p><button onClick={downloadShareImage}>下載分享圖</button><button className="secondary" onClick={() => setSharePreview(false)}>關閉</button></section></div>}
  </div></div></div></main></Controls>;
}
