"use client";
import { useEffect, useState } from "react";
import { useWords } from "./controls";
import { GiftArt, type Gift } from "./gifts";

type Day = { day: number; date: string; opened: boolean; unlocked: boolean; type: string | null; text: string | null; details: Record<string, unknown> | null; mediaAvailable: boolean };
type Sent = { id: string; recipientName: string; days: Day[] };

export default function SentProgress({ code, onBack }: { code: string; onBack: () => void }) {
  const { w } = useWords();
  const [data, setData] = useState<Sent | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [media, setMedia] = useState("");
  const [mediaFailed, setMediaFailed] = useState(false);
  useEffect(() => {
    let active = true;
    fetch(`/api/gift/sent?code=${encodeURIComponent(code)}`, { cache: "no-store" })
      .then(async response => { if (!response.ok) throw new Error("unavailable"); return response.json(); })
      .then(result => { if (active) setData(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [code]);
  const day = data?.days.find(item => item.day === selected);
  const allowed = Boolean(day?.opened && day.unlocked && day.type);
  const needsMedia = Boolean(allowed && day?.mediaAvailable && (day.type === "photo" || day.type === "bear"));
  useEffect(() => {
    let active = true;
    if (!needsMedia || selected === null) return () => { active = false; };
    fetch(`/api/gift/media/access?code=${encodeURIComponent(code)}&day=${selected}`, { cache: "no-store" })
      .then(async response => { if (!response.ok) throw new Error("unavailable"); return response.json(); })
      .then(result => { if (active) setMedia(result.url); })
      .catch(() => { if (active) setMediaFailed(true); });
    return () => { active = false; };
  }, [code, selected, needsMedia]);
  const details = day?.details ?? {};
  const kind = day?.type;
  const gift: Gift | null = allowed && (kind === "letter" || kind === "photo" || kind === "bear" || kind === "snow" || kind === "ginger") ? {
    type: kind, text: day?.text ?? "", signature: typeof details.signature === "string" ? details.signature : "",
    caption: typeof details.caption === "string" ? details.caption : "", frame: typeof details.frame === "number" ? details.frame : 0, paper: typeof details.paper === "number" ? details.paper : 0,
    dough: details.dough === "巧克力豆" ? "巧克力豆" : "原味", photo: kind === "photo" ? media : undefined, audio: kind === "bear" ? media : undefined,
  } : null;
  return <div className="prototype-screen"><header className="proto-header"><h1>{w("開禮進度", "Gift progress")}</h1><p>{data && w(`給 ${data.recipientName} 的禮物`, `Gift for ${data.recipientName}`)}</p></header><div className="proto-content">
    <button className="back-link" onClick={onBack}>{w("← 返回工作台", "← Back to workshop")}</button>
    {failed ? <p role="alert">{w("無法讀取開禮進度，請稍後再試。", "Could not load gift progress. Please try again later.")}</p> : !data ? <p role="status">{w("載入中…", "Loading…")}</p> : selected === null ? <><p>{w(`已開啟 ${data.days.filter(item => item.opened).length} / ${data.days.length} 份`, `${data.days.filter(item => item.opened).length} / ${data.days.length} gifts opened`)}</p><div className="grid-preview">{data.days.map(item => <button key={item.day} disabled={!item.opened || !item.unlocked || !item.type} onClick={() => { setMedia(""); setMediaFailed(false); setSelected(item.day); }}><time dateTime={item.date}>{item.date.slice(5).replace("-", "/")}</time><br/>{item.opened && item.unlocked && item.type ? w("已開啟", "Opened") : w("尚未開啟", "Not opened")}</button>)}</div><p className="note">{w("對方開啟後，才可查看該份禮物。", "You can view a gift after the recipient opens it.")}</p></> : <><button className="back-link" onClick={() => { setMedia(""); setMediaFailed(false); setSelected(null); }}>{w("← 返回進度", "← Back to progress")}</button>{gift && day && <><h2>{w(`${day.date} 的禮物`, `Gift for ${day.date}`)}</h2>{typeof details.legacyLabel === "string" && details.legacyLabel && <p>{details.legacyLabel}</p>}{typeof details.legacyTitle === "string" && details.legacyTitle && <h3>{details.legacyTitle}</h3>}<GiftArt gift={gift} hideAudio={kind === "bear" && !media}/>{(kind === "photo" || kind === "bear") && !day.mediaAvailable && <p role="status">{w("這份禮物的媒體已無法使用。", "Media for this gift is no longer available.")}</p>}{needsMedia && !media && <p role="status">{mediaFailed ? w("媒體暫時無法讀取。", "Media is temporarily unavailable.") : w("正在載入媒體…", "Loading media…")}</p>}</>}</>}
  </div></div>;
}
