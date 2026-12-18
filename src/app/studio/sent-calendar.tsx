"use client";

import { useEffect, useRef, useState } from "react";
import GiftReveal from "../gift/[token]/gift-reveal";
import { ornamentRotation } from "../gift/[token]/tree-state";
import "../gift/[token]/receiver-tree.css";
import { useWords } from "./controls";
import GiftDialog from "./gift-dialog";
import type { Gift, Kind } from "./gifts";
import SenderPreview from "./sender-preview";
import { ShareCalendar } from "./sender-share";
import StitchedButton from "./stitched-button";

type Preview = { startEarly: boolean; recipient: string; gifts: Gift[]; expired: boolean };

export default function SentCalendar({ code, names, onBack }: {
  code: string; names: Record<Kind, string>; onBack: () => void;
}) {
  const { w } = useWords();
  const [view, setView] = useState<"calendar" | "tree">("calendar");
  const [preview, setPreview] = useState<Preview>();
  const [sharing, setSharing] = useState(false);
  const [selected, select] = useState<number | null>(null);
  const [attempt, reload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const refreshAt = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const started = Date.now();
    async function load() {
      const response = await fetch(`/api/gift/sender-preview?code=${encodeURIComponent(code)}`, {
        cache: "no-store", signal: controller.signal,
      });
      if (!response.ok) throw new Error("preview-unavailable");
      const data: Preview = await response.json();
      if (controller.signal.aborted) return;
      refreshAt.current = started + 50_000;
      setPreview(data);
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [code, attempt]);

  function retry() {
    setMediaError(false);
    setFailed(false);
    setPreview(undefined);
    reload(value => value + 1);
  }

  if (sharing) return <ShareCalendar fromSent onBack={onBack}
    url={new URL(`/gift/${encodeURIComponent(code)}`, window.location.origin).toString()} />;

  const close = () => { select(null); setMediaError(false); };
  if (!preview && !failed) return <SenderPreview readOnly loading gifts={[]} names={names} recipient=""
    view={view} onView={setView} onBack={onBack} onShare={() => {}} onOpen={() => {}} />;
  if (!preview) return <GiftDialog variant="sent-status" title={w("預覽", "Preview")} onClose={selected === null ? onBack : close}>
    <p role="status">{failed ? w("無法載入日曆。", "Could not load the calendar.") : w("載入中…", "Loading…")}</p>
    {failed && <StitchedButton standalone onClick={retry}>{w("重試", "Retry")}</StitchedButton>}
  </GiftDialog>;

  const gift = selected === null ? null : preview.gifts[selected];
  const unavailable = mediaError || (gift?.type === "photo" && !gift.photo) || (gift?.type === "bear" && !gift.audio);
  return <>
    <SenderPreview readOnly startEarly={preview.startEarly} gifts={preview.gifts} names={names} recipient={preview.recipient}
      view={view} onView={setView} onBack={onBack} onShare={() => setSharing(true)}
      onOpen={index => {
        select(index);
        const type = preview.gifts[index].type;
        if ((type === "photo" || type === "bear") && Date.now() >= refreshAt.current && !preview.expired) retry();
      }} />
    {selected !== null && gift && <div onErrorCapture={event => {
      const target = event.target;
      if (target instanceof HTMLAudioElement || (target instanceof HTMLImageElement && target.matches(".v15-photo-window"))) setMediaError(true);
    }}>
      {unavailable ? <GiftDialog variant="sent-status" title={names[gift.type]} onClose={close} dismissOutside>
        <p role="alert">{preview.expired ? w("媒體保存期限已過。", "This media has expired.") : w("無法載入媒體。", "Could not load media.")}</p>
        {!preview.expired && <StitchedButton standalone onClick={retry}>{w("重試", "Retry")}</StitchedButton>}
      </GiftDialog> : <GiftReveal mode="sender-preview" gift={gift} angle={ornamentRotation(selected)} onClose={close} />}
    </div>}
  </>;
}
