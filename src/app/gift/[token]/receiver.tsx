"use client";

import { useEffect, useRef, useState } from "react";
import { signIn, signOut } from "next-auth/react";
import { toCanvas } from "html-to-image";
import { encodeQr } from "@/share/qr-encode";
import type { ReceiverView } from "@/storage/types";
import type { DisplayEnvironment } from "@/lib/display-environment";
import type { Gift } from "../../studio/gifts";
import { Controls, useWords } from "../../studio/controls";
import CalendarReminder from "../../demo-gift/[id]/calendar-reminder";
import { remainingReminderDays } from "@/lib/calendar-reminder";
import EarlyArrival from "./early-arrival";
import { daysUntilFirstGift } from "@/lib/early-arrival";
import ClaimLanding from "./claim-landing";
import ReceiverTree from "./receiver-tree";
import InteractiveGift from "./interactive-gift";
import { recipientCalendar, type UnifiedRecipient } from "./unified-recipient";

const messages: Record<string, string> = {
  "載入中…": "Loading…", "請先使用 Google 登入。按下領取禮物後才會永久綁定帳號。": "Sign in with Google. Your account is permanently linked only when you claim the gift.",
  "Oh no！這份禮物已經綁定其他帳號，請使用原本的 Google 帳號登入。": "Oh no! This gift is linked to another account. Sign in with the original Google account.",
  "這個連結無法使用。": "This link cannot be used.", "這是寄件者帳號。請切換到收件者的 Google 帳號，再領取禮物。": "This is the sender’s account. Switch to the recipient’s Google account to claim the gift.",
  "這份禮物還沒有人領取。按下「領取禮物」後，會永久綁定到目前的 Google 帳號。": "This gift has not been claimed. Claiming it permanently links it to the current Google account.",
  "連結服務暫時無法確認帳號狀態，請稍後再試。": "We cannot confirm the account status right now. Please try again later.",
  "無法開啟這份禮物。": "Could not open this gift.", "無法讀取帳號資料，請稍後再試。": "Could not load account details. Please try again later.",
  "請填寫你的名字，繼續開啟禮物。": "Enter your name to continue.", "請使用原本的 Google 帳號登入。": "Sign in with the original Google account.",
  "寄件者開啟連結不會佔用收件者名額，請返回工作台查看日曆。": "Opening the link as the sender does not claim it. Return to the workshop to view the calendar.",
  "無法儲存提醒設定，請再試一次。": "Could not save reminder settings. Please try again.", "請填寫你的名字。": "Please enter your name.",
  "無法儲存名字，請再試一次。": "Could not save your name. Please try again.", "正在領取禮物…": "Claiming the gift…", "請先使用 Google 登入。": "Please sign in with Google first.",
  "請先填寫你的名字，再領取禮物。": "Enter your name before claiming the gift.", "這份禮物已綁定其他帳號，請使用原本的 Google 帳號登入。": "This gift is linked to another account. Sign in with the original Google account.",
  "無法領取這份禮物，請稍後再試。": "Could not claim this gift. Please try again later.", "寄件者不能領取自己送出的禮物，請切換到收件者的 Google 帳號。": "The sender cannot claim their own gift. Switch to the recipient’s Google account.",
  "無法領取這份禮物。": "Could not claim this gift.", "無法儲存進度，請再試一次。": "Could not save your progress. Please try again.", "無法讀取最新進度，請再試一次。": "Could not load the latest progress. Please try again.",
  "無法儲存進度。": "Could not save your progress.", "無法產生分享圖片，請稍後再試。": "Could not create the share image. Please try again later.", "媒體暫時無法讀取，請稍後再試。": "Media is temporarily unavailable. Please try again later.", "還沒到開禮物的日期。": "It is not time to open this gift yet."
};
type Props = { sender?: string | null; token?: string; calendarId?: string; environment: DisplayEnvironment };
export default function GiftReceiver(props: Props) {
  return <Controls workshopIcons={Boolean(props.token)}><GiftReceiverContent {...props}/></Controls>;
}
function GiftReceiverContent({ token, calendarId, environment, sender }: Props) {
  const { w, lang } = useWords();
  const text = (message: string) => w(message, messages[message] ?? "Something went wrong. Please try again.");
  const [calendar, setCalendar] = useState<ReceiverView | null>(null);
  const [message, setMessage] = useState("載入中…");
  const [login, setLogin] = useState(false);
  const [switchAccount, setSwitchAccount] = useState(false);
  const [senderPreview, setSenderPreview] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [tree, setTree] = useState(false);
  const [sharePreview, setSharePreview] = useState(false);
  const giftRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const [shareImage, setShareImage] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [calendarOptions, setCalendarOptions] = useState(false);
  const [needsName, setNeedsName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [claimCalendarId, setClaimCalendarId] = useState<string | null>(null);
  const [accountEmail, setAccountEmail] = useState("");
  const [senderName, setSenderName] = useState("");
  const [calendarUrl, setCalendarUrl] = useState<string | null>(null);
  const [previewTestDate, setPreviewTestDate] = useState<string | null>(null);
  const [emailConsent, setEmailConsent] = useState<boolean | null>(null);
  const [consentDialog, setConsentDialog] = useState(false);
  const claimInFlight = useRef(false);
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
          if (invite.status === 401) { if (active) { setLogin(true); setMessage("請先使用 Google 登入。按下領取禮物後才會永久綁定帳號。"); } return; }
          const found = await invite.json();
          if (found.error === "not-bound") { if (active) setSwitchAccount(true); throw new Error("Oh no！這份禮物已經綁定其他帳號，請使用原本的 Google 帳號登入。"); }
          if (!invite.ok) throw new Error("這個連結無法使用。");
          if (active && typeof found.accountEmail === "string") setAccountEmail(found.accountEmail);
          id = found.calendarId;
          if (!id) throw new Error("這個連結無法使用。");
          if (found.action === "preview") { if (active) { setSenderPreview(true); setMessage("這是寄件者帳號。請切換到收件者的 Google 帳號，再領取禮物。"); } return; }
          if (found.action === "claim") {
            if (!found.accountEmail) throw new Error("無法讀取帳號資料，請稍後再試。");
            if (active) { setLogin(false); setClaimCalendarId(id); setMessage(""); }
            return;
          } else if (found.action !== "enter") {
            throw new Error("連結服務暫時無法確認帳號狀態，請稍後再試。");
          }
        }
        if (!id) throw new Error("無法開啟這份禮物。");
        const profileResponse = await fetch("/api/profile");
        if (profileResponse.status === 401) { if (active) { setLogin(true); setMessage("請先使用 Google 登入。按下領取禮物後才會永久綁定帳號。"); } return; }
        if (!profileResponse.ok) throw new Error("無法讀取帳號資料，請稍後再試。");
        const profile = await profileResponse.json();
        if (!profile.name) {
          const pending = sessionStorage.getItem("digixmas-pending-name");
          if (pending) {
            const saved = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: pending }) });
            if (!saved.ok) throw new Error("無法儲存名字，請再試一次。");
            profile.name = (await saved.json()).name;
          }
        }
        sessionStorage.removeItem("digixmas-pending-name");
        if (!profile.name) { if (active) { setNeedsName(true); setMessage("請填寫你的名字，繼續開啟禮物。"); } return; }
        const response = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: id, timezone: zone() }) });
        if (response.status === 401) { if (active) { setLogin(true); setMessage("請使用原本的 Google 帳號登入。"); } return; }
        if (response.status === 403) { if (active) setSwitchAccount(true); throw new Error("Oh no！這份禮物已經綁定其他帳號，請使用原本的 Google 帳號登入。"); }
        if (!response.ok) throw new Error("無法開啟這份禮物。");
        const result: UnifiedRecipient = await response.json();
        if (active) {
          if (result.action === "preview") { setSenderPreview(true); setMessage("寄件者開啟連結不會佔用收件者名額，請返回工作台查看日曆。"); }
          else { setCalendar(recipientCalendar(id, result, zone())); setSenderName(result.senderName ?? ""); setCalendarUrl(result.calendarUrl ?? null); setPreviewTestDate(result.previewTestDate ?? null); setEmailConsent(result.settings?.email_consent ?? false); setMessage(""); }
        }
      } catch (error) { if (active) setMessage(error instanceof Error && messages[error.message] ? error.message : "無法開啟這份禮物。"); }
    }
    void bind();
    return () => { active = false; };
  }, [token, calendarId, profileAttempt]);

  async function changeConsent(consent: boolean, early = false) {
    if (!calendar) return;
    const response = await fetch("/api/gift/recipient", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, emailConsent: consent, timezone: zone(), ...(early && consent ? { confirmationLanguage: lang } : {}) }) }).catch(() => null);
    if (!response?.ok) { setMessage("無法儲存提醒設定，請再試一次。"); return; }
    setEmailConsent(consent); setConsentDialog(false); setMessage("");
  }

  async function saveName() {
    const name = nameInput.trim();
    if (!name) { setMessage("請填寫你的名字。"); return; }
    const response = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) }).catch(() => null);
    if (!response?.ok) { setMessage("無法儲存名字，請再試一次。"); return; }
    setNeedsName(false);
    if (claimCalendarId) { setMessage(""); return; }
    setMessage("載入中…"); setProfileAttempt(value => value + 1);
  }

  async function claimGift() {
    if (!claimCalendarId || !accountEmail || claimInFlight.current || busy) return;
    claimInFlight.current = true;
    setBusy(true); setMessage("正在領取禮物…");
    try {
      const profileResponse = await fetch("/api/profile");
      if (profileResponse.status === 401) { setClaimCalendarId(null); setAccountEmail(""); setLogin(true); setMessage("請先使用 Google 登入。"); return; }
      if (!profileResponse.ok) throw new Error("無法讀取帳號資料，請稍後再試。");
      const profile = await profileResponse.json();
      if (!profile.name) {
        const pending = sessionStorage.getItem("digixmas-pending-name");
        if (pending) {
          const saved = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: pending }) });
          if (!saved.ok) throw new Error("無法儲存名字，請再試一次。");
          profile.name = (await saved.json()).name;
        }
      }
      sessionStorage.removeItem("digixmas-pending-name");
      if (!profile.name) { setNeedsName(true); setMessage("請先填寫你的名字，再領取禮物。"); return; }
      const response = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: claimCalendarId, timezone: zone(), expectedAccountEmail: accountEmail }) });
      if (response.status === 409) { setClaimCalendarId(null); setProfileAttempt(value => value + 1); return; }
      if (response.status === 403) { setSwitchAccount(true); throw new Error("這份禮物已綁定其他帳號，請使用原本的 Google 帳號登入。"); }
      if (!response.ok) throw new Error("無法領取這份禮物，請稍後再試。");
      const result: UnifiedRecipient = await response.json();
      if (result.action === "preview") { setSenderPreview(true); setMessage("寄件者不能領取自己送出的禮物，請切換到收件者的 Google 帳號。"); return; }
      setCalendar(recipientCalendar(claimCalendarId, result, zone())); setSenderName(result.senderName ?? ""); setPreviewTestDate(result.previewTestDate ?? null); setClaimCalendarId(null); setEmailConsent(result.settings?.email_consent ?? false);
      setClaimCalendarId(null); setMessage("");
    } catch (error) { setMessage(error instanceof Error && messages[error.message] ? error.message : "無法領取這份禮物。"); }
    finally { claimInFlight.current = false; setBusy(false); }
  }

  async function progress(id: number, action: "opened" | "hanging") {
    if (!calendar || busy) return;
    if (action === "opened") setMediaUrl("");
    setBusy(true);
    try {
      const response = await fetch("/api/gift/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, day: id, action: action === "hanging" ? "hang" : "open", timezone: zone(), ...(action === "opened" && token && new URLSearchParams(window.location.search).get("from") === "email" ? { fromEmail: true } : {}) }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error("無法儲存進度，請再試一次。");
      const refreshed = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, timezone: zone() }) });
      if (!refreshed.ok) throw new Error("無法讀取最新進度，請再試一次。");
      setCalendar(recipientCalendar(calendar.id, await refreshed.json(), zone()));
      if (action === "opened") setSelected(id);
      setMessage("");
    } catch (error) { setMessage(error instanceof Error && messages[error.message] ? error.message : "無法儲存進度。"); }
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

  async function prepareShareImage() {
    const source = tree ? treeRef.current?.querySelector<HTMLElement>(".recipient-tree") : giftRef.current;
    if (!source || shareBusy) return;
    setShareBusy(true);
    try {
      for (const image of source.querySelectorAll("img")) {
        if (!image.complete || !image.naturalWidth) throw new Error("image not ready");
        if (image.currentSrc && !image.currentSrc.startsWith("data:")) {
          const response = await fetch(image.currentSrc, { mode: "cors" });
          if (!response.ok) throw new Error("image unavailable");
        }
      }
      await document.fonts.ready;
      const artwork = await toCanvas(source, { pixelRatio: 2, cacheBust: false, style: tree ? { margin: "0" } : undefined, filter: node => !(node instanceof HTMLAudioElement) });
      const canvas = document.createElement("canvas");
      canvas.width = 1080; canvas.height = 1920;
      const context = canvas.getContext("2d");
      if (!context || !artwork.width || !artwork.height) throw new Error("canvas unavailable");
      context.fillStyle = "#f8f6ef"; context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#253f31"; context.textAlign = "center";
      context.font = "bold 60px sans-serif";
      context.fillText(tree ? w("我的聖誕樹", "My Christmas tree") : w(`我的倒數禮物 Day ${slot?.id ?? ""}`, `My Advent Gift · Day ${slot?.id ?? ""}`), 540, 155);
      context.font = "bold 40px sans-serif"; context.fillText("digi-xmas.com", 540, 225);
      const scale = Math.min(920 / artwork.width, 1100 / artwork.height);
      const width = artwork.width * scale, height = artwork.height * scale;
      context.drawImage(artwork, (1080 - width) / 2, 310 + (1100 - height) / 2, width, height);
      const qr = encodeQr("https://digi-xmas.com");
      const moduleSize = Math.floor(264 / (qr.size + qr.quietZone * 2));
      const qrSize = moduleSize * (qr.size + qr.quietZone * 2);
      const left = Math.floor((canvas.width - qrSize) / 2), top = 1530;
      context.fillStyle = "#fff"; context.fillRect(left, top, qrSize, qrSize);
      context.fillStyle = "#000";
      for (let row = 0; row < qr.size; row++) for (let col = 0; col < qr.size; col++) {
        if (qr.modules[row][col]) context.fillRect(left + (col + qr.quietZone) * moduleSize, top + (row + qr.quietZone) * moduleSize, moduleSize, moduleSize);
      }
      context.fillStyle = "#253f31"; context.font = "bold 40px sans-serif"; context.fillText("digi-xmas.com", 540, 1870);
      setShareImage(canvas.toDataURL("image/png")); setSharePreview(true);
    } catch {
      setMessage("無法產生分享圖片，請稍後再試。");
    } finally { setShareBusy(false); }
  }

  function downloadShareImage() {
    if (!shareImage) return;
    const link = document.createElement("a");
    link.download = "digixmas-share.png"; link.href = shareImage; link.click();
  }

  // Every day switch starts from a clean notice; only a locked day sets a new one.
  function selectDay(item: ReceiverView["slots"][number]) {
    setMessage("");
    if (!item.content) { setMessage("還沒到開禮物的日期。"); return; }
    if (item.progress.openedAt) { setMediaUrl(""); setSelected(item.id); return; }
    void progress(item.id, "opened");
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
      .catch(error => { if (active) setMessage(error instanceof Error && messages[error.message] ? error.message : "媒體暫時無法讀取，請稍後再試。"); });
    return () => { active = false; };
  }, [calendar?.id, selected, needsMedia]);
  const gift: Gift | null = content?.kind ? { type: content.kind, text: content.note, signature: content.signature, caption: content.caption, frame: content.frame, paper: content.paper, dough: content.dough, photo: content.image ? mediaUrl : undefined, audio: content.audio ? mediaUrl : undefined } : null;

  if ((token || calendarId) && !calendar && !needsName && !switchAccount && !senderPreview && (login || claimCalendarId)) {
    return <ClaimLanding sender={sender ?? null} token={(token ?? calendarId)!} accountEmail={claimCalendarId ? accountEmail : undefined} busy={busy}
      message={claimCalendarId && message ? text(message) : undefined} onClaim={() => void claimGift()} />;
  }

  const earlyDays = calendar ? daysUntilFirstGift(calendar.timezone, previewTestDate ? new Date(previewTestDate) : new Date()) : 0;
  if (calendar && !slot && !tree && earlyDays > 0) {
    return <EarlyArrival days={earlyDays} emailConsent={emailConsent === true} giftLink={calendarUrl}
      onEmail={enabled => changeConsent(enabled, true)} notice={message ? text(message) : ""} />;
  }

  return <main className="studio"><div className="studio-inner">{environment !== "production" && <p className="demo-label">{environment === "preview" ? w("隔離測試站 · 請僅使用假資料", "Isolated preview · Use sample data only") : w("本機測試 · 請僅使用假資料", "Local test · Use sample data only")}</p>}<div className="prototype-screen"><header className="proto-header"><h1>{calendar ? senderName ? w(`${senderName} 送給 ${calendar.recipientName} 的禮物`, `${senderName}'s gift for ${calendar.recipientName}`) : w(`給 ${calendar.recipientName} 的禮物`, `A gift for ${calendar.recipientName}`) : "DigiXmas"}</h1></header><div className="proto-content">
    {(login || claimCalendarId) && !calendar && <><h2>{w("醬醬！你收到一份聖誕驚喜！", "Ta-da! You received a Christmas surprise!")}</h2><p>{w("這是一個倒數日曆喲，快點擊領取。", "It's a countdown calendar. Claim your gift to begin.")}</p></>}
    {message && <p role="status">{text(message)}</p>}
    {calendar && previewTestDate && <p role="status">{w("測試模式：這份禮物的日期已模擬為", "Test mode: this gift is using")} {new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(previewTestDate))} {w("（台灣時間）。", "(Taiwan time).")}</p>}
    {accountEmail && (claimCalendarId || senderPreview || calendar) && <p>{w("目前登入帳號：", "Signed in as: ")}{accountEmail}</p>}
    {login && <div><label htmlFor="login-name">{w("你的名字（必填）", "Your name (required)")}</label><input id="login-name" required maxLength={80} value={nameInput} onChange={event => setNameInput(event.target.value)}/><button disabled={!nameInput.trim()} onClick={() => { try { sessionStorage.setItem("digixmas-pending-name", nameInput.trim()); } catch { setMessage("無法儲存名字，請再試一次。"); return; } void signIn("google", { redirectTo: window.location.href }, { prompt: "select_account" }); }}>{w("登入 Google 以領取", "Sign in with Google to claim")}</button></div>}
    {claimCalendarId && accountEmail && <button className="secondary" onClick={() => void signOut({ redirectTo: window.location.href })}>{w("切換 Google 帳號", "Switch Google account")}</button>}
    {needsName && <div><label htmlFor="receiver-name">{w("你的名字", "Your name")}</label><input id="receiver-name" maxLength={80} value={nameInput} onChange={event=>setNameInput(event.target.value)}/><button onClick={() => void saveName()}>{w("儲存名字並繼續", "Save name and continue")}</button></div>}
    {switchAccount && <button onClick={() => void signOut({ redirectTo: window.location.href })}>{w("切換 Google 帳號", "Switch Google account")}</button>}
    {senderPreview && <><button onClick={() => void signOut({ redirectTo: window.location.href })}>{w("切換到收件者帳號領取", "Switch to recipient account")}</button><a href="/studio">{w("返回工作台", "Back to workshop")}</a></>}
    {calendar && !slot && <><a href="/studio">{w("返回工作台", "Back to workshop")}</a><p>{w("點選已到日期的禮物。", "Select a gift that is ready to open.")}</p><div className="grid-preview">{calendar.slots.map(item => <button key={item.id} className={item.content ? "gift-available" : "gift-locked"} disabled={busy} onClick={() => selectDay(item)}><time dateTime={item.date} aria-label={item.date}>{item.date.slice(5).replace("-", "/")}</time><br/>{item.progress.hangingAt ? w("已掛上", "On the tree") : item.progress.openedAt ? w("已打開", "Opened") : item.content ? w("可開啟", "Ready to open") : w("尚未解鎖", "Locked")}</button>)}</div>{calendar.slots.every(item => !item.content) && <><label className="check-row"><input type="checkbox" checked={calendarOptions} onChange={event => setCalendarOptions(event.target.checked)}/>{w("顯示行事曆提醒選項", "Show calendar reminder options")}</label>{calendarOptions && <CalendarReminder calendarId={calendar.id} giftLink={calendarUrl}/>}</>}<label className="check-row"><input type="checkbox" checked={emailConsent === true} disabled={emailConsent === null} onChange={event => event.target.checked ? setConsentDialog(true) : void changeConsent(false)}/>{w("電子郵件提醒", "Email reminders")}</label><p>{w("目前只記錄選擇，提醒信尚未啟用；行事曆邀請需自行確認。", "Your choice is saved, but reminder emails are not enabled yet. Confirm calendar invitations yourself.")}</p>{consentDialog && <div className="overlay"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="consent-title"><button className="secondary" aria-label={w("關閉提醒說明", "Close reminder information")} onClick={() => setConsentDialog(false)}>✕</button><h2 id="consent-title">{w("電子郵件提醒", "Email reminders")}</h2><p>{w("我們會在可以開禮物的當天，以及忘記開禮物時的隔天用郵件提醒，寄到登入的 Google 信箱。你可以隨時取消。", "Reminders are planned for the day a gift opens and the next day if you miss it. They will be sent to your Google email address. You can unsubscribe anytime.")}</p><p>{w("目前只記錄你的選擇，尚不會寄信。", "Your choice is saved, but no email will be sent yet.")}</p><button onClick={() => void changeConsent(true)}>{w("確認", "Confirm")}</button><button className="secondary" onClick={() => setConsentDialog(false)}>{w("取消", "Cancel")}</button></section></div>}</>}
    {slot && gift && !tree && <><h2>{w(`${slot.date} 的禮物`, `Gift for ${slot.date}`)}</h2>{slot.label && <p>{slot.label}</p>}{content?.title && <h3>{content.title}</h3>}<div ref={giftRef}><InteractiveGift key={slot.id} gift={gift}/></div><button className="secondary" disabled={shareBusy} onClick={() => void prepareShareImage()}>{w("分享", "Share")}</button><button onClick={goToTree}>{w("前往聖誕樹", "Go to the tree")}</button>{firstOpenedAt && remainingReminderDays(new Date(firstOpenedAt), zone()).length > 0 && <CalendarReminder calendarId={calendar?.id} openedAt={firstOpenedAt} giftLink={calendarUrl}/>}<button className="secondary" onClick={() => setSelected(null)}>{w("返回日曆", "Back to calendar")}</button></>}
    {calendar && slot && tree && <div ref={treeRef}><ReceiverTree calendar={calendar} selected={slot.id} busy={busy || shareBusy} onHang={() => void progress(slot.id, "hanging")} onBack={() => { setTree(false); setSelected(null); }} onShare={() => void prepareShareImage()}/></div>}
    {sharePreview && <div className="overlay"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="share-title"><h2 id="share-title">{w("分享你的喜悅", "Share your joy")}</h2><p>{tree ? w(`🎄 已掛上 ${calendar?.slots.filter(item => item.progress.hangingAt).length ?? 0} / 7 份禮物`, `🎄 ${calendar?.slots.filter(item => item.progress.hangingAt).length ?? 0} / 7 gifts on the tree`) : w(`🎁 ${slot?.date ?? ""} 的禮物`, `🎁 Gift for ${slot?.date ?? ""}`)}</p><img src={shareImage} alt={w("分享圖片預覽", "Share image preview")} style={{display:"block",width:"100%",maxWidth:360,margin:"12px auto"}}/><p>{w("分享圖片會顯示上方的禮物或聖誕樹畫面，請確認後再分享。", "The image shows the gift or tree above. Review it before sharing.")}</p><button onClick={downloadShareImage}>{w("下載分享圖", "Download share image")}</button><button className="secondary" onClick={() => setSharePreview(false)}>{w("關閉", "Close")}</button></section></div>}
  </div></div></div></main>;
}
