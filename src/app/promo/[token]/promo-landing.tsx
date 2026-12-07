"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Controls, useWords } from "../../studio/controls";
import StitchedButton from "../../studio/stitched-button";
import SenderLogin, { ModalClose } from "../../sender-landing/sender-login";
import shell from "../../sender-landing/sender-landing.module.css";
import type { DisplayEnvironment } from "@/lib/display-environment";
import "../../studio/gift-workshop.css";
import "../../gift/[token]/claim-landing.css";
import "./promo-landing.css";

// Mirrors the API's answer. `bonusCalendars` is what the link is worth, shown
// before it is claimed so the visitor knows what they're getting.
type State = "valid" | "expired" | "claimed" | "claimed-by-you" | "invalid" | "unavailable" | "account-already-used";
type Status = { state: State; bonusCalendars: number | null };

const BONUS = 2;

export default function PromoLanding({ token, initial, environment }: {
  token: string; initial: Status; environment: DisplayEnvironment;
}) {
  return <Controls><PromoContent token={token} initial={initial} environment={environment} /></Controls>;
}

function PromoContent({ token, initial, environment }: {
  token: string; initial: Status; environment: DisplayEnvironment;
}) {
  const { lang, w } = useWords();
  const [status, setStatus] = useState<Status>(initial);
  const [who, setWho] = useState<{ email: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [loginOpen, setLoginOpen] = useState(false);
  const router = useRouter();
  const login = useRef<HTMLDialogElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const confirmTitle = useId();
  const returnUrl = `/promo/${token}`;
  const bonus = status.bonusCalendars ?? BONUS;
  const total = 1 + bonus;

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/promo/status", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }),
      });
      if (!response.ok) {
        // A 503 (database unreachable) is transient, not a bad link; show the
        // retry state rather than keeping a stale "invalid"/old status.
        if (response.status === 503) setStatus({ state: "unavailable", bonusCalendars: null });
        return;
      }
      const next = await response.json();
      if (next?.state) setStatus({ state: next.state, bonusCalendars: next.bonusCalendars ?? null });
    } catch { setStatus({ state: "unavailable", bonusCalendars: null }); }
  }, [token]);

  // Session is read once so a signed-in visitor sees the claim action without
  // leaving the page; status is refreshed so "claimed-by-you" can surface.
  useEffect(() => {
    let active = true;
    fetch("/api/auth/session")
      .then(response => response.ok ? response.json() : null)
      .then(session => {
        if (!active) return;
        const email = session?.user?.email;
        if (typeof email === "string" && email) { setWho({ email }); void reload(); }
      })
      .catch(() => { /* Stay in the signed-out view. */ });
    return () => { active = false; };
  }, [reload]);

  async function claim() {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/promo/claim", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }),
      });
      const result = await response.json().catch(() => ({ state: "invalid" }));
      if (response.ok && (result.state === "claimed" || result.state === "claimed-by-you")) {
        setStatus({ state: "claimed-by-you", bonusCalendars: result.bonusCalendars ?? bonus });
        confirm.current?.close();
        return;
      }
      if (response.status === 401) { setWho(null); confirm.current?.close(); setMessage(w("登入已過期，請重新登入。", "Your session expired. Please sign in again.")); return; }
      // 503 means the claim could not be completed right now -- not that the
      // link is invalid. Keep the link state and invite a retry.
      if (response.status === 503) { confirm.current?.close(); setMessage(w("暫時無法完成領取，請稍後再試一次。", "We couldn't claim it right now. Please try again shortly.")); return; }
      setStatus({ state: result.state ?? "invalid", bonusCalendars: status.bonusCalendars });
      confirm.current?.close();
    } catch {
      setMessage(w("連線不穩，請再試一次。", "Connection problem. Please try again."));
    } finally { setBusy(false); }
  }

  function openClaim() {
    if (!who) { setLoginOpen(true); if (!login.current?.open) login.current?.showModal(); return; }
    if (!confirm.current?.open) confirm.current?.showModal();
  }

  const signedIn = Boolean(who);
  const claimable = status.state === "valid";

  let heading: React.ReactNode;
  let body: React.ReactNode;
  let action: React.ReactNode;

  if (status.state === "claimed-by-you") {
    heading = <><span>{w("領取成功！", "All claimed!")}</span></>;
    body = <p className="promo-line" role="status">{w(`你現在可以做 ${total} 份日曆`, `You can now make ${total} calendars`)}</p>;
    action = <StitchedButton onClick={() => router.push("/studio")}>{w("開始做日曆", "Start making calendars")}</StitchedButton>;
  } else if (status.state === "expired") {
    heading = <><span>{w("這個連結過期了", "This link has expired")}</span></>;
    body = <p className="promo-line">{w("請向給你連結的人索取新的連結。", "Ask whoever shared it with you for a new link.")}</p>;
    action = <StitchedButton onClick={() => router.push("/studio")}>{w("前往我的工作坊", "Go to my workshop")}</StitchedButton>;
  } else if (status.state === "claimed") {
    heading = <><span>{w("這個連結已被領取", "This link was already claimed")}</span></>;
    body = <p className="promo-line">{w("一個連結只能領取一次。", "Each link can only be claimed once.")}</p>;
    action = <StitchedButton onClick={() => router.push("/studio")}>{w("前往我的工作坊", "Go to my workshop")}</StitchedButton>;
  } else if (status.state === "account-already-used") {
    heading = <><span>{w("這個帳號已經領過優惠", "This account already claimed a bonus")}</span></>;
    body = <p className="promo-line">{w("每個 Google 帳號只能領取一次 promo。", "Each Google account can claim a promo once.")}</p>;
    action = <StitchedButton onClick={() => router.push("/studio")}>{w("前往我的工作坊", "Go to my workshop")}</StitchedButton>;
  } else if (status.state === "unavailable") {
    // Transient: the link may well be fine. Invite a retry, not a "bad link".
    heading = <><span>{w("暫時無法確認這個連結", "We can't check this link right now")}</span></>;
    body = <p className="promo-line">{w("連線或伺服器暫時不通，連結本身可能沒有問題。請稍後再試一次。", "The connection or server is briefly unavailable -- the link itself may be fine. Please try again shortly.")}</p>;
    action = <StitchedButton disabled={busy} onClick={() => void reload()}>{w("重新確認", "Try again")}</StitchedButton>;
  } else if (status.state === "invalid") {
    heading = <><span>{w("找不到這個連結", "This link doesn't work")}</span></>;
    body = <p className="promo-line">{w("請確認網址是否完整，或向分享的人索取新連結。", "Check that the address is complete, or ask for a fresh link.")}</p>;
    action = <StitchedButton onClick={() => router.push("/")}>{w("回到首頁", "Back to home")}</StitchedButton>;
  } else if (!signedIn) {
    heading = <><span>{w("先登入，", "Sign in first,")}</span><span>{w("再領取 2 個名額", "then claim 2 slots")}</span></>;
    body = <p className="promo-line">{w("請先用 Google 登入，再領取", "Sign in with Google to claim")}</p>;
    action = <StitchedButton disabled={busy} onClick={openClaim}>{w("用 Google 登入", "Sign in with Google")}</StitchedButton>;
  } else {
    heading = <><span>{w(`送你 ${bonus} 個`, `Here's ${bonus} extra`)}</span><span>{w("額外免費名額", "free calendar slot" + (bonus === 1 ? "" : "s"))}</span></>;
    body = <p className="promo-line">{w(`領取後，你總共可以做 ${total} 份日曆。`, `After claiming, you can make ${total} calendars in total.`)}</p>;
    action = <StitchedButton disabled={busy} onClick={openClaim}>{w("領取 2 個額外免費名額", "Claim 2 extra free calendar slots")}</StitchedButton>;
  }

  return <main className={`${shell.shell} gift-workshop r01-claim promo-claim`} lang={lang === "zh" ? "zh-Hant" : "en"}>
    <div className="v15-frame" aria-hidden="true"><i /><i /><i /><i /></div>
    <div className="studio r01-content promo-content" data-state={status.state}>
      {environment !== "production" && <p className="demo-label">{environment === "preview" ? w("隔離測試站 · 請僅使用假資料", "Isolated preview · Use sample data only") : w("本機測試 · 請僅使用假資料", "Local test · Use sample data only")}</p>}
      <header><div className="r01-title promo-title"><h1>{heading}</h1></div></header>
      {body}
      {!claimable && message && <p className="promo-status" role="status">{message}</p>}
      {claimable && signedIn && <PromoArt />}
      {action}
      {claimable && message && <p className="promo-status" role="alert">{message}</p>}
    </div>
    <SenderLogin dialog={login} open={loginOpen} onClose={() => setLoginOpen(false)} redirectTo={returnUrl} />
    {who && <dialog ref={confirm} className={shell.login} aria-labelledby={confirmTitle}
      onCancel={event => { if (busy) event.preventDefault(); }}
      onClick={event => { if (event.target === event.currentTarget && !busy) confirm.current?.close(); }}>
      <div className={`${shell.loginPanel} r02-confirmation`}>
        <ModalClose label={w("關閉", "Close")} disabled={busy} onClick={() => confirm.current?.close()} />
        <h2 id={confirmTitle}>{w("確認帳號", "Is this you?")}</h2>
        <div className="r02-account">
          <p>{w("目前登入帳號", "Signed in as")}</p>
          <p>{who.email}</p>
          <p>{w("每個帳號只能領取一次 promo", "Each account can claim one promo")}</p>
        </div>
        <div className="studio r02-actions"><StitchedButton disabled={busy} onClick={() => void claim()}>{w("領取 2 個額外免費名額", "Claim 2 extra free calendar slots")}</StitchedButton></div>
        <button type="button" className={`${shell.close} r02-switch`} disabled={busy} onClick={async () => {
          try { await signIn("google", { redirectTo: returnUrl }, { prompt: "select_account" }); }
          finally { /* navigation is in flight */ }
        }}>{w("切換帳號", "Switch account")}</button>
        {message && <p role="alert">{message}</p>}
      </div>
    </dialog>}
  </main>;
}

/** A small calendar stack, the same gingerbread drawing used by the gift page. */
function PromoArt() {
  const { w } = useWords();
  return <div className="promo-art" role="img" aria-label={w("聖誕倒數日曆", "Christmas countdown")}>
    <img src="/v14/receiver-claim-house.png" alt="" />
  </div>;
}
