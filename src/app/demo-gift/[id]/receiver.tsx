"use client";
import { useEffect, useRef, useState } from "react";
import { GiftArt, labels, type Gift } from "../../studio/gifts";
import CalendarReminder from "./calendar-reminder";

type Calendar = { recipient: string; gifts: Gift[] };
type Screen = "calendar" | "gift" | "tree";

export default function Receiver({ id }: { id: string }) {
  const [data, setData] = useState<Calendar | null>(null);
  const [error, setError] = useState("");
  const [screen, setScreen] = useState<Screen>("calendar");
  const [selected, setSelected] = useState(0);
  const [hung, setHung] = useState<number[]>([]);
  const giftRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch(`/api/demo-calendar?id=${encodeURIComponent(id)}`)
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setData(result);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "無法讀取測試日曆。"));
  }, [id]);

  function hangGift() {
    const source = giftRef.current;
    if (!source || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setHung((items) => items.includes(selected) ? items : [...items, selected]);
      setScreen("tree");
      return;
    }

    const box = source.getBoundingClientRect();
    const size = 58;
    const icon = { letter: "✉️", photo: "🖼️", bear: "🧸", snow: "❄️", ginger: "🍪" }[gift?.type ?? "snow"];
    const clone = document.createElement("div");
    clone.className = "receiver-flight-gift";
    clone.textContent = icon;
    Object.assign(clone.style, {
      position: "fixed", left: `${box.left + box.width / 2 - 42}px`, top: `${box.top + box.height / 2 - 42}px`,
      width: "84px", height: "84px", margin: "0", zIndex: "1000", pointerEvents: "none", willChange: "left, top, width, height, font-size",
    });
    source.style.visibility = "hidden";
    document.body.append(clone);

    const animation = clone.animate([
      { left: clone.style.left, top: clone.style.top, width: "84px", height: "84px", fontSize: "52px", backgroundColor: "#ddd", boxShadow: "none" },
      { left: `${window.innerWidth / 2 - size / 2}px`, top: `${window.innerHeight * 5 / 6 - size / 2}px`, width: `${size}px`, height: `${size}px`, fontSize: "34px", backgroundColor: "#fff8c9", boxShadow: "0 0 18px #e6ba48" },
    ], { duration: 650, easing: "cubic-bezier(.2,.72,.24,1)", fill: "forwards" });

    animation.onfinish = () => {
      clone.remove();
      source.style.visibility = "";
      setHung((items) => items.includes(selected) ? items : [...items, selected]);
      setScreen("tree");
    };
    animation.oncancel = () => { clone.remove(); source.style.visibility = ""; };
  }

  const gift = data?.gifts[selected];
  return <main className="studio receiver-flow"><div className="studio-inner">
    <p className="demo-label">收件人連通測試 · 假資料</p>
    {error ? <p role="alert">{error}</p> : !data ? <p>載入中…</p> : <>
      {screen === "calendar" && <>
        <h1>給 {data.recipient} 的測試日曆</h1>
        <p>測試用途：日期解鎖、收件人登入與掛樹尚未接入。</p>
        <CalendarReminder/>
        <ol className="receiver-gift-list">{data.gifts.map((item, index) => <li key={index}>
          <span>12/{19 + index} · {labels[item.type]}</span>
          <button className="secondary" onClick={() => { setSelected(index); setScreen("gift"); }}>開啟禮物</button>
          {hung.includes(index) && <span className="receiver-hung-label">已掛上樹</span>}
        </li>)}</ol>
      </>}
      {screen === "gift" && gift && <section className="receiver-detail">
        <button className="secondary receiver-back" onClick={() => setScreen("calendar")}>← 返回日曆</button>
        <h1>12 月 {19 + selected} 日的禮物</h1>
        <div ref={giftRef} className="receiver-moving-gift"><GiftArt gift={gift}/></div>
        <button onClick={hangGift}>把禮物掛到樹上</button>
      </section>}
      {screen === "tree" && gift && <section className="receiver-tree-result">
        <h1>聖誕樹</h1>
        <p>這份禮物已掛到樹上。</p>
        <div className="receiver-tree-placeholder" aria-hidden="true">🎄</div>
        <div className="receiver-tree-ornament" aria-label={`12 月 ${19 + selected} 日禮物`}>
          {gift.type === "letter" ? "✉️" : gift.type === "photo" ? "🖼️" : gift.type === "bear" ? "🧸" : gift.type === "snow" ? "❄️" : "🍪"}
        </div>
        <button className="secondary receiver-back" onClick={() => setScreen("calendar")}>回到日曆</button>
      </section>}
    </>}
  </div></main>;
}
