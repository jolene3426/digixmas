"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Controls, useWords } from "./controls";
import { DragHandle } from "./drag-handle";
import { createDraft, giftsFromDraft, loadDraft, publishDraft, saveDraft } from "./draft-client";
import type { SenderView } from "@/storage/types";
import { GiftArt, GiftEditor, labels, emptyGift, type Gift, type Kind } from "./gifts";
function shuffle<T>(items: T[]): T[] { const next = [...items]; for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; } return next; }

export default function Studio({ account, signedIn }: { account: ReactNode; signedIn: boolean }) { return <Controls><StudioContent account={account} signedIn={signedIn}/></Controls>; }

function StudioContent({ account, signedIn }: { account: ReactNode; signedIn: boolean }) {
  const { w, lang } = useWords();
  const names = lang === "zh" ? labels : { letter:"Letter", photo:"Photo", bear:"Teddy bear", snow:"Snow globe", ginger:"Gingerbread" };
  const [step, setStep] = useState<"home" | "dashboard" | "edit" | "order" | "preview" | "share">(signedIn ? "dashboard" : "home");
  const [gifts, setGifts] = useState<(Gift | null)[]>(Array(7).fill(null));
  const [editing, setEditing] = useState<number | null>(null);
  const [hintIndex, setHintIndex] = useState<number | null>(null);
  const [newKind, setNewKind] = useState<Kind>("letter");
  const [inspecting, setInspecting] = useState<number | null>(null);
  const [comment, setComment] = useState(""); const [comments, setComments] = useState<string[]>([]);
  const [recipient, setRecipient] = useState("");
  const [view, setView] = useState<"calendar" | "tree">("calendar");
  const [url, setUrl] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  const [dashboard, setDashboard] = useState<{ sent: Array<{ id: string; status: string; recipientName: string; shareKey: string }>; received: Array<{ id: string; recipientName: string; todayUnopened: boolean }> } | null>(null);
  const [dashboardError, setDashboardError] = useState("");
  const [profileName, setProfileName] = useState<string | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [profileError, setProfileError] = useState("");
  const draft = useRef<SenderView | null>(null);
  const uploads = useRef(new Map<string, string>());
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const pendingSaves = useRef(0);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState("");
  async function openDraft(id?: string) {
    if (busy || savingDraft) return;
    setBusy(true); setDraftError(""); setError("");
    try {
      const loaded = id ? await loadDraft(id) : await createDraft();
      draft.current = loaded; uploads.current.clear(); setDashboardError("");
      setGifts(giftsFromDraft(loaded)); setRecipient(""); setStep("edit");
    } catch (cause) { setDashboardError(cause instanceof Error ? cause.message : "無法開啟草稿。"); }
    finally { setBusy(false); }
  }
  function updateGifts(next: (Gift | null)[]) {
    setGifts(next);
    pendingSaves.current += 1; setSavingDraft(true); setDraftError("");
    const task = saveQueue.current.catch(() => {}).then(async () => {
      if (!draft.current) throw new Error("請重新開啟草稿。");
      draft.current = await saveDraft(draft.current, next, uploads.current);
    });
    saveQueue.current = task;
    void task.then(() => setDraftError(""), cause => setDraftError(cause instanceof Error ? cause.message : "無法儲存草稿。"))
      .finally(() => { pendingSaves.current -= 1; if (!pendingSaves.current) setSavingDraft(false); });
  }
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    fetch("/api/profile").then(async response => {
      if (!response.ok) throw new Error("無法讀取名字。");
      const data = await response.json();
      let pending: string | null = null;
      try { pending = sessionStorage.getItem("digixmas-pending-name"); } catch { /* Enter the name after sign-in instead. */ }
      if (!data.name && pending) {
        const saved = await fetch("/api/profile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: pending }) });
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
    let active = true;
    fetch(`/api/dashboard?timezone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`)
      .then(async response => { if (!response.ok) throw new Error(response.status === 401 ? "請先返回首頁登入。" : "無法讀取工作台。"); return response.json(); })
      .then(data => { if (active) { setDashboard(data); setDashboardError(""); } })
      .catch(error => { if (active) { setDashboard(null); setDashboardError(error.message); } });
    return () => { active = false; };
  }, [step]);
  const ready = gifts.every(Boolean);
  const startEdit = (i: number, kind: Kind = "letter") => { setNewKind(kind); setEditing(i); setError(""); };
  const addGift = (kind: Kind) => { const i = hintIndex !== null && !gifts[hintIndex] ? hintIndex : gifts.findIndex(g => !g); if (i < 0) { setError(w("七份禮物已填滿；點選圓形可修改。", "All seven gifts are filled. Select one to edit.")); return; } setHintIndex(null); startEdit(i, kind); };
  const swap = (a:number,b:number) => {if(a===b||b<0||b>=7)return;const next=[...gifts];[next[a],next[b]]=[next[b],next[a]];updateGifts(next);};
  const move = (i: number, delta: number) => { const j=i+delta; if(j<0||j>=7)return; const next=[...gifts]; [next[i],next[j]]=[next[j],next[i]]; updateGifts(next); };
  const publishDemo = async () => {
    if (!recipient.trim()) { setError(w("請填寫收件人名字。", "Please enter the recipient’s name.")); return; }
    setBusy(true); setError("");
    try { if (!draft.current) throw new Error("請重新開啟草稿。"); await saveQueue.current; setUrl(await publishDraft(draft.current, recipient.trim())); draft.current = null; setStep("share"); }
    catch (e) { setError(e instanceof Error ? e.message : "無法建立測試連結"); }
    finally { setBusy(false); }
  };
  return <main className="studio" data-lang={lang}><div className="studio-inner"><p className="demo-label">{w("開發測試 · 僅使用假資料", "Development preview · Use sample data only")}</p>
    {step === "home" && <div className="prototype-screen home-screen"><header className="proto-header"><h1>Title</h1><p>Subtitle</p></header><div className="proto-content"><button className="home-hero" onClick={()=>{if(signedIn){setStep("dashboard");setError("")}else setError(w("請先使用 Google 登入。", "Please sign in with Google first."))}} aria-label={w("開始製作", "Start creating")}><span>▧<br/>{w("圖片占位", "Image placeholder")}</span></button><div className="home-small">{[1,2,3].map(i=><div key={i}><div className="small-placeholder"/><span>text</span></div>)}</div><div className="account-area">{account}{error && <p role="alert">{error}</p>}<p className="note">{w("建立連結時需要登入；編輯中的內容尚未保存。", "Sign in to create a link; edits are not saved yet.")}</p></div></div></div>}
    {step === "dashboard" && <div className="prototype-screen dashboard-screen"><button className="back-circle" onClick={()=>setStep("home")} aria-label={w("返回起始頁", "Back to start")}><span aria-hidden="true">←</span><span>{w("返回", "Back")}</span></button><header className="proto-header"><h1>{w("共同工作台", "Workshop")}</h1><p>{w("你的禮物", "Your gifts")}</p></header><div className="proto-content">{profileName && <p>{w("你好，", "Hello, ")}{profileName}</p>}{signedIn && profileLoaded && !profileName && <div><label htmlFor="profile-name">{w("你的名字", "Your name")}</label><input id="profile-name" maxLength={80} value={nameInput} onChange={event=>setNameInput(event.target.value)}/><button onClick={()=>void saveProfile()}>{w("儲存名字", "Save name")}</button></div>}{profileError && <p role="alert">{profileError}</p>}<h2>{w("我製作的禮物", "Gifts I made")}</h2><button className="work-add" disabled={busy || savingDraft || (signedIn && !profileName)} onClick={()=>void openDraft()} aria-label={w("新增日曆", "New calendar")}>＋</button>{dashboardError && <p role="status">{dashboardError}</p>}{dashboard?.sent.map(item=><div key={item.id} className="dashboard-gift"><span>{item.recipientName || w("未完成的日曆", "Unfinished calendar")}</span>{item.status === "shared" && item.shareKey && <button className="secondary" onClick={()=>{setUrl(new URL(`/gift/${encodeURIComponent(item.shareKey)}`, window.location.origin).toString());setStep("share")}}>{w("查看分享連結", "View share link")}</button>}{item.status === "draft" && <button className="secondary" disabled={busy || savingDraft} onClick={()=>void openDraft(item.id)}>{w("繼續編輯草稿", "Continue editing")}</button>}</div>)}<h2>{w("我收到的禮物", "Gifts I received")}</h2>{dashboard?.received.length === 0 && <p className="note">{w("還沒有收到禮物。", "No gifts received yet.")}</p>}{dashboard?.received.map(item=><a key={item.id} className={`dashboard-received${item.todayUnopened ? " is-glowing" : ""}`} href={`/received/${encodeURIComponent(item.id)}`}>{w("給", "For")} {item.recipientName} {item.todayUnopened && <span>{w("今天有禮物可以打開", "A gift is ready today")}</span>}</a>)}<p className="note">{w("本機測試資料，雲端儲存尚未接入。", "Local test data; cloud storage is not connected.")}</p></div></div>}
    {step === "edit" && <div className="prototype-screen edit-screen">{editing===null&&<button className="back-circle" disabled={savingDraft || !!draftError} onClick={()=>setStep("dashboard")} aria-label={w("返回工作台", "Back to workshop")}><span aria-hidden="true">←</span><span className="zh-only">返回</span><span className="en-only">Back</span></button>}<header className="proto-header"><h1>Choose &amp; Edit</h1><p>Subtitle</p></header><div className="proto-content edit-content"><div className="trash-row"><div className="trash-drop" data-drop-target="trash">🗑 <small>{w("拖曳禮物刪除", "Drag here to delete")}</small></div></div><div className="slot-wrap"><div className="slots">{gifts.map((g,i)=><div key={i} className="slot-item"><button className="slot" onClick={()=>g ? startEdit(i) : setHintIndex(i)} aria-label={lang === "zh" ? `第 ${i+1} 份禮物 ${g ? names[g.type] : "未選擇"}` : `Gift ${i+1} ${g ? names[g.type] : "empty"}`}>{g?"●":"＋"}<small>{g?names[g.type]:""}</small></button>{g&&<DragHandle label={w(`拖曳第 ${i+1} 份禮物至垃圾桶`, `Drag gift ${i+1} to delete`)} onDrop={target=>{if(target==="trash")updateGifts(gifts.map((item,j)=>i===j?null:item))}}/>}</div>)}</div></div>{hintIndex!==null&&<div className="gift-hint" role="status">{w("請從下方選擇照片、信件或禮物", "Choose a photo, letter, or gift below")}<span aria-hidden="true">↘</span></div>}<div className="gift-actions"><button onClick={()=>addGift("photo")}>＋ add a photo</button><button onClick={()=>addGift("letter")}>＋ add a letter</button><button onClick={()=>addGift("bear")}>＋ add a gift</button></div><p className="slot-count">{gifts.filter(Boolean).length} / 7</p><p role="status">{savingDraft ? w("正在儲存草稿…", "Saving draft…") : draftError ? draftError : w("草稿已儲存。", "Draft saved.")}</p>{draftError && <><button className="secondary" disabled={savingDraft} onClick={()=>updateGifts(gifts)}>{w("重試儲存", "Retry saving")}</button><button className="secondary" disabled={savingDraft || busy} onClick={()=>draft.current && void openDraft(draft.current.id)}>{w("丟棄未儲存變更並重新開啟", "Discard unsaved changes and reopen")}</button></>}<p className="note">{w("每份禮物按「完成」後保存到本機測試環境；禮物圖案為占位。", "Each gift is saved after Done in this local test; artwork is a placeholder.")}</p>{error&&<p role="alert">{error}</p>}</div><div className="proto-bottom"><button onClick={()=>{if(!ready){setError(w("請完成七份禮物。","Please complete all seven gifts."));return;}if(savingDraft || draftError){setError(w("請先完成草稿儲存。","Please save the draft first."));return;}setError("");setStep("order");}}>{w("下一步安排順序", "Next: arrange gifts")}</button></div></div>}
    {step === "order" && <div className="prototype-screen"><header className="proto-header"><h1>Arrange</h1><p>{w("安排禮物順序", "Arrange your gifts")}</p></header><div className="proto-content"><button className="back-link" onClick={()=>setStep("edit")}>{w("← 返回", "← Back")}</button><h3 className="month-title">December 2026</h3><p className="calendar-hint">{w("點一下預覽禮物，拖曳把手交換順序", "Select a gift to preview; drag its handle to swap")}</p><div className="calendar-grid">{(lang==="zh"?["日","一","二","三","四","五","六"]:["S","M","T","W","T","F","S"]).map((day,i)=><div className="weekday" key={i}>{day}</div>)}<div/><div/>{Array.from({length:31},(_,i)=>{const date=i+1, index=date-19, g=gifts[index];return <div className={`datecell ${g?"enabled":""}`} key={date} data-drop-target={g?`order-${index}`:undefined}><span>{date}</span>{g&&<><button className="calendar-gift" onClick={()=>setInspecting(index)}>{names[g.type]}</button><DragHandle label={w(`拖曳 12 月 ${date} 日禮物交換位置`, `Drag December ${date} gift to swap`)} onDrop={target=>{if(target.startsWith("order-"))swap(index,Number(target.slice(6)))}}/></>}</div>})}</div><div className="shuffle-row"><button className="pill" onClick={()=>updateGifts(shuffle(gifts))}>Shuffle</button></div><p role="status">{savingDraft ? w("正在儲存草稿…", "Saving draft…") : draftError}</p>{draftError && <><button className="secondary" disabled={savingDraft} onClick={()=>updateGifts(gifts)}>{w("重試儲存", "Retry saving")}</button><button className="secondary" disabled={savingDraft || busy} onClick={()=>draft.current && void openDraft(draft.current.id)}>{w("丟棄未儲存變更並重新開啟", "Discard unsaved changes and reopen")}</button></>}<details className="manual-order"><summary>{w("用按鈕調整順序", "Adjust order with buttons")}</summary><ol className="order-list">{gifts.map((g,i)=><li key={i}><span>12/{19+i} · {g&&names[g.type]}</span><div><button className="small" disabled={i===0} onClick={()=>move(i,-1)} aria-label={w(`將 12 月 ${19+i} 日禮物往前移`,`Move December ${19+i} earlier`)}>↑</button><button className="small" disabled={i===6} onClick={()=>move(i,1)} aria-label={w(`將 12 月 ${19+i} 日禮物往後移`,`Move December ${19+i} later`)}>↓</button></div></li>)}</ol></details></div><div className="proto-bottom"><button disabled={savingDraft || !!draftError} onClick={()=>setStep("preview")}>{w("預覽日曆與聖誕樹", "Preview calendar and tree")}</button></div></div>}
    {step === "preview" && <div className="prototype-screen"><div className="preview-banner">{w("這只是預覽", "This is only a preview")} / This is only a preview</div><header className="proto-header"><h1>Preview</h1><p>{w("預覽日曆與聖誕樹", "Preview calendar and tree")}</p></header><div className="proto-content"><button className="back-link" onClick={()=>setStep("order")}>{w("← 返回排序", "← Back to arrangement")}</button><label htmlFor="recipient">{w("收件人名字（必填）", "Recipient name (required)")}</label><input id="recipient" value={recipient} maxLength={80} onChange={e=>setRecipient(e.target.value)} /><div className="preview-switch"><button className="pill" aria-pressed={view==="calendar"} onClick={()=>setView("calendar")}>{w("日曆", "Calendar")}</button><button className="pill" aria-pressed={view==="tree"} onClick={()=>setView("tree")}>{w("聖誕樹", "Tree")}</button></div>{view === "tree" ? <div className="tree-placeholder">{w("聖誕樹占位圖", "Tree placeholder")}</div> : <div className="grid-preview">{gifts.map((g,i)=><button key={i} onClick={()=>setInspecting(i)}>12/{19+i}<br/>{g&&names[g.type]}</button>)}</div>}<p className="notice">{w("這是本機測試，請先登入；正式雲端儲存與手機分享尚未接入。", "Local testing only. Sign in first; cloud storage and mobile sharing are not connected.")}</p>{error&&<p role="alert">{error}</p>}</div><div className="proto-bottom"><button disabled={busy || savingDraft || !!draftError} onClick={publishDemo}>{busy?w("建立中…","Creating…"):w("建立測試連結","Create test link")}</button></div></div>}
    {step === "share" && <div className="prototype-screen"><header className="proto-header"><h1>{w("你的驚喜準備好了", "Your surprise is ready")}</h1><p>{w("分享給你的朋友", "Share with your friend")}</p></header><div className="proto-content"><p>{w("測試連結", "Test link")}</p><label className="sr-only" htmlFor="share-url">{w("測試連結", "Test link")}</label><input id="share-url" readOnly value={url} onFocus={e=>e.target.select()} /><a href={url}>{w("開啟收件人測試頁", "Open recipient test page")}</a><button onClick={()=>{if (!navigator.clipboard?.writeText) { setError(w("請長按上方連結並複製。", "Touch and hold the link above to copy it.")); return; } void navigator.clipboard.writeText(url).then(()=>setError(w("已複製測試連結","Test link copied"))).catch(()=>setError(w("請選取上方連結複製。","Select the link above to copy.")));}}>{w("複製測試連結", "Copy test link")}</button>{error&&<p role="status">{error}</p>}<button className="secondary" onClick={()=>setStep("dashboard")}>{w("返回工作台", "Back to workshop")}</button><p className="note">{w("這是本機測試連結，請勿填入私人資料；正式雲端儲存尚未接入。", "This is a local test link. Do not use private data; cloud storage is not connected.")}</p><div className="feedback-area"><h3>{w("留言板（示範）", "Feedback (demo)")}</h3><p className="note">{w("留言只保留在此頁，未傳送給開發者。", "Feedback stays on this page and is not sent.")}</p><label htmlFor="feedback">{w("測試留言", "Sample feedback")}</label><textarea id="feedback" value={comment} onChange={e=>setComment(e.target.value)}/><button className="secondary" onClick={()=>{if(comment.trim()){setComments([...comments,comment]);setComment("");}}}>{w("加入測試留言", "Add sample feedback")}</button>{comments.map((c,i)=><p key={i}>{c}</p>)}</div></div></div>}
    {editing !== null && <GiftEditor key={editing} index={editing} initial={gifts[editing] ?? emptyGift(newKind)} onCancel={()=>setEditing(null)} onSave={gift=>{updateGifts(gifts.map((g,i)=>i===editing?gift:g));setEditing(null)}} onDelete={()=>{updateGifts(gifts.map((g,i)=>i===editing?null:g));setEditing(null)}}/>}
    {inspecting !== null && gifts[inspecting] && <div className="overlay"><section className="dialog" role="dialog" aria-modal="true" aria-label="禮物預覽"><h2>12/{19+inspecting} · {names[gifts[inspecting]!.type]}</h2><GiftArt gift={gifts[inspecting]!}/><p className="note">{w("這只是預覽", "Preview only")}</p><button className="secondary" onClick={()=>setInspecting(null)}>{w("關閉", "Close")}</button></section></div>}
  </div></main>;
}
