"use client";

import BackAction from "../../studio/back-action";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { signIn, signOut } from "next-auth/react";
import { shareFontCss } from "./share-fonts";
import { toCanvas } from "html-to-image";
import type { ReceiverView } from "@/storage/types";
import type { DisplayEnvironment } from "@/lib/display-environment";
import type { Gift } from "../../studio/gifts";
import { Controls, useWords } from "../../studio/controls";
import { WorkshopBackdrop } from "../../studio/gift-workshop";
import { FIXED_START } from "@/lib/countdown";
import EarlyArrival from "./early-arrival";
import { daysUntilFirstGift } from "@/lib/early-arrival";
import ClaimLanding from "./claim-landing";
import ReceiverCalendar from "./receiver-calendar";
import { receiverDate } from "./calendar-state";
import ReceiverTree from "./receiver-tree";
import { createMediaCache } from "@/lib/client-media-cache";
import { createKeepsakeBackground, drawKeepsakeUrl } from "./tree-keepsake";
import { ornamentRotation, restoreGiftHanging, saveOptimisticHang, treeAsset } from "./tree-state";
import GiftReveal from "./gift-reveal";
import "./interactive-gift.css";
import { recipientCalendar, type UnifiedRecipient } from "./unified-recipient";

const messages: Record<string, string> = {
  "載入中…": "Loading…", "請先使用 Google 登入。按下領取禮物後才會永久綁定帳號。": "Sign in with Google. Your account is permanently linked only when you claim the gift.",
  "Oh no！這份禮物已經綁定其他帳號，請使用原本的 Google 帳號登入。": "Oh no! This gift is linked to another account. Sign in with the original Google account.",
  "這個連結無法使用。": "This link cannot be used.", "這是寄件者帳號。請切換到收件者的 Google 帳號，再領取禮物。": "This is the sender’s account. Switch to the recipient’s Google account to claim the gift.",
  "這份禮物還沒有人領取。按下「領取禮物」後，會永久綁定到目前的 Google 帳號。": "This gift has not been claimed. Claiming it permanently links it to the current Google account.",
  "連結服務暫時無法確認帳號狀態，請稍後再試。": "We cannot confirm the account status right now. Please try again later.",
  "無法開啟這份禮物。": "Could not open this gift.", "無法讀取帳號資料，請稍後再試。": "Could not load account details. Please try again later.",
  "請填寫你的名字，繼續開啟禮物。": "Enter your name to continue.", "請使用原本的 Google 帳號登入。": "Sign in with the original Google account.",
  "寄件者開啟連結不會佔用收件者名額，請返回工作坊查看日曆。": "Opening the link as the sender does not claim it. Return to the workshop to view the calendar.",
  "無法儲存提醒設定，請再試一次。": "Could not save reminder settings. Please try again.", "請填寫你的名字。": "Please enter your name.",
  "無法儲存名字，請再試一次。": "Could not save your name. Please try again.", "正在領取禮物…": "Claiming the gift…", "請先使用 Google 登入。": "Please sign in with Google first.",
  "請先填寫你的名字，再領取禮物。": "Enter your name before claiming the gift.", "這份禮物已綁定其他帳號，請使用原本的 Google 帳號登入。": "This gift is linked to another account. Sign in with the original Google account.",
  "無法領取這份禮物，請稍後再試。": "Could not claim this gift. Please try again later.", "寄件者不能領取自己送出的禮物，請切換到收件者的 Google 帳號。": "The sender cannot claim their own gift. Switch to the recipient’s Google account.",
  "無法領取這份禮物。": "Could not claim this gift.", "無法儲存進度，請再試一次。": "Could not save your progress. Please try again.", "無法讀取最新進度，請再試一次。": "Could not load the latest progress. Please try again.",
  "無法儲存進度。": "Could not save your progress.", "無法產生分享圖片，請稍後再試。": "Could not create the share image. Please try again later.", "圖片已準備好，請再按一次分享。": "Your image is ready. Tap Share again.", "無法開啟分享選單，請再試一次。": "Could not open the share menu. Please try again.", "媒體暫時無法讀取，請稍後再試。": "Media is temporarily unavailable. Please try again later.", "還沒到開禮物的日期。": "It is not time to open this gift yet."
};
async function readRecipientProgress(id: string, timezone: string): Promise<UnifiedRecipient> {
  const response = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ giftCode: id, timezone }) });
  if (!response.ok) throw new Error("無法讀取最新進度，請再試一次。");
  return response.json();
}

async function requestHanging(id: string, day: number, timezone: string) {
  const response = await fetch("/api/gift/open", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ giftCode: id, day, action: "hang", timezone }) });
  const result = await response.json().catch(() => null);
  // The hang endpoint reports an ineligible day as 200 { ok: false }.
  if (!response.ok || result?.ok !== true) throw new Error("無法儲存進度，請再試一次。");
}

type Props = { sender?: string | null; startEarly?: boolean; token?: string; calendarId?: string; environment: DisplayEnvironment };
export default function GiftReceiver(props: Props) {
  return <Controls workshopIcons><GiftReceiverContent {...props}/></Controls>;
}
function GiftReceiverContent({ token, calendarId, environment, sender, startEarly }: Props) {
  const { w, lang } = useWords();
  const text = (message: string) => w(message, messages[message] ?? "Something went wrong. Please try again.");
  const [calendar, setCalendar] = useState<ReceiverView | null>(null);
  const [message, setMessage] = useState("載入中…");
  const [login, setLogin] = useState(false);
  const [switchAccount, setSwitchAccount] = useState(false);
  const [senderPreview, setSenderPreview] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [tree, setTree] = useState(false);
  const revealDrawer = useRef<HTMLButtonElement>(null);
  const giftRef = useRef<HTMLDivElement>(null);
  const pendingShare = useRef<File | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const progressInFlight = useRef(false);
  const hangGeneration = useRef(0);
  const [opening, setOpening] = useState<number | null>(null);
  const [needsName, setNeedsName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [profileAttempt, setProfileAttempt] = useState(0);
  const [claimCalendarId, setClaimCalendarId] = useState<string | null>(null);
  const [accountEmail, setAccountEmail] = useState("");
  const mediaCache = useMemo(() => createMediaCache(accountEmail), [accountEmail]);
  const [senderName, setSenderName] = useState("");
  const [calendarUrl, setCalendarUrl] = useState<string | null>(null);
  const [previewTestDate, setPreviewTestDate] = useState<string | null>(null);
  const [emailConsent, setEmailConsent] = useState<boolean | null>(null);
  const claimInFlight = useRef(false);
  const [mediaUrl, setMediaUrl] = useState("");
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    // Warm the tree artwork while the calendar is showing so switching to
    // the tree does not sit on the house shape waiting for the image.
    const treeImage = new Image();
    treeImage.src = treeAsset;
  }, []);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setProfileAttempt(attempt => attempt + 1);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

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
        const pending = sessionStorage.getItem("digixmas-pending-name");
        if (pending?.trim()) {
          const saved = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: pending.trim() }) });
          if (!saved.ok) throw new Error("無法儲存名字，請再試一次。");
          profile.name = (await saved.json()).name;
        }
        sessionStorage.removeItem("digixmas-pending-name");
        if (!profile.name) { if (active) { setNeedsName(true); setMessage("請填寫你的名字，繼續開啟禮物。"); } return; }
        const response = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: id, timezone: zone(), language: lang }) });
        if (response.status === 401) { if (active) { setLogin(true); setMessage("請使用原本的 Google 帳號登入。"); } return; }
        if (response.status === 403) { if (active) setSwitchAccount(true); throw new Error("Oh no！這份禮物已經綁定其他帳號，請使用原本的 Google 帳號登入。"); }
        if (!response.ok) throw new Error("無法開啟這份禮物。");
        let result: UnifiedRecipient = await response.json();
        let recoveryError = "";
        if (active && result.action !== "preview") {
          const pending = result.days.filter(day => day.openedAt && !day.hangingAt);
          if (pending.length) {
            // Only an authenticated page entry or history restoration resumes hanging.
            await Promise.allSettled(pending.map(day => requestHanging(id, day.day, zone())));
            try {
              result = await readRecipientProgress(id, zone());
              if (pending.some(day => !result.days.find(item => item.day === day.day)?.hangingAt)) {
                recoveryError = "無法儲存進度，請再試一次。";
              }
            } catch { recoveryError = "無法讀取最新進度，請再試一次。"; }
          }
        }
        if (active) {
          if (result.action === "preview") { setSenderPreview(true); setMessage("寄件者開啟連結不會佔用收件者名額，請返回工作坊查看日曆。"); }
          else { setCalendar(recipientCalendar(id, result, zone())); setSenderName(result.senderName ?? ""); setCalendarUrl(result.calendarUrl ?? null); setPreviewTestDate(result.previewTestDate ?? null); setEmailConsent(result.settings?.email_consent ?? false); setMessage(recoveryError); }
        }
      } catch (error) { if (active) setMessage(error instanceof Error && messages[error.message] ? error.message : "無法開啟這份禮物。"); }
    }
    void bind();
    return () => { active = false; };
  }, [token, calendarId, profileAttempt]);

  async function changeConsent(consent: boolean, early = false) {
    if (!calendar) return;
    // language 每次都送：之後 12/19 起的所有排程提醒信會跟著收件人選的介面語言。
    const response = await fetch("/api/gift/recipient", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, emailConsent: consent, timezone: zone(), language: lang, ...(early && consent ? { confirmationLanguage: lang } : {}) }) }).catch(() => null);
    if (!response?.ok) { setMessage("無法儲存提醒設定，請再試一次。"); return; }
    const result = await response.json().catch(() => null);
    setEmailConsent(consent); setMessage("");
    return typeof result?.confirmationEmail === "string" ? result.confirmationEmail : undefined;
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
      const pending = sessionStorage.getItem("digixmas-pending-name");
      if (pending?.trim()) {
        const saved = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: pending.trim() }) });
        if (!saved.ok) throw new Error("無法儲存名字，請再試一次。");
        profile.name = (await saved.json()).name;
      }
      sessionStorage.removeItem("digixmas-pending-name");
      if (!profile.name) { setNeedsName(true); setMessage("請先填寫你的名字，再領取禮物。"); return; }
      const response = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: claimCalendarId, timezone: zone(), expectedAccountEmail: accountEmail }) });
      if (response.status === 409) { setClaimCalendarId(null); setProfileAttempt(value => value + 1); return; }
      if (response.status === 403) { setSwitchAccount(true); throw new Error("這份禮物已綁定其他帳號，請使用原本的 Google 帳號登入。"); }
      if (!response.ok) throw new Error("無法領取這份禮物，請稍後再試。");
      const result: UnifiedRecipient = await response.json();
      if (result.action === "preview") { setSenderPreview(true); setMessage("寄件者不能領取自己送出的禮物，請切換到收件者的 Google 帳號。"); return; }
      setCalendarUrl(result.calendarUrl ?? null); setCalendar(recipientCalendar(claimCalendarId, result, zone())); setSenderName(result.senderName ?? ""); setPreviewTestDate(result.previewTestDate ?? null); setEmailConsent(result.settings?.email_consent ?? false);
      setClaimCalendarId(null); setMessage("");
    } catch (error) { setMessage(error instanceof Error && messages[error.message] ? error.message : "無法領取這份禮物。"); }
    finally { claimInFlight.current = false; setBusy(false); }
  }

  async function progress(id: number, action: "opened", animateDrawer = false) {
    if (!calendar || busy || progressInFlight.current) return;
    progressInFlight.current = true;
    setMediaUrl("");
    if (animateDrawer) setOpening(id);
    const reveal = animateDrawer ? new Promise<void>(resolve => window.setTimeout(resolve, 800)) : null;
    setBusy(true);
    try {
      const response = await fetch("/api/gift/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, day: id, action: "open", timezone: zone(), ...(token && new URLSearchParams(window.location.search).get("from") === "email" ? { fromEmail: true } : {}) }) });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error("無法儲存進度，請再試一次。");
      const refreshed = await fetch("/api/gift/recipient", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ giftCode: calendar.id, timezone: zone() }) });
      if (!refreshed.ok) throw new Error("無法讀取最新進度，請再試一次。");
      const updated = recipientCalendar(calendar.id, await refreshed.json(), zone());
      await reveal;
      setCalendar(updated);
      setSelected(id);
      setMessage("");
    } catch (error) { setMessage(error instanceof Error && messages[error.message] ? error.message : "無法儲存進度。"); }
    finally { progressInFlight.current = false; setOpening(null); setBusy(false); }
  }

  async function hangGift(id: number) {
    if (!calendar || busy || progressInFlight.current) return;
    const slot = calendar.slots.find(item => item.id === id);
    if (!slot || slot.progress.hangingAt) return;
    const generation = ++hangGeneration.current;
    progressInFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      // Show the ornament immediately; the hang response itself confirms the
      // save, so no recipient refresh is needed before updating the tree.
      await saveOptimisticHang({
        calendar,
        id,
        hangingAt: new Date().toISOString(),
        request: () => requestHanging(calendar.id, id, zone()),
        onOptimistic: setCalendar,
        onRollback: (previous, optimisticAt) => {
          if (hangGeneration.current === generation) {
            setCalendar(current => current ? restoreGiftHanging(current, previous, id, optimisticAt) : current);
          }
        },
      });
      if (hangGeneration.current === generation) setMessage("");
    } catch (error) {
      if (hangGeneration.current === generation) {
        setMessage(error instanceof Error && messages[error.message] ? error.message : "無法儲存進度。");
      }
    } finally {
      if (hangGeneration.current === generation) {
        progressInFlight.current = false;
        setBusy(false);
      }
    }
  }

  function goToTree() { setTree(true); }

  useEffect(() => {
    if (selected !== null && giftRef.current) void shareFontCss(giftRef.current).catch(() => {});
  }, [selected]);

  async function prepareShareImage() {
    const source = giftRef.current;
    if (!source || shareBusy) return;
    setShareBusy(true); setMessage("");
    try {
      if (pendingShare.current) {
        await shareGiftFile(pendingShare.current);
        return;
      }
      for (const image of source.querySelectorAll("img")) {
        if (!image.complete) await image.decode();
        if (!image.naturalWidth) throw new Error("image not ready");
        if (image.currentSrc && !image.currentSrc.startsWith("data:")) {
          const response = await fetch(image.currentSrc, { mode: "cors" });
          if (!response.ok) throw new Error("image unavailable");
        }
      }
      const fontEmbedCSS = await shareFontCss(source);
      const artwork = await toCanvas(source, { pixelRatio: 2, fontEmbedCSS, fetchRequestInit: { signal: AbortSignal.timeout(10000) }, cacheBust: false, style: { margin: "0", rotate: "none" }, filter: node => !(node instanceof HTMLAudioElement) });
      const { canvas, ctx } = await createKeepsakeBackground();
      const unit = canvas.width / 1080;
      const artHeight = canvas.height - 220 * unit;
      const angle = revealAngle * Math.PI / 180;
      const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
      const scale = Math.min(900 * unit / (artwork.width * cos + artwork.height * sin),
        artHeight / (artwork.width * sin + artwork.height * cos));
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(angle);
      ctx.scale(scale, scale);
      ctx.drawImage(artwork, -artwork.width / 2, -artwork.height / 2);
      ctx.restore();
      drawKeepsakeUrl(ctx);
      const data = canvas.toDataURL("image/jpeg", 0.94);
      const bytes = Uint8Array.from(atob(data.split(",")[1]), character => character.charCodeAt(0));
      await shareGiftFile(new File([bytes], "digixmas-gift.jpg", { type: "image/jpeg" }));
    } catch {
      setMessage("無法產生分享圖片，請稍後再試。");
    } finally { setShareBusy(false); }
  }

  async function shareGiftFile(file: File) {
    const data = { files: [file] };
    if (!navigator.share || !navigator.canShare?.(data)) {
      const link = document.createElement("a");
      const url = URL.createObjectURL(file);
      link.download = file.name; link.href = url; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      pendingShare.current = null;
      return;
    }
    try {
      await navigator.share(data);
      pendingShare.current = null;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") { pendingShare.current = null; return; }
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        pendingShare.current = file;
        setMessage("圖片已準備好，請再按一次分享。");
        return;
      }
      pendingShare.current = null;
      console.error("Gift image sharing failed:", error);
      setMessage("無法開啟分享選單，請再試一次。");
    }
  }

  useLayoutEffect(() => {
    if (selected !== null || tree) return;
    const drawer = revealDrawer.current;
    revealDrawer.current = null;
    if (drawer?.isConnected) drawer.focus({ preventScroll: true });
  }, [selected, tree]);

  // Every day switch starts from a clean notice; only a locked day sets a new one.
  function selectDay(item: ReceiverView["slots"][number], drawer: HTMLButtonElement) {
    setMessage("");
    if (!item.content) { setMessage("還沒到開禮物的日期。"); return; }
    revealDrawer.current = drawer;
    if (item.progress.openedAt) { setMediaUrl(""); setSelected(item.id); return; }
    void progress(item.id, "opened", true);
  }

  const slot = calendar?.slots.find(item => item.id === selected);
  const position = calendar?.slots.slice().sort((a, b) => a.date.localeCompare(b.date)).findIndex(item => item.id === selected);
  const revealAngle = ornamentRotation(position ?? 0);
  const content = slot?.content;
  const needsMedia = !!(content?.image || content?.audio);
  useEffect(() => {
    if (!calendar?.id || selected === null || !needsMedia) return;
    let active = true;
    mediaCache.getMany(calendar.id, [selected])
      .then(result => {
        if (!active) return;
        if (result.media[selected]) setMediaUrl(result.media[selected]);
        else setMessage("媒體暫時無法讀取，請稍後再試。");
      })
      .catch(error => { if (active) setMessage(error instanceof Error && messages[error.message] ? error.message : "媒體暫時無法讀取，請稍後再試。"); });
    return () => { active = false; };
  }, [calendar?.id, selected, needsMedia, mediaCache]);
  const gift: Gift | null = content?.kind ? { type: content.kind, text: content.note, signature: content.signature, caption: content.caption, frame: content.frame, paper: content.paper, dough: content.dough, photo: content.image ? mediaUrl : undefined, audio: content.audio ? mediaUrl : undefined } : null;

  if ((token || calendarId) && !calendar && !needsName && !switchAccount && !senderPreview && (login || claimCalendarId)) {
    return <ClaimLanding startEarly={startEarly === true} sender={sender ?? null} token={(token ?? calendarId)!} accountEmail={claimCalendarId ? accountEmail : undefined} busy={busy}
      message={claimCalendarId && message ? text(message) : undefined} onClaim={() => void claimGift()} />;
  }

  if (senderPreview) {
    return <main className="studio sender-own-link" lang={lang === "zh" ? "zh-Hant" : "en"}>
      <section className="gift-workshop">
        <WorkshopBackdrop decorations={false} />
        <div className="v15-scroll sender-own-content">
          <header>
            <h1 lang="en">{w("Oops!", "Oh no!")}</h1>
            <p>{w("這好像就是你做的禮物，", "Looks like you're the sender.")}<br />
              {w("快把它發給你想要送的人吧！", "Send this link to your lucky recipient!")}</p>
          </header>
          <button type="button" className="secondary" onClick={() => void signOut({ redirectTo: window.location.href })}>
            {w("切換帳號", "Switch account")}
          </button>
          <BackAction href="/studio" label={w("回到我的工作坊", "Back to workshop")} />
        </div>
      </section>
    </main>;
  }

  async function chooseStart(early: boolean) {
    if (!calendar || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/gift/start", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ giftCode: calendar.id, choice: early ? "now" : "christmas" }),
      });
      // Another tab may have chosen first, or midnight passed while deciding.
      if (!response.ok && response.status !== 404) throw new Error();
      const result = await readRecipientProgress(calendar.id, zone());
      if (result.canChooseStart && result.days.every(day => !day.unlocked)) throw new Error();
      setCalendar(recipientCalendar(calendar.id, result, zone()));
    } catch {
      setMessage("無法儲存進度，請再試一次。");
    } finally { setBusy(false); }
  }

  const start = calendar?.slots[0]?.date ?? FIXED_START;
  const earlyDays = calendar ? daysUntilFirstGift(calendar.timezone, previewTestDate ? new Date(previewTestDate) : new Date(), start) : 0;
  if (calendar && !slot && !tree && start === FIXED_START && earlyDays > 0) {
    return <EarlyArrival days={earlyDays} start={start} busy={busy}
      onChoose={calendar.canChooseStart && earlyDays > 0 ? chooseStart : undefined}
      emailConsent={emailConsent === true} giftLink={calendarUrl}
      onEmail={enabled => changeConsent(enabled, true)} notice={message ? text(message) : ""} />;
  }
  const today = calendar ? receiverDate(calendar.timezone, previewTestDate ? new Date(previewTestDate) : new Date()) : "";
  if (calendar && !tree && today >= start) {
    return <><ReceiverCalendar startEarly={calendar.startEarly} slots={calendar.slots} date={today} busy={busy} opening={opening}
      notice={message ? text(message) : ""} onOpen={selectDay} onTree={goToTree} />
      {slot && gift && <GiftReveal angle={revealAngle} key={slot.id} gift={gift} art={giftRef}
        onClose={slot.progress.hangingAt ? () => { pendingShare.current = null; setSelected(null); } : undefined}
        onHang={() => { if (slot.progress.hangingAt) setTree(true); else goToTree(); }}
        onShare={() => void prepareShareImage()} onArtworkChange={() => { pendingShare.current = null; }} shareBusy={shareBusy || !slot.progress.hangingAt} notice={message ? text(message) : ""} />}
    </>;
  }

  if (calendar && tree) {
    return <ReceiverTree mediaCache={mediaCache} calendar={calendar} date={today} selected={slot?.id ?? null} busy={busy} error={message ? text(message) : ""}
      onHang={() => { if (slot) void hangGift(slot.id); }}
      onBack={() => { setTree(false); setSelected(null); }} />;
  }

  return <main className="studio"><div className="studio-inner">{environment !== "production" && <p className="demo-label">{environment === "preview" ? w("隔離測試站 · 請僅使用假資料", "Isolated preview · Use sample data only") : w("本機測試 · 請僅使用假資料", "Local test · Use sample data only")}</p>}<div className="prototype-screen"><header className="proto-header"><h1>{calendar ? senderName ? w(`${senderName} 送給 ${calendar.recipientName} 的禮物`, `${senderName}'s gift for ${calendar.recipientName}`) : w(`給 ${calendar.recipientName} 的禮物`, `A gift for ${calendar.recipientName}`) : "DigiXmas"}</h1></header><div className="proto-content">
    {(login || claimCalendarId) && !calendar && <><h2>{w("醬醬！你收到一份聖誕驚喜！", "Ta-da! You received a Christmas surprise!")}</h2><p>{w("這是一個倒數日曆喲，快點擊領取。", "It's a countdown calendar. Claim your gift to begin.")}</p></>}
    {message && <p role="status">{text(message)}</p>}
    {calendar && previewTestDate && <p role="status">{w("測試模式：這份禮物的日期已模擬為", "Test mode: this gift is using")} {new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(previewTestDate))} {w("（台灣時間）。", "(Taiwan time).")}</p>}
    {accountEmail && (claimCalendarId || calendar) && <p>{w("目前登入帳號：", "Signed in as: ")}{accountEmail}</p>}
    {login && <div><label htmlFor="login-name">{w("你的名字（必填）", "Your name (required)")}</label><input id="login-name" required maxLength={80} value={nameInput} onChange={event => setNameInput(event.target.value)}/><button disabled={!nameInput.trim()} onClick={() => { try { sessionStorage.setItem("digixmas-pending-name", nameInput.trim()); } catch { setMessage("無法儲存名字，請再試一次。"); return; } void signIn("google", { redirectTo: window.location.href }, { prompt: "select_account" }); }}>{w("登入 Google 以領取", "Sign in with Google to claim")}</button></div>}
    {claimCalendarId && accountEmail && <button className="secondary" onClick={() => void signOut({ redirectTo: window.location.href })}>{w("切換 Google 帳號", "Switch Google account")}</button>}
    {needsName && <div><label htmlFor="receiver-name">{w("你的名字", "Your name")}</label><input id="receiver-name" maxLength={80} value={nameInput} onChange={event=>setNameInput(event.target.value)}/><button onClick={() => void saveName()}>{w("儲存名字並繼續", "Save name and continue")}</button></div>}
    {switchAccount && <button onClick={() => void signOut({ redirectTo: window.location.href })}>{w("切換 Google 帳號", "Switch Google account")}</button>}

  </div></div></div></main>;
}
