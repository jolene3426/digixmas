"use client";
/* eslint-disable @next/next/no-img-element */
import { wechatCheckout } from "./wechat-checkout";
import { useEffect, useEffectEvent, useSyncExternalStore, useRef, useState, type FormEvent, type ReactNode } from "react";

import { packingMode } from "@/lib/countdown";
import { Controls, useWords } from "./controls";
import type { DisplayEnvironment } from "@/lib/display-environment";
import GiftDialog from "./gift-dialog";
import GiftWorkshop from "./gift-workshop";
import WorkshopDashboard, { type DashboardData } from "./workshop-dashboard";
import ArrangeGifts from "./arrange-gifts";
import SentCalendar from "./sent-calendar";
import SenderPreview from "./sender-preview";
import { ShareCalendar, WrapConfirmation } from "./sender-share";
import { attemptCanDiscard, attemptMatchesGifts, closeAttempt, newAttempt, prepareAttempt, resolveAttemptForReplacement, startPolarCheckout, submitAttempt, SubmissionError, type Attempt, type SubmissionErrorKind } from "./unified-submission";
import { GiftEditor, emptyGift, type Gift, type Kind } from "./gifts";
import { isCreationLocked, QuotaExceededDialog, useQuota } from "./quota-display";
import UnlockDialog from "./unlock-dialog";
function shuffle<T>(items: T[]): T[] { const next = [...items]; for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; } return next; }

type StudioProps = {
  startCreation?: boolean;
  accountEmail?: string | null;
  signOutControl?: ReactNode;
  signedIn: boolean;
  environment: DisplayEnvironment;
  /** Server-decided BILLING_ENABLED switch; false hides every paid entry. */
  billingEnabled: boolean;
  wechat?: boolean;
  wechatPayReady?: boolean;
};

export default function Studio(props: StudioProps) {
  return <Controls workshopIcons><StudioContent {...props} /></Controls>;
}

function watchPackingDate(refresh: () => void) {
  const timer = window.setInterval(refresh, 30_000);
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

function currentMode() {
  return packingMode(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}

function StudioContent({ accountEmail, signOutControl, signedIn, environment, billingEnabled: billing, wechat, wechatPayReady, startCreation }: StudioProps) {
  const billingEnabled = billing && (!wechat || Boolean(wechatPayReady));
  const { w, lang } = useWords();
  const names: Record<Kind, string> = { letter: w("信件", "Letter"), photo: w("照片", "Photo"), bear: w("泰迪熊", "Teddy Bear"), snow: w("雪花球", "Snow Globe"), ginger: w("薑餅人", "Gingerbread") };
  const mode = useSyncExternalStore(watchPackingDate, currentMode, () => "choice" as const);
  const closed = mode === "closed";
  const [choice, setStartEarly] = useState<boolean | null>(null);
  const startEarly = mode === "packed" || choice;
  const closedMessage = w("今年的日曆已截止製作，已送出的禮物仍可拆開。", "Calendar creation has ended. Sent gifts can still be opened.");
  const [sentCode, setSentCode] = useState("");
  const [step, setStep] = useState<"dashboard" | "edit" | "order" | "preview" | "sent" | "share">("dashboard");
  const [gifts, setGifts] = useState<(Gift | null)[]>(Array(7).fill(null));
  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [trinketOpen, setTrinketOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [hintIndex, setHintIndex] = useState<number | null>(null);
  const [newKind, setNewKind] = useState<Kind>("letter");
  const [wrapOpen, setWrapOpen] = useState(false);
  const [wrapped, setWrapped] = useState(false);
  const [wrapError, setWrapError] = useState<"incomplete" | SubmissionErrorKind | null>(null);
  const [payPending, setPayPending] = useState(false);
  const [payError, setPayError] = useState("");
  const [payOpened, setPayOpened] = useState(false);
  const [unlockFrom, setUnlockFrom] = useState<"dashboard" | "wrap" | null>(null);
  const [quotaOpen, setQuotaOpen] = useState(false);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [view, setView] = useState<"calendar" | "tree">("calendar");
  const [url, setUrl] = useState(""); const [error, setError] = useState("");
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardError, setDashboardError] = useState("");
  const [sending, setSending] = useState(false);
  const [attemptActive, setAttemptActive] = useState(false);
  const attempt = useRef<Attempt | null>(null);
  const discardResolution = useRef<Promise<string | null> | null>(null);
  const sendLock = useRef(false);
  const [profileName, setProfileName] = useState<string | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [profileError, setProfileError] = useState("");
  const [quota, refreshQuota, quotaSettled] = useQuota(signedIn ? accountEmail ?? null : null);
  const creationHandled = useRef(false);
  const canCreate = !signedIn || Boolean(profileName);
  const visitedDashboard = useRef(false);

  const hasEdits = gifts.some(Boolean) || editing !== null || recipient.trim().length > 0;
  const editingFlow = step === "edit" || step === "order" || step === "preview";
  useEffect(() => {
    if (!editingFlow || !hasEdits) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editingFlow, hasEdits]);
  function showPaywall(from: "dashboard" | "wrap") {
    setUnlockFrom(from);
    setPayError("");
    setPayOpened(false);
    if (billingEnabled) setUnlockOpen(true);
    else setQuotaOpen(true);
  }
  function discardAttempt() {
    const discarded = attempt.current;
    if (!discarded) return;
    if (attemptCanDiscard(discarded)) {
      attempt.current = null; setAttemptActive(false);
      return;
    }
    // A registered/uncertain attempt cannot be forgotten just because the
    // sender edited or reordered gifts. Resolve the original submission in
    // the background and retain it if status/close is still uncertain; any
    // later preview/confirm must resolve it before creating a new code.
    setAttemptActive(true);
    if (discardResolution.current) return;
    const resolution = resolveAttemptForReplacement(discarded);
    discardResolution.current = resolution;
    void resolution.then(link => {
      if (attempt.current !== discarded) return;
      attempt.current = null; setAttemptActive(false);
      if (link) { setUrl(link); setWrapOpen(false); setStep("share"); refreshQuota(); }
    }).catch(error => {
      console.error("Could not discard gift submission:", error);
      if (attempt.current === discarded) setError(w("送出狀態尚未確認，請稍後再試。", "The result is not confirmed. Please try again."));
    }).finally(() => {
      if (discardResolution.current === resolution) discardResolution.current = null;
    });
  }
  async function resolveAttemptBeforeReplacement(): Promise<boolean> {
    const current = attempt.current;
    if (!current) return true;
    if (attemptCanDiscard(current)) {
      attempt.current = null; setAttemptActive(false);
      return true;
    }
    try {
      const link = await (discardResolution.current ?? resolveAttemptForReplacement(current));
      if (attempt.current === current) { attempt.current = null; setAttemptActive(false); }
      if (link) {
        setUrl(link); setWrapOpen(false); setStep("share"); refreshQuota();
        return false;
      }
      return true;
    } catch (error) {
      console.error("Could not resolve gift submission:", error);
      setAttemptActive(true);
      setDashboardError(w("送出狀態尚未確認，請稍後再試。", "The result is not confirmed. Please try again."));
      setError(error instanceof SubmissionError && error.kind === "login"
        ? w("登入已過期。請使用原帳號重新登入，並到工作坊查看送出狀態。", "Your session has expired. Sign in with the same account and check your workshop.")
        : w("送出狀態尚未確認，請稍後再試。", "The result is not confirmed. Please try again."));
      return false;
    }
  }
  async function openEditor() {
    if (!await resolveAttemptBeforeReplacement()) return;
    setStartEarly(null); setGifts(Array(7).fill(null)); setRecipient(""); setHintIndex(null); setError(""); setStep("edit");
  }
  function enterCreation() {
    if (currentMode() === "closed") return;
    if (isCreationLocked(quota)) showPaywall("dashboard");
    else if (canCreate) void openEditor();
  }
  const resumeCreation = useEffectEvent(() => {
    creationHandled.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete("create");
    window.history.replaceState(window.history.state, "", url);
    if (quota) enterCreation();
  });
  useEffect(() => {
    if (startCreation && !creationHandled.current && quotaSettled && (canCreate || profileLoaded || profileError)) resumeCreation();
  }, [startCreation, quotaSettled, canCreate, profileLoaded, profileError]);

  async function leaveEditor() {
    if (hasEdits && !window.confirm(w("離開後，未送出的內容不會保存。要離開嗎？", "Your unsent content will not be saved. Leave?"))) return;
    if (!await resolveAttemptBeforeReplacement()) return;
    setStartEarly(null); setGifts(Array(7).fill(null)); setRecipient(""); setHintIndex(null); setError(""); setStep("dashboard");
  }
  async function checkSubmissionStatus() {
    if (!window.confirm(w("返回工作坊後，未送出的內容不會保存；這次送出可能仍在處理。要離開嗎？", "Unsent content will not be saved, and this attempt may still be processing. Go to your workshop?"))) return;
    if (!await resolveAttemptBeforeReplacement()) return;
    setStartEarly(null); setGifts(Array(7).fill(null)); setRecipient(""); setHintIndex(null); setError(""); setStep("dashboard");
  }
  function updateGifts(next: (Gift | null)[]) {
    // Any reorder/content change after preview makes the prepared media map
    // stale. Resolve that attempt before a fresh one may replace it.
    // Returning to order and back without changing anything keeps the same
    // gift objects in the same order, so the preparation can be reused.
    if (attempt.current && !attemptMatchesGifts(attempt.current, next)) discardAttempt();
    setGifts(next);
  }
  async function enterPreview() {
    if (!ready) return;
    if (attempt.current && !attemptMatchesGifts(attempt.current, gifts) && !await resolveAttemptBeforeReplacement()) {
      if (attempt.current) setStep("preview");
      return;
    }
    if (!attempt.current) {
      try { attempt.current = newAttempt(gifts, recipient, lang); attempt.current.allowEarlyStart = startEarly === true; }
      catch (error) { console.error("Could not start gift preparation:", error); setStep("preview"); return; }
    } else if (!attempt.current.payload) {
      attempt.current.recipient = recipient;
      attempt.current.language = lang;
      attempt.current.allowEarlyStart = startEarly === true;
    }
    // Background pre-upload: errors (including quota) must not interrupt
    // preview. Confirming the wrap awaits/resumes this same preparation and
    // surfaces the existing error/paywall flow there.
    void prepareAttempt(attempt.current).catch(error => console.error("Gift pre-upload did not finish:", error));
    setStep("preview");
  }
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    fetch("/api/profile").then(async response => {
      if (!response.ok) throw new Error("無法讀取名字。");
      const data = await response.json();
      let pending: string | null = null;
      try { pending = sessionStorage.getItem("digixmas-pending-name"); } catch { /* Enter the name after sign-in instead. */ }
      if (pending?.trim()) {
        const saved = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: pending.trim() }) });
        if (!saved.ok) throw new Error("無法儲存名字。");
        data.name = (await saved.json()).name;
      }
      try { sessionStorage.removeItem("digixmas-pending-name"); } catch { /* Storage may be unavailable. */ }
      return data;
    })
      .then(data => { if (active) { setProfileName(data.name); setProfileLoaded(true); } })
      .catch(error => { if (active) setProfileError(error.message); });
    return () => { active = false; };
  }, [signedIn]);
  async function saveProfile() {
    const name = nameInput.trim();
    if (!name) { setProfileError(w("請填寫你的名字。", "Please enter your name.")); return; }
    try {
      const response = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      if (!response.ok) throw new Error(w("無法儲存名字，請再試一次。", "Could not save your name. Please try again."));
      const result = await response.json();
      setProfileName(result.name); setProfileError("");
    } catch (error) { setProfileError(error instanceof Error ? error.message : "無法儲存名字。"); }
  }
  useEffect(() => {
    if (step !== "dashboard") return;
    // Returning to the workshop re-reads the counter, so a promo claimed on the
    // landing page (or a calendar just sent) is reflected without a reload.
    if (visitedDashboard.current) refreshQuota();
    visitedDashboard.current = true;
    let active = true;
    fetch(`/api/dashboard?timezone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`)
      .then(async response => { if (!response.ok) throw new Error(response.status === 401 ? "請先返回首頁登入。" : "無法讀取工作坊。"); return response.json(); })
      .then(data => { if (active) { setDashboard(data); setDashboardError(""); } })
      .catch(error => { if (active) { setDashboard(null); setDashboardError(error.message); } });
    return () => { active = false; };
  }, [step, refreshQuota]);
  const ready = gifts.every(Boolean);
  const startEdit = (i: number, kind: Kind = "letter") => { setNewKind(kind); setEditing(i); setError(""); };
  const addGift = (kind: Kind) => { const i = hintIndex !== null && !gifts[hintIndex] ? hintIndex : gifts.findIndex(g => !g); if (i < 0) { setError(w("七份禮物已填滿；點選圓形可修改。", "All seven gifts are filled. Select one to edit.")); return; } setHintIndex(null); startEdit(i, kind); };
  const swap = (a:number,b:number) => {if(a===b||b<0||b>=7)return;const next=[...gifts];[next[a],next[b]]=[next[b],next[a]];updateGifts(next);};
  const move = (i: number, delta: number) => { const j=i+delta; if(j<0||j>=7)return; const next=[...gifts]; [next[i],next[j]]=[next[j],next[i]]; updateGifts(next); };
  const checkoutLock = useRef(false);
  async function startUnlock() {
    if (currentMode() === "closed") { setPayError(closedMessage); return; }
    if (checkoutLock.current) return;
    checkoutLock.current = true;
    try {
      if (wechat) {
        setPayPending(true); setPayError("");
        try {
          const result = await wechatCheckout(accountEmail, "start");
          if (result === "available") await checkPaidAndContinue();
          else if (result === "check") setPayOpened(true);
        } catch {
          setPayError(w("無法啟動微信支付，請在微信內重試", "Open this page in WeChat and retry"));
        } finally { setPayPending(false); }
      } else await openCheckout();
    } finally {
      checkoutLock.current = false;
    }
  }
  async function openCheckout() {
    setPayPending(true); setPayError(""); setPayOpened(false);
    // 幣別跟按鈕上顯示的價格走：中文介面按鈕寫 NT$88 就送 twd，英文介面
    // 寫 US$2.99 就送 usd。沒這一步，Polar 會依訪客 IP 定價，北京 IP 的
    // 中文使用者會在結帳頁看到 US$2.99，跟按鈕對不上，也永遠測不到 NT$88。
    const result = await startPolarCheckout(lang === "zh" ? "twd" : "usd");
    // 結帳頁開在新分頁：做好的七份禮物只存在這個分頁的狀態裡，整頁跳走
    // 就會不見。付完回來再按一次確認打包即可，不用重做。
    if (result.ok) { window.open(result.url, "_blank", "noopener"); setPayOpened(true); setPayPending(false); return; }
    setPayError(result.reason === "season-closed" ? closedMessage : result.reason === "unavailable"
      ? w("目前無法付款，請稍後再試。", "Payments are unavailable right now. Please try again later.")
      : result.reason === "login"
        ? w("登入已過期。請使用原帳號重新登入，再回來解鎖。", "Your session has expired. Sign in with the same account and come back to unlock.")
        : w("目前無法開始付款，請稍後再試。", "We couldn’t start the payment. Please try again later."));
    setPayPending(false);
  }
  /**
   * 付完從結帳分頁回來後，重新讀一次額度：webhook 可能還在路上，沒看到
   * 付款就只是讓對話框顯示「再等一下重試」，不會把人卡住。回傳 true 時
   * 帳號已經能做日曆了：從工作坊來的就直接進編輯器，從包裝流程來的就
   * 回到預覽頁、再按一次確認打包即可（那份禮物還在手上）。
   */
  async function checkPaidAndContinue(): Promise<boolean> {
    refreshQuota();
    let canMake = false;
    try {
      if (wechat) await wechatCheckout(accountEmail, "check");
      const response = await fetch("/api/account/quota", { cache: "no-store" });
      if (response.ok) {
        const data = await response.json();
        canMake = (data?.limit === null && data?.remaining === null) || data?.exempt === true || (Number.isSafeInteger(data?.remaining) && data.remaining > 0);
      }
    } catch { /* A failed re-read is a retry, not a verdict. */ }
    if (!canMake) return false;
    setUnlockOpen(false); setPayOpened(false);
    if (unlockFrom === "dashboard") void openEditor();
    return true;
  }
  async function sendGifts() {
    if (sendLock.current) return;
    if (!recipient.trim() || !ready) { setWrapError("incomplete"); return; }
    sendLock.current = true; setSending(true); setWrapError(null);
    if (attempt.current && !attemptMatchesGifts(attempt.current, gifts) && !await resolveAttemptBeforeReplacement()) {
      setWrapError("unconfirmed");
      sendLock.current = false; setSending(false); return;
    }
    if (!attempt.current) {
      try { attempt.current = newAttempt(gifts, recipient, lang); attempt.current.allowEarlyStart = startEarly === true; }
      catch (error) { console.error("Could not start gift submission:", error); setWrapError("other"); sendLock.current = false; setSending(false); return; }
    } else if (!attempt.current.payload) {
      // Recipient/language are finalize-time fields, so edits made while
      // media was pre-uploading are picked up here.
      attempt.current.recipient = recipient;
      attempt.current.language = lang;
      attempt.current.allowEarlyStart = startEarly === true;
    }
    setAttemptActive(true);
    // Keep the confirmation dialog open while the request is in flight so any
    // failure message has somewhere to appear. Closing it up front (the old
    // behaviour) hid the alert and left the user staring at a blank preview.
    let link: string;
    try { link = await submitAttempt(attempt.current); }
    catch (error) {
      console.error("Gift submission failed:", error);
      const kind = error instanceof SubmissionError ? error.kind : "other";
      // A missing/closed row means the attempt cannot be reused. Quota is
      // the exception: no row/media was created, and keeping the same attempt
      // lets the sender pay, return, and confirm without losing the gifts.
      if (error instanceof SubmissionError && error.attemptDropped && kind !== "quota" && attempt.current && attemptCanDiscard(attempt.current)) { attempt.current = null; setAttemptActive(false); }
      setWrapError(kind);
      // Only an exhausted allowance swaps to its own dedicated dialog; every
      // other failure keeps this dialog open with the matching retry/back text.
      if (kind === "quota") { setWrapOpen(false); showPaywall("wrap"); }
      sendLock.current = false; setSending(false); return;
    }
    setUrl(link);
    attempt.current = null; setAttemptActive(false);
    try {
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setWrapped(true);
        await new Promise(resolve => window.setTimeout(resolve, 900));
      }
    } catch (error) { console.error("Gift wrap animation failed:", error); }
    finally {
      setWrapped(false); setWrapOpen(false); setStep("share");
      sendLock.current = false; setSending(false);
      // The send just consumed one credit; refresh so the workshop shows the
      // new "made / left" numbers the moment the user returns to it.
      refreshQuota();
    }
  }
  async function returnToEditing() {
    if (!attempt.current || sendLock.current) return;
    if (!window.confirm(w("要結束這次送出並返回修改嗎？", "Close this attempt and return to editing?"))) return;
    sendLock.current = true; setSending(true); setError("");
    try {
      const result = await closeAttempt(attempt.current);
      if (result === "succeeded") { setUrl(await submitAttempt(attempt.current)); setStep("share"); }
      else setStep("order");
      attempt.current = null; setAttemptActive(false);
      setQuotaOpen(false); setWrapError(null);
    } catch (error) { console.error("Could not close gift submission:", error); setAttemptActive(true); setError(error instanceof SubmissionError && error.kind === "login" ? w("登入已過期。請使用原帳號重新登入，並到工作坊查看送出狀態。", "Your session has expired. Sign in with the same account and check your workshop.") : w("送出狀態尚未確認，請稍後再試。", "The result is not confirmed. Please try again.")); }
    finally { sendLock.current = false; setSending(false); }
  }
  function openInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const link = new URL(inviteInput.trim(), window.location.origin);
      if (link.origin !== window.location.origin) throw new Error("invalid");
      // A promo link belongs to the unlock flow, not the gift flow: send the
      // visitor to the promo landing page so they claim there (and come back to
      // a refreshed workshop). Plain gift links keep working exactly as before.
      if (/^\/promo\/[^/]+\/?$/.test(link.pathname)) { window.location.href = link.pathname + link.search; return; }
      if (!/^\/(?:gift|received)\/[^/]+\/?$/.test(link.pathname)) throw new Error("invalid");
      window.location.assign(link.pathname + link.search);
    } catch {
      setInviteError(w("請輸入本站的禮物或優惠連結。", "Enter a gift or promo link from this site."));
    }
  }

  return <main className="studio v14-sender" data-lang={lang} lang={lang === "zh" ? "zh-Hant" : "en"}><div className="studio-inner">{step !== "dashboard" && step !== "order" && step !== "preview" && step !== "share" && step !== "sent" && environment !== "production" && <p className="demo-label">{environment === "preview" ? w("隔離測試站 · 請僅使用假資料", "Isolated preview · Use sample data only") : w("本機測試 · 請僅使用假資料", "Local test · Use sample data only")}</p>}
    {step === "dashboard" && (
      <WorkshopDashboard name={profileName} dashboard={dashboard} dashboardError={dashboardError}
        canCreate={canCreate} creationClosed={closed}
        accountEmail={accountEmail}
        quota={quota}
        signOutControl={signOutControl}
        profileSetup={<>
          {signedIn && profileLoaded && !profileName && <div>
            <label htmlFor="profile-name">{w("你的名字", "Your name")}</label>
            <input id="profile-name" maxLength={80} value={nameInput} onChange={event => setNameInput(event.target.value)} />
            <button type="button" onClick={() => void saveProfile()}>{w("儲存名字", "Save name")}</button>
          </div>}
          {profileError && <p role="alert">{profileError}</p>}
        </>}
        notices={closed ? <p role="status">{closedMessage}</p> : null} onCreate={enterCreation}
        onPreview={key => { setSentCode(key); setStep("sent"); }}
        inviteInput={inviteInput} inviteError={inviteError} onClaim={openInvite}
        onInviteChange={value => { setInviteInput(value); setInviteError(""); }}
      />
    )}
    {step === "edit" && <GiftWorkshop gifts={gifts} selected={hintIndex} error={error}
      onBack={() => void leaveEditor()} onSelect={i => gifts[i] ? startEdit(i) : setHintIndex(i)}
      onDelete={i => updateGifts(gifts.map((gift, index) => i === index ? null : gift))}
      onPhoto={() => addGift("photo")} onLetter={() => addGift("letter")}
      onTrinket={() => setTrinketOpen(true)} onNext={() => { if (ready) { setError(""); setStep("order"); } }}
    />}
    {step === "order" && <ArrangeGifts packed={mode === "packed"} startEarly={startEarly} onStartEarly={setStartEarly} gifts={gifts} names={names}
      onBack={() => setStep("edit")} onNext={() => void enterPreview()}
      onSwap={swap} onMove={move} onShuffle={() => updateGifts(shuffle(gifts))}
    />}
    {step === "preview" && <SenderPreview startEarly={startEarly === true} gifts={gifts} names={names} view={view} onView={setView}
      recipient={recipient} onRecipient={value => { setRecipient(value); if (attempt.current && !attempt.current.payload) attempt.current.recipient = value; }} error={error}
      pending={sending && !wrapOpen} retry={attemptActive && !wrapOpen && !sending}
      onBack={() => setStep("order")}
      onWrap={() => { setError(""); setWrapError(null); setPayError(""); setWrapOpen(true); }}
      onCloseAttempt={() => void returnToEditing()} onCheckStatus={() => void checkSubmissionStatus()}
    />}
    {step === "sent" && signedIn && <SentCalendar key={accountEmail} code={sentCode} names={names}
      onBack={() => { setSentCode(""); setStep("dashboard"); }} />}
    {step === "share" && <ShareCalendar url={url} onBack={() => setStep("dashboard")} />}
    {step === "preview" && wrapOpen && <WrapConfirmation
      onCancel={() => { if (!sending) { setWrapOpen(false); setWrapError(null); } }}
      onBack={() => { if (sending) return; setWrapOpen(false); setWrapError(null); void returnToEditing(); }}
      onConfirm={() => void sendGifts()} sending={sending} wrapped={wrapped}
      onUnlock={!wechat && billingEnabled && wrapError === "quota" ? () => void startUnlock() : undefined} unlockPending={payPending} unlockError={payError}
      error={wrapError === "season-closed" ? closedMessage
          : wrapError === "incomplete" ? w("請完成七份禮物並填寫收件人名字。", "Complete all seven gifts and enter the recipient’s name.")
        : wrapError === "login" ? w("登入已過期。請使用原帳號重新登入，並到工作坊查看送出狀態。", "Your session has expired. Sign in with the same account and check your workshop.")
        : wrapError === "name" ? w("請回到工作坊儲存你的名字，再確認打包。", "Save your name in your workshop, then confirm the wrap again.")
        : wrapError === "media" ? w("照片或錄音還在處理中，請稍後再試。", "Your photo or recording is still processing. Please try again shortly.")
        : wrapError === "recording" ? w("這段錄音無法使用（可能錄太長了），請回去重新錄一次。", "This recording can’t be used — it may be too long. Please record it again.")
        : wrapError === "rejected" ? w("這份照片或錄音無法使用，請回去重新選擇。", "This photo or recording couldn’t be accepted. Please choose another one.")
        : wrapError === "closed" ? w("這次送出已結束，請返回修改後重新送出。", "This attempt has been closed. Please return to editing and send again.")
        : wrapError === "missing-media" ? w("找不到照片或錄音，請結束這次送出後重新選擇。", "We couldn’t find your photo or recording. Close this attempt and select it again.")
        : wrapError === "connection" ? w("連線暫時不穩，送出結果尚未確認。請稍後重試，或到工作坊查看狀態。", "The connection is unavailable and the result is not yet confirmed. Please retry or check your workshop.")
        : wrapError === "unconfirmed" ? w("送出結果尚未確認。請稍後重試，或到工作坊查看狀態。", "The result is not yet confirmed. Please retry or check your workshop.")
        : wrapError === "quota" ? wechat && billingEnabled ? w("請用微信支付解鎖後再確認打包", "Use WeChat Pay to unlock, then confirm again") : billingEnabled
          ? w("免費額度已用完。付一次即可無限建立日曆；付款會在新分頁開啟，這份禮物不會不見，付完回來再按一次確認打包。", "You’ve used your free calendar. Pay once for unlimited calendars — payment opens in a new tab, so this gift stays here. Come back and confirm the wrap after paying.")
          : w("免費額度已用完。這份日曆還在你手上；用優惠連結解鎖後，再回來確認打包。", "You’ve used your free calendar. This calendar is still yours — unlock with a promo link, then come back and confirm the wrap.")
        : wrapError === "other" ? w("暫時無法完成送出。請稍後重試，或到工作坊查看狀態。", "We couldn’t complete the request. Please retry or check your workshop.") : ""}
    />}
    {quotaOpen && <QuotaExceededDialog
      onClose={() => { setQuotaOpen(false); setWrapError(null); }}
      recovery={unlockFrom === "wrap" ? {
        onReturnToEditing: () => {
          setQuotaOpen(false);
          setWrapError(null);
          if (attempt.current) void returnToEditing();
          else setStep("order");
        },
        onUnlock: () => { setQuotaOpen(false); setUnlockOpen(true); },
      } : undefined} />}
    {!closed && unlockOpen && <UnlockDialog billingEnabled={billingEnabled} wechat={wechat} onClose={() => { setUnlockOpen(false); setPayOpened(false); refreshQuota(); }}
      onClaimPromo={token => {
        const path = `/promo/${encodeURIComponent(token)}`;
        // Keep the draft and any registered submission in the original tab.
        if (unlockFrom === "wrap") window.open(path, "_blank", "noopener");
        else window.location.assign(path);
      }}
      onPaidUnlock={() => void startUnlock()} paidPending={payPending} paidError={payError}
      paidOpened={payOpened} onCheckPaid={checkPaidAndContinue} />}
    {trinketOpen && <GiftDialog title={w("選個小東西", "Pick a trinket")} variant="trinket-menu"
      onClose={() => setTrinketOpen(false)}>
      <p className="v15-editor-line">{w("每個都可以互動，\n點開試試看吧！", "Each has a little trick.\nTap to discover it!")}</p>
      <div className="v15-trinket-options">
        {(["bear","snow","ginger"] as const).map(kind => (
          <button type="button" key={kind} onClick={() => { setTrinketOpen(false); addGift(kind); }}>
            <img src={`/v14/final-art/${kind === "bear" ? "teddybear.webp" : kind === "snow" ? "snow-globe.webp" : "cookie-gingerbread-04.webp"}`} alt="" />
            {names[kind]}
          </button>
        ))}
      </div>
    </GiftDialog>}
    {editing !== null && <GiftEditor testMode={environment !== "production"} key={editing} index={editing} initial={gifts[editing] ?? emptyGift(newKind)} onCancel={()=>setEditing(null)} onSave={gift=>{updateGifts(gifts.map((g,i)=>i===editing?gift:g));setEditing(null)}} onDelete={()=>{updateGifts(gifts.map((g,i)=>i===editing?null:g));setEditing(null)}}/>}
  </div></main>;
}
