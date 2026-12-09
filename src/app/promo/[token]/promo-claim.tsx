"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Controls, useWords } from "../../studio/controls";
import GoogleEntry from "../../studio/google-entry";
import StitchedButton from "../../studio/stitched-button";
import styles from "./promo.module.css";

const results = {
  success: ["太棒了！", "Sweeet!", "可以多做 2 份聖誕倒數日曆囉", "Two extra calendars are yours"],
  expired: ["哎呀！", "Oh crumbs!", "這個連結已經過期囉", "This link has expired"],
  claimed: ["晚了一點點！", "A little\ntoo late!", "這份小驚喜已經被領走囉", "Someone has already claimed this gift"],
  "account-already-used": ["已經領取囉！", "You're all set!", "你已經領過這份小驚喜囉", "You've already claimed your extra calendars"],
  invalid: ["哎呀！", "Oopsie!", "這個連結好像不太對", "This link doesn't seem to be right"],
} as const;

type Result = keyof typeof results;
type Feedback = "retry" | "login" | "reward";

export default function PromoClaim(props: { token: string; signedIn: boolean }) {
  return <main className={styles.page}><Controls workshopIcons><Claim {...props} /></Controls></main>;
}

function OpticalLine({ text }: { text: string }) {
  const line = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const element = line.current;
    const canvas = document.createElement("canvas").getContext("2d");
    if (!element || !canvas) return;
    let active = true;

    function align() {
      if (!active || !element || !canvas) return;
      const font = getComputedStyle(element);
      canvas.font = `${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
      const metrics = canvas.measureText(text);
      const offset = element.offsetHeight > parseFloat(font.lineHeight) + 1
        ? 0
        : (metrics.width + metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2;
      element.style.setProperty("--optical-offset", `${offset}px`);
    }

    const observer = new ResizeObserver(align);
    observer.observe(element);
    void document.fonts.ready.then(align);
    align();
    return () => { active = false; observer.disconnect(); };
  }, [text]);

  return <span className={styles.opticalLine} ref={line}>{text}</span>;
}

function Claim({ token, signedIn }: { token: string; signedIn: boolean }) {
  const { lang, w } = useWords();
  const router = useRouter();
  const [result, setResult] = useState<Result | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<"loading" | "valid" | "unavailable">("loading");
  const [statusAttempt, retryStatus] = useState(0);
  const inFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const returnPath = `/promo/${encodeURIComponent(token)}`;

  useEffect(() => {
    const controller = new AbortController();
    async function readStatus() {
      try {
        const response = await fetch("/api/promo/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          signal: controller.signal,
        });
        const body = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) { setStatus("unavailable"); return; }
        switch (body?.state) {
          case "valid":
            setStatus("valid");
            break;
          case "claimed-by-you":
            if (body.bonusCalendars === 2) setResult("success");
            else { setStatus("valid"); setFeedback("reward"); }
            break;
          case "expired":
          case "invalid":
          case "claimed":
            setResult(body.state);
            break;
          default:
            setStatus("unavailable");
        }
      } catch {
        if (!controller.signal.aborted) setStatus("unavailable");
      }
    }
    void readStatus();
    return () => controller.abort();
  }, [token, statusAttempt]);

  async function claim() {
    if (!signedIn || inFlight.current || result || feedback === "reward") return;
    inFlight.current = true;
    setPending(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/promo/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await response.json();
      if (response.ok && (body?.state === "claimed" || body?.state === "claimed-by-you")) {
        // An idempotent claim may omit the bonus; re-read the confirmed status.
        if (body.bonusCalendars === 2) showResult("success");
        else if (body.state === "claimed-by-you" && body.bonusCalendars == null) {
          setStatus("loading");
          retryStatus(attempt => attempt + 1);
        } else setFeedback("reward");
      } else if (response.status === 409 && (body?.state === "claimed" || body?.state === "account-already-used")) {
        showResult(body.state);
      } else if (response.status === 410 && body?.state === "expired") {
        showResult("expired");
      } else if ([400, 404].includes(response.status) && body?.state === "invalid") {
        showResult("invalid");
      } else if (response.status === 401) {
        setFeedback("login");
      } else {
        setFeedback("retry");
      }
    } catch {
      setFeedback("retry");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function showResult(next: Result) {
    setResult(next);
    heading.current?.focus();
  }

  const gift = <Image className={styles.gift} src="/v14/promo-gift.png" width={144} height={144} alt="" />;
  const words = result && results[result];
  const success = result === "success";
  const workshop = w("前往我的工作坊", "To my workshop");
  const feedbackMessage = feedback === "retry" ? w("無法完成領取，請再試一次。", "Could not claim the gift. Please try again.")
    : feedback === "login" ? w("請重新登入後再試一次。", "Please sign in again to continue.")
    : feedback === "reward" ? w("請到工作坊查看可製作數量。", "Check your workshop for your available calendars.")
    : null;

  return <div className={styles.shell} lang={lang === "zh" ? "zh-Hant" : "en"}>
    <div className={styles.frame} aria-hidden="true"><i /><i /><i /><i /></div>
    <Image className={styles.logo} src="/v14/sender-landing/title.webp" alt="DigiXmas" width={104} height={32} />
    <div className={styles.center}>
      {!result && status !== "valid" ? <section className={styles.group}>
        <p role="status">{status === "loading" ? w("正在確認連結…", "Checking the link…")
          : w("目前無法確認連結，請再試一次。", "Could not check this link. Please try again.")}</p>
        {status === "unavailable" && <div className={styles.action}>
          <StitchedButton standalone onClick={() => { setStatus("loading"); retryStatus(attempt => attempt + 1); }}>
            {w("再試一次", "Try again")}
          </StitchedButton>
        </div>}
      </section> : <section className={styles.group} data-invitation={!result} aria-labelledby="promo-heading">
        {success && gift}
        <h1 id="promo-heading" ref={heading} tabIndex={-1}>
          {words ? w(words[0], words[1]).split("\n").map(line => <OpticalLine key={line} text={line} />) : w("免費多做 2 份\n聖誕倒數日曆！", "Make two more calendars on us!")}
        </h1>
        {!result && gift}
        <div className={styles.message}>
          <p>{words ? <OpticalLine text={w(words[2], words[3])} /> : w("謝謝你和我們一起\n分享聖誕的快樂 ♡", "Thanks for spreading\nthe Christmas cheer with us ♡")}</p>
          {!result && <p lang="en" className={styles.signature}>— Jolene &amp; Melody</p>}
        </div>
        <div className={styles.action} aria-busy={pending}>
          {result ? success || result === "account-already-used"
            ? <StitchedButton standalone onClick={() => router.push("/studio")}>{workshop}</StitchedButton>
            : <Link className={`${styles.secondary} ${styles.backHome}`} href="/">{w("回到 DigiXmas", "Back to DigiXmas")}</Link>
            : !signedIn || feedback === "login" ? <GoogleEntry variant="standalone" redirectTo={returnPath} />
            : feedback === "reward" ? <Link className={styles.secondary} href="/studio">{workshop}</Link>
            : <StitchedButton standalone disabled={pending} onClick={() => void claim()}>
              {w("領取驚喜！", "Claim my gift!")}
            </StitchedButton>}
        </div>
        <span className={styles.srOnly} role="status">{pending ? w("正在領取…", "Claiming…") : ""}</span>
        {feedbackMessage && <p className={styles.status} role="status">{feedbackMessage}</p>}
      </section>}
    </div>
  </div>;
}
