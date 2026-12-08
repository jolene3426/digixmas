"use client";

import Image from "next/image";
import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { useWords } from "./controls";
import styles from "./workshop-dashboard.module.css";
import { QuotaLine, type QuotaInfo } from "./quota-display";

export type DashboardData = {
  sent: {
    id: string;
    status: string;
    recipientName: string;
    shareKey: string;
    refunded: boolean;
    deactivated: boolean;
  }[];
  received: { id: string; recipientName: string; senderName?: string | null; todayUnopened: boolean }[];
};

type Props = {
  name: string | null;
  accountEmail?: string | null;
  signOutControl: ReactNode;
  profileSetup: ReactNode;
  notices: ReactNode;
  quota: QuotaInfo | null;
  dashboard: DashboardData | null;
  dashboardError: string;
  canCreate: boolean;
  inviteInput: string;
  inviteError: string;
  onCreate: () => void;
  onUnlock: () => void;
  onShare: (key: string) => void;
  onInviteChange: (value: string) => void;
  onClaim: (event: FormEvent<HTMLFormElement>) => void;
};

// Centers and transforms from S03-merged-settings.json; box dimensions from s03-review.js.
const decor = [
  [357.6, 348.9, 127.80826271186442, 61.5703125, 0.86, -25, 1.0],
  [36.6, 800, 74.10381355932203, 99.427734375, 1.06, 0, 1.0],
  [355.7526, 540, 99.4989406779661, 74.05078125, 1.0, 15, 1.0],
  [361.5, 158.2, 49.95762711864406, 64.06640625, 1.0, 0, 1.0],
  [114.4862, 51.7939, 228.97245762711864, 103.587890625, 1.0, 0, 1.0],
  [358.6541, 779.6133, 68.6917372881356, 94.8515625, 1.0, 0, 1.0],
  [40.5, 690.6, 83.6790254237288, 62.818359375, 1.0, 0, 1.0],
];

function Stitch({ color = "currentColor", radius = 20 }: { color?: string; radius?: number }) {
  return <svg className={styles.stitch} aria-hidden="true">
    <rect width="100%" height="100%" rx={radius} fill="none" stroke={color}
      strokeWidth="1.2" strokeDasharray="6 5" />
  </svg>;
}

function WorkshopTitle({ title, lang }: { title: string; lang: "zh" | "en" }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const element = heading.current;
    if (!element || !("ResizeObserver" in window)) return;
    const canvas = document.createElement("canvas").getContext("2d");
    if (!canvas) return;
    let active = true;

    function fit() {
      if (!active || !element || !canvas || !element.clientWidth) return;
      const font = getComputedStyle(element);
      const phrase = title.split("\n").at(-1) ?? title;
      const target = element.clientWidth * .97;
      let low = 1;
      let high = lang === "zh" ? 36 : 60;
      for (let i = 0; i < 20; i++) {
        const mid = (low + high) / 2;
        canvas.font = `${font.fontWeight} ${mid}px ${font.fontFamily}`;
        const metrics = canvas.measureText(phrase);
        const width = Math.max(metrics.width, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight);
        if (width <= target) low = mid;
        else high = mid;
      }
      element.style.setProperty("--title-size", `${Math.floor(low * 10) / 10}px`);
    }

    const observer = new ResizeObserver(fit);
    observer.observe(element);
    void document.fonts?.ready.then(fit);
    document.fonts?.addEventListener("loadingdone", fit);
    fit();
    return () => {
      active = false;
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  }, [lang, title]);

  return <h1 ref={heading} lang={lang === "zh" ? "zh-Hant" : "en"}>{title}</h1>;
}

export default function WorkshopDashboard({
  name, accountEmail, signOutControl, profileSetup, notices, dashboard, dashboardError, canCreate, quota,
  inviteInput, inviteError, onCreate, onUnlock, onShare, onInviteChange, onClaim,
}: Props) {
  const { w, lang } = useWords();
  const sent = dashboard?.sent.filter(item => item.status === "shared");
  return (
    <section className={styles.workshop}>
      <div className={styles.frame} aria-hidden="true"><i /><i /><i /><i /></div>
      <div className={styles.decor} aria-hidden="true">
        {decor.map(([x, y, width, height, scale, rotation, opacity], index) => {
          const horizontal = x < 393 / 2 ? "left" : "right";
          const vertical = y < 852 / 2 ? "top" : "bottom";
          const xOffset = horizontal === "left" ? x : 393 - x;
          const yOffset = vertical === "top" ? y : 852 - y;
          return (
            <div key={index} style={{
              [horizontal]: `calc(${xOffset} * var(--art-unit))`,
              [vertical]: `calc(${yOffset} * var(--art-unit))`,
              width: `calc(${width} * var(--art-unit))`,
              height: `calc(${height} * var(--art-unit))`,
              transform: `translate(${horizontal === "left" ? -50 : 50}%, ${vertical === "top" ? -50 : 50}%) rotate(${rotation}deg) scale(${scale})`,
              opacity,
            }}>
              <Image src={`/v14/sender-workshop/workshop-crop-${index + 1}.png`} alt="" fill
                sizes={`${Math.ceil(width * scale)}px`} />
            </div>
          );
        })}
      </div>
      <WorkshopTitle lang={lang} title={name ? w(`${name}的\n聖誕工作坊`, `${name}’s\nChristmas Workshop`)
        : w("聖誕工作坊", "Christmas Workshop")} />
      <div className={styles.content}>
        {profileSetup}
        {dashboardError && <p role="alert">{dashboardError}</p>}
        {!dashboard && !dashboardError && <p role="status">{w("正在讀取日曆…", "Loading calendars…")}</p>}
        <section aria-labelledby="workshop-made">
          <div className={styles.sectionHead}>
            <h2 id="workshop-made">{w("我做的日曆", "Calendars I made:")}</h2>
            {quota && <QuotaLine quota={quota} />}
          </div>
          <ul className={styles.rail}>
            <li>
              {(() => {
                // Locked only when we know the exact remaining count is zero.
                // While the counter is still loading (or unlimited) the card
                // keeps working, and the server re-checks quota on send anyway.
                const locked = Boolean(quota && !quota.exempt && quota.remaining !== null && quota.remaining <= 0);
                const left = quota && !quota.exempt && quota.remaining !== null ? Math.max(0, quota.remaining) : null;
                // A locked entry must stay clickable so it can open the unlock
                // dialog; the plus entry only needs the create flag.
                return <>
                  <button type="button" className={styles.newCard} disabled={!locked && !canCreate}
                    data-locked={locked ? "true" : undefined}
                    onClick={locked ? onUnlock : onCreate}>
                    <Stitch color="#63391f" />
                    {locked
                      ? <span className={styles.lock} aria-hidden="true">
                          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor"
                            strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="5" y="10.5" width="14" height="10.5" rx="2.6" />
                            <path d="M8.4 10.5V7.8a3.6 3.6 0 0 1 7.2 0v2.7" />
                          </svg>
                        </span>
                      : <span className={styles.plus} aria-hidden="true">＋</span>}
                    <span className={styles.caption}>{locked
                      ? w("免費額度已用完", "Free slots used up")
                      : w("做一個新日曆", "Make a new calendar")}</span>
                  </button>
                  {locked
                    ? <p className={styles.quotaNote} data-quota="empty">{w("免費額度已用完", "Free slots used up")}</p>
                    : left !== null && <p className={styles.quotaNote} data-quota="left">{left === 1
                        ? w("還能再製作 1 份", "1 more calendar available")
                        : w(`還能再製作 ${left} 份`, `${left} more calendars available`)}</p>}
                </>;
              })()}
            </li>
            {sent?.map(item => {
              const refunded = item.refunded || item.deactivated;
              const refundedLabel = w("已退款，無法打開", "Refunded — locked");
              return (
                <li key={item.id}>
                  <button type="button" className={styles.madeCard} disabled={!item.shareKey || refunded}
                    data-refunded={refunded ? "true" : undefined}
                    onClick={() => onShare(item.shareKey)}
                    aria-label={refunded
                      ? `${item.recipientName || w("日曆", "Calendar")}: ${refundedLabel}`
                      : `${w("查看分享連結", "View share link")}: ${item.recipientName || w("日曆", "Calendar")}`}>
                    <span className={styles.cardIcon}>
                      <Image src="/v14/sender-workshop/made-cookie.png" alt="" width={48} height={48} />
                    </span>
                    <span className={styles.caption}>{refunded
                      ? item.recipientName
                        ? `${item.recipientName}\n${refundedLabel}`
                        : refundedLabel
                      : item.recipientName
                        ? w(`${item.recipientName}的\n聖誕倒數日曆`, `${item.recipientName}’s Christmas\nCountdown`)
                        : w("聖誕倒數日曆", "Christmas Countdown")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <section aria-labelledby="workshop-received">
          <h2 id="workshop-received">{w("我收到的日曆", "Calendars I received:")}</h2>
          <ul className={styles.rail}>
            {dashboard?.received.length === 0 && (
              <li className={styles.emptyCard}>
                <Stitch color="#b7a48a" />
                <span>{w("還沒有收到日曆", "No calendars yet")}</span>
              </li>
            )}
            {dashboard?.received.map(item => (
              <li key={item.id}>
                <a className={styles.receivedCard} data-unopened={item.todayUnopened}
                  href={`/received/${encodeURIComponent(item.id)}`}>
                  <span className={styles.cardIcon}>
                    <Image src="/v14/sender-workshop/received-present.png" alt="" width={48} height={48} />
                  </span>
                  <span className={styles.caption}>
                    {item.senderName ? w(`來自 ${item.senderName}`, `From ${item.senderName}`) : w("收到的日曆", "Received calendar")}
                    {item.todayUnopened && <small>{w("今天有禮物可以打開", "A gift is ready today")}</small>}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
        <form className={styles.claim} onSubmit={onClaim}>
          <label htmlFor="invite-link">{w("已經收到一個日曆了？\n貼上連結以領取。", "Already received a gift? Paste the link here.")}</label>
          <div className={styles.claimRow}>
            <input id="invite-link" value={inviteInput} onChange={event => onInviteChange(event.target.value)}
              placeholder={w("貼上連結", "Paste link")} autoCapitalize="none" inputMode="url" />
            <button type="submit"><Stitch radius={18} />{w("領取", "Claim!")}</button>
          </div>
          {inviteError && <p role="alert">{inviteError}</p>}
        </form>
        <footer className={styles.account} lang={lang === "zh" ? "zh-Hant" : "en"}>
          {accountEmail && <div>{w("已登入為", "Signed in as")} {accountEmail}</div>}
          {signOutControl}
        </footer>
        {notices}

      </div>
    </section>
  );
}
