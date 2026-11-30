"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Controls, useWords } from "./controls";
import type { DisplayEnvironment } from "@/lib/display-environment";
import { DragHandle } from "./drag-handle";
import SentProgress from "./sent-progress";
import { closeAttempt, newAttempt, submitAttempt, type Attempt } from "./unified-submission";
import { GiftArt, GiftEditor, labels, emptyGift, type Gift, type Kind } from "./gifts";
function shuffle<T>(items: T[]): T[] { const next = [...items]; for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; } return next; }

export default function Studio({ account, signedIn, environment }: { account: ReactNode; signedIn: boolean; environment: DisplayEnvironment }) { return <Controls><StudioContent account={account} signedIn={signedIn} environment={environment}/></Controls>; }

function StudioContent({ account, signedIn, environment }: { account: ReactNode; signedIn: boolean; environment: DisplayEnvironment }) {
  const { w, lang } = useWords();
  const names = lang === "zh" ? labels : { letter:"Letter", photo:"Photo", bear:"Teddy bear", snow:"Snow globe", ginger:"Gingerbread" };
  const [step, setStep] = useState<"home" | "dashboard" | "edit" | "order" | "preview" | "share" | "sent">(signedIn ? "dashboard" : "home");
  const [gifts, setGifts] = useState<(Gift | null)[]>(Array(7).fill(null));
  const [loginOpen, setLoginOpen] = useState(false);
  const [doorOpen, setDoorOpen] = useState(false);
  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [trinketOpen, setTrinketOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [hintIndex, setHintIndex] = useState<number | null>(null);
  const [newKind, setNewKind] = useState<Kind>("letter");
  const [inspecting, setInspecting] = useState<number | null>(null);
  const [comment, setComment] = useState(""); const [comments, setComments] = useState<string[]>([]);
  const [recipient, setRecipient] = useState("");
  const [sentCode, setSentCode] = useState("");
  const [view, setView] = useState<"calendar" | "tree">("calendar");
  const [url, setUrl] = useState(""); const [error, setError] = useState("");
  const [dashboard, setDashboard] = useState<{ sent: Array<{ id: string; status: string; recipientName: string; shareKey: string }>; received: Array<{ id: string; recipientName: string; todayUnopened: boolean }> } | null>(null);
  const [dashboardError, setDashboardError] = useState("");
  const [submissions, setSubmissions] = useState<Array<{ idempotencyKey: string; status: string; createdAt: string }>>([]);
  const [submissionsError, setSubmissionsError] = useState("");
  const [sending, setSending] = useState(false);
  const [attemptActive, setAttemptActive] = useState(false);
  const attempt = useRef<Attempt | null>(null);
  const sendLock = useRef(false);
  const [profileName, setProfileName] = useState<string | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [profileError, setProfileError] = useState("");
  const hasEdits = gifts.some(Boolean) || editing !== null || recipient.trim().length > 0;
  const editingFlow = step === "edit" || step === "order" || step === "preview";
  useEffect(() => {
    if (!editingFlow || !hasEdits) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editingFlow, hasEdits]);
  function openEditor() {
    setGifts(Array(7).fill(null)); setRecipient(""); setHintIndex(null); setError(""); setStep("edit");
  }
  function leaveEditor() {
    if (hasEdits && !window.confirm(w("離開後，未送出的內容不會保存。要離開嗎？", "Your unsent content will not be saved. Leave?"))) return;
    setGifts(Array(7).fill(null)); setRecipient(""); setHintIndex(null); setError(""); setStep("dashboard");
  }
  function checkSubmissionStatus() {
    if (!window.confirm(w("返回工作台後，未送出的內容不會保存；這次送出可能仍在處理。要離開嗎？", "Unsent content will not be saved, and this attempt may still be processing. Go to your workshop?"))) return;
    attempt.current = null; setAttemptActive(false);
    setGifts(Array(7).fill(null)); setRecipient(""); setHintIndex(null); setError(""); setStep("dashboard");
  }
  function updateGifts(next: (Gift | null)[]) { setGifts(next); }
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
    async function loadSubmissions() {
      try {
        const all: Array<{ idempotencyKey: string; status: string; createdAt: string }> = [];
        let cursor: string | null = null;
        do {
          const response: Response = await fetch(`/api/gift/submissions?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
          if (!response.ok) throw new Error("無法確認送出狀態，請稍後重試。");
          const page: { submissions: typeof all; nextCursor: string | null } = await response.json(); all.push(...page.submissions); cursor = page.nextCursor;
        } while (cursor);
        if (active) { setSubmissions(all); setSubmissionsError(""); }
      } catch { if (active) { setSubmissions([]); setSubmissionsError("無法確認送出狀態，請稍後重試。"); } }
    }
    void loadSubmissions();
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
  async function sendGifts() {
    if (sendLock.current) return;
    if (!attempt.current) {
      if (!recipient.trim()) { setError(w("請填寫收件人名字。", "Please enter the recipient’s name.")); return; }
      if (!window.confirm(w("送出後無法修改，確定要送出嗎？", "You cannot edit after sending. Continue?"))) return;
      try { attempt.current = newAttempt(gifts, recipient); setAttemptActive(true); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "無法送出。"); return; }
    }
    sendLock.current = true; setSending(true); setError("");
    try { const link = await submitAttempt(attempt.current); setUrl(link); attempt.current = null; setAttemptActive(false); setStep("share"); }
    catch { setError(w("送出結果尚未確認。請重試，或在工作台查看送出狀態。", "The result is not confirmed. Retry or check your workshop.")); }
    finally { sendLock.current = false; setSending(false); }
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
    } catch { setError(w("送出狀態尚未確認，請稍後再試。", "The result is not confirmed. Please try again.")); }
    finally { sendLock.current = false; setSending(false); }
  }
  return <main className="studio v14-sender" data-lang={lang}><div className="studio-inner">{environment !== "production" && <p className="demo-label">{environment === "preview" ? w("隔離測試站 · 請僅使用假資料", "Isolated preview · Use sample data only") : w("本機測試 · 請僅使用假資料", "Local test · Use sample data only")}</p>}
    {step === "home" && <div className="prototype-screen home-screen"><header className="proto-header"><h1>DigiXmas</h1><p>{w("用 7 份數位小禮物，給你愛的人做聖誕倒數日曆！", "Make a Christmas countdown calendar with seven little digital gifts!")}</p></header><div className="proto-content"><button className="home-hero" onClick={()=>{setDoorOpen(true);window.setTimeout(()=>{setDoorOpen(false);if(signedIn)setStep("dashboard");else setLoginOpen(true)},650)}} aria-label={w("開始製作", "Start creating")}><img src={doorOpen ? "/v14/house-door-open.png" : "/v14/house-closed.png"} alt=""/><span>{w("敲一下門！", "Tap to knock!")}</span></button><div className="home-small">{[w("做禮物", "Make"),w("送出去", "Send"),w("拆開、掛到樹上", "Open and decorate")].map((label,i)=><div key={label}><div className="small-placeholder">Step {i+1} artwork</div><span>{label}</span></div>)}</div></div>{loginOpen && <div className="overlay"><section className="dialog login-dialog" role="dialog" aria-modal="true" aria-labelledby="login-title"><button className="modal-close" onClick={()=>setLoginOpen(false)} aria-label={w("關閉", "Close")}>×</button><h2 id="login-title">Who&apos;s there?</h2>{account}</section></div>}</div>}
    {step === "dashboard" && <div className="prototype-screen dashboard-screen"><button className="back-circle" onClick={()=>setStep("home")} aria-label={w("返回起始頁", "Back to start")}><span aria-hidden="true">←</span><span>{w("返回", "Back")}</span></button><header className="proto-header"><h1>{profileName ? w(`${profileName}的聖誕工作坊`, `${profileName}’s Christmas workshop`) : w("聖誕工作坊", "Christmas workshop")}</h1></header><div className="proto-content">{signedIn && <details className="account-settings"><summary>{w("帳號", "Account")}</summary>{account}</details>}{signedIn && profileLoaded && !profileName && <div><label htmlFor="profile-name">{w("你的名字", "Your name")}</label><input id="profile-name" maxLength={80} value={nameInput} onChange={event=>setNameInput(event.target.value)}/><button onClick={()=>void saveProfile()}>{w("儲存名字", "Save name")}</button></div>}{profileError && <p role="alert">{profileError}</p>}{submissionsError && <p role="alert">{submissionsError}</p>}{submissions.map(item=><p key={item.idempotencyKey} role="status">{new Date(item.createdAt).toLocaleString()} · {item.idempotencyKey} · {item.status === "succeeded" ? w("送出成功，請在下方查看禮物", "Sent. Find your gift below.") : item.status === "failed" ? w("這次送出未完成", "This attempt did not complete.") : w("送出狀態尚未確認", "Sending status is not confirmed.")}</p>)}<h2>{w("我做的日曆", "Calendars I made")}</h2><button className="work-add" disabled={signedIn && !profileName} onClick={openEditor} aria-label={w("新增日曆", "New calendar")}><span>＋</span><small>{w("做一個新日曆", "Create a calendar")}</small></button>{dashboardError && <p role="status">{dashboardError}</p>}{dashboard?.sent.filter(item=>item.status === "shared").map(item=><div key={item.id} className="dashboard-gift"><span>{item.recipientName || w("未完成的日曆", "Unfinished calendar")}</span><button className="secondary" onClick={()=>{setSentCode(item.id);setStep("sent")}}>{w("查看開禮進度", "View gift progress")}</button>{item.status === "shared" && item.shareKey && <button className="secondary" onClick={()=>{setUrl(new URL(`/gift/${encodeURIComponent(item.shareKey)}`, window.location.origin).toString());setStep("share")}}>{w("查看分享連結", "View share link")}</button>}</div>)}<h2>{w("我收到的日曆", "Calendars I received")}</h2>{dashboard?.received.length === 0 && <p className="dashboard-empty">{w("還沒有收到日曆", "No calendars received yet")}</p>}{dashboard?.received.map(item=><a key={item.id} className={`dashboard-received${item.todayUnopened ? " is-glowing" : ""}`} href={`/received/${encodeURIComponent(item.id)}`}>{w("給", "For")} {item.recipientName} {item.todayUnopened && <span>{w("今天有禮物可以打開", "A gift is ready today")}</span>}</a>)}<form className="invite-entry" onSubmit={event=>{event.preventDefault();try { const value=inviteInput.trim(); const link=new URL(value,window.location.origin); if(link.origin!==window.location.origin || !/^\/gift\/[^/]+$/.test(link.pathname)) throw new Error("invalid"); window.location.assign(link.pathname+link.search); } catch {setInviteError(w("請輸入本站的禮物連結。", "Enter a gift link from this site."));}}}><label htmlFor="invite-link">{w("已經收到一個日曆了？貼上連結以領取。", "Received a calendar? Paste its link to claim it.")}</label><input id="invite-link" value={inviteInput} onChange={event=>{setInviteInput(event.target.value);setInviteError("")}} placeholder={w("貼上禮物連結", "Paste your gift link")}/><button type="submit" className="secondary">{w("領取", "Open")}</button>{inviteError&&<p role="alert">{inviteError}</p>}</form><p className="note">{environment === "preview" ? w("隔離測試站：已送出的資料會儲存在測試雲端。", "Isolated test site: submitted data is stored in the test cloud.") : environment === "local" ? w("已送出的資料會儲存在目前的測試環境。", "Submitted data is stored in the current test environment.") : w("已送出的禮物可在這裡查看。", "Find your sent gifts here.")}</p></div></div>}
    {step === "sent" && <SentProgress code={sentCode} onBack={()=>{setSentCode("");setStep("dashboard")}}/>}
    {step === "edit" && <div className="prototype-screen edit-screen">{editing===null&&<button className="back-circle" onClick={leaveEditor} aria-label={w("返回工作台", "Back to workshop")}><span aria-hidden="true">←</span><span className="zh-only">返回</span><span className="en-only">Back</span></button>}<header className="proto-header"><h1>{w("選7個禮物", "Choose 7 gifts")}</h1><p>{w("為倒數的每一天\n準備一份小驚喜", "A little surprise for\nevery day of the countdown.")}</p></header><div className="proto-content edit-content"><div className="slot-wrap"><div className="slots">{gifts.map((g,i)=><div key={i} className="slot-item"><button className="slot" onClick={()=>g ? startEdit(i) : setHintIndex(i)} aria-label={lang === "zh" ? `第 ${i+1} 份禮物 ${g ? names[g.type] : "未選擇"}` : `Gift ${i+1} ${g ? names[g.type] : "empty"}`}>{g ? <GiftArt gift={g} hideAudio/> : ""}<small>{g?names[g.type]:""}</small></button>{g&&<DragHandle label={w(`拖曳第 ${i+1} 份禮物至垃圾桶`, `Drag gift ${i+1} to delete`)} onDrop={target=>{if(target==="trash")updateGifts(gifts.map((item,j)=>i===j?null:item))}}/>}</div>)}</div></div><div className="trash-row"><div className="trash-drop" data-drop-target="trash">🗑 <small>{w("拖曳禮物刪除", "Drag here to delete")}</small></div></div>{hintIndex!==null&&<div className="gift-hint" role="status">{w("請從下方選擇照片、信件或禮物", "Choose a photo, letter, or gift below")}<span aria-hidden="true">↘</span></div>}<div className="gift-actions"><button onClick={()=>addGift("photo")}>＋ {w("照片", "Photo")}</button><button onClick={()=>addGift("letter")}>＋ {w("信件", "Letter")}</button><button onClick={()=>setTrinketOpen(true)}>＋ {w("小東西", "Trinket")}</button></div><p className="slot-count">{gifts.filter(Boolean).length} / 7</p><p className="note">{w("未送出的內容僅保留在目前頁面，離開後不會保存。", "Unsent content stays on this page and will not be saved if you leave.")}</p>{error&&<p role="alert">{error}</p>}</div><div className="proto-bottom"><button onClick={()=>{if(!ready){setError(w("請完成七份禮物。","Please complete all seven gifts."));return;}setError("");setStep("order");}}>{w("下一步：調整送禮順序", "Next: arrange gifts")}</button></div></div>}
    {step === "order" && <div className="prototype-screen"><header className="proto-header"><h1>Arrange</h1><p>{w("安排禮物順序", "Arrange your gifts")}</p></header><div className="proto-content"><button className="back-link" onClick={()=>setStep("edit")}>{w("← 返回", "← Back")}</button><h3 className="month-title">December 2026</h3><p className="calendar-hint">{w("點一下預覽禮物，拖曳把手交換順序", "Select a gift to preview; drag its handle to swap")}</p><div className="calendar-grid">{(lang==="zh"?["日","一","二","三","四","五","六"]:["S","M","T","W","T","F","S"]).map((day,i)=><div className="weekday" key={i}>{day}</div>)}<div/><div/>{Array.from({length:31},(_,i)=>{const date=i+1, index=date-19, g=gifts[index];return <div className={`datecell ${g?"enabled":""}`} key={date} data-drop-target={g?`order-${index}`:undefined}><span>{date}</span>{g&&<><button className="calendar-gift" onClick={()=>setInspecting(index)}>{names[g.type]}</button><DragHandle label={w(`拖曳 12 月 ${date} 日禮物交換位置`, `Drag December ${date} gift to swap`)} onDrop={target=>{if(target.startsWith("order-"))swap(index,Number(target.slice(6)))}}/></>}</div>})}</div><div className="shuffle-row"><button className="pill" onClick={()=>updateGifts(shuffle(gifts))}>Shuffle</button></div><details className="manual-order"><summary>{w("用按鈕調整順序", "Adjust order with buttons")}</summary><ol className="order-list">{gifts.map((g,i)=><li key={i}><span>12/{19+i} · {g&&names[g.type]}</span><div><button className="small" disabled={i===0} onClick={()=>move(i,-1)} aria-label={w(`將 12 月 ${19+i} 日禮物往前移`,`Move December ${19+i} earlier`)}>↑</button><button className="small" disabled={i===6} onClick={()=>move(i,1)} aria-label={w(`將 12 月 ${19+i} 日禮物往後移`,`Move December ${19+i} later`)}>↓</button></div></li>)}</ol></details></div><div className="proto-bottom"><button onClick={()=>setStep("preview")}>{w("預覽日曆與聖誕樹", "Preview calendar and tree")}</button></div></div>}
    {step === "preview" && <div className="prototype-screen"><div className="preview-banner">{w("這只是預覽", "This is only a preview")} / This is only a preview</div><header className="proto-header"><h1>Preview</h1><p>{w("預覽日曆與聖誕樹", "Preview calendar and tree")}</p></header><div className="proto-content"><button className="back-link" disabled={attemptActive || sending} onClick={()=>setStep("order")}>{w("← 返回排序", "← Back to arrangement")}</button><label htmlFor="recipient">{w("收件人名字（必填）", "Recipient name (required)")}</label><input id="recipient" disabled={attemptActive || sending} value={recipient} maxLength={80} onChange={e=>setRecipient(e.target.value)} /><div className="preview-switch"><button className="pill" aria-pressed={view==="calendar"} onClick={()=>setView("calendar")}>{w("日曆", "Calendar")}</button><button className="pill" aria-pressed={view==="tree"} onClick={()=>setView("tree")}>{w("聖誕樹", "Tree")}</button></div>{view === "tree" ? <div className="tree-placeholder">{w("聖誕樹占位圖", "Tree placeholder")}</div> : <div className="grid-preview">{gifts.map((g,i)=><button key={i} onClick={()=>setInspecting(i)}>12/{19+i}<br/>{g&&names[g.type]}</button>)}</div>}<p className="notice">{environment === "production" ? w("未送出的內容離開頁面後不會保存；確認成功後才會產生分享連結。", "Unsent content is lost when you leave; a share link appears only after success.") : w("請使用假資料。未送出的內容離開頁面後不會保存；確認成功後才會產生分享連結。", "Use sample data. Unsent content is lost when you leave; a share link appears only after success.")}</p>{error&&<p role="alert">{error}</p>}</div><div className="proto-bottom"><button disabled={sending} onClick={()=>void sendGifts()}>{sending ? w("處理中…", "Sending…") : attemptActive ? w("重試這次送出", "Retry this attempt") : w("確認送出", "Send gifts")}</button>{attemptActive && <button className="secondary" disabled={sending} onClick={()=>void returnToEditing()}>{w("結束這次送出並返回修改", "Close this attempt and edit")}</button>}{attemptActive && <button className="secondary" disabled={sending} onClick={checkSubmissionStatus}>{w("返回工作台查看狀態", "Check status in workshop")}</button>}</div></div>}
    {step === "share" && <div className="prototype-screen"><header className="proto-header"><h1>{w("你的驚喜準備好了", "Your surprise is ready")}</h1><p>{w("分享給你的朋友", "Share with your friend")}</p></header><div className="proto-content"><p>{environment === "production" ? w("分享連結", "Share link") : w("測試連結", "Test link")}</p><label className="sr-only" htmlFor="share-url">{environment === "production" ? w("分享連結", "Share link") : w("測試連結", "Test link")}</label><input id="share-url" readOnly value={url} onFocus={e=>e.target.select()} /><a href={url}>{environment === "production" ? w("開啟收件頁", "Open recipient page") : w("開啟收件人測試頁", "Open recipient test page")}</a><button onClick={()=>{if (!navigator.clipboard?.writeText) { setError(w("請長按上方連結並複製。", "Touch and hold the link above to copy it.")); return; } void navigator.clipboard.writeText(url).then(()=>setError(environment === "production" ? w("已複製連結", "Link copied") : w("已複製測試連結", "Test link copied"))).catch(()=>setError(w("請選取上方連結複製。","Select the link above to copy.")));}}>{environment === "production" ? w("複製連結", "Copy link") : w("複製測試連結", "Copy test link")}</button>{error&&<p role="status">{error}</p>}<button className="secondary" onClick={()=>setStep("dashboard")}>{w("返回工作台", "Back to workshop")}</button><p className="note">{environment === "preview" ? w("這是隔離測試站的連結，已送出的資料儲存在測試雲端。請勿使用私人資料。", "This link belongs to the isolated test site; submitted data is stored in the test cloud. Do not use personal data.") : environment === "local" ? w("這是測試環境的連結，已送出的資料儲存在目前的測試環境。請勿使用私人資料。", "This is a test environment link; submitted data is stored in the current test environment. Do not use personal data.") : w("將連結分享給收件人。", "Share this link with the recipient.")}</p>{environment !== "production" && <div className="feedback-area"><h3>{w("留言板（示範）", "Feedback (demo)")}</h3><p className="note">{w("留言只保留在此頁，未傳送給開發者。", "Feedback stays on this page and is not sent.")}</p><label htmlFor="feedback">{w("測試留言", "Sample feedback")}</label><textarea id="feedback" value={comment} onChange={e=>setComment(e.target.value)}/><button className="secondary" onClick={()=>{if(comment.trim()){setComments([...comments,comment]);setComment("");}}}>{w("加入測試留言", "Add sample feedback")}</button>{comments.map((c,i)=><p key={i}>{c}</p>)}</div>}</div></div>}
    {trinketOpen && <div className="overlay"><section className="dialog trinket-menu" role="dialog" aria-modal="true" aria-labelledby="trinket-title"><button className="modal-close" onClick={()=>setTrinketOpen(false)} aria-label={w("關閉", "Close")}>×</button><h2 id="trinket-title">{w("選個小東西", "Choose a trinket")}</h2>{(["bear","snow","ginger"] as Kind[]).map(kind=><button className="trinket-choice" key={kind} onClick={()=>{setTrinketOpen(false);addGift(kind)}}><img src={`/v14/${kind === "bear" ? "teddybear.png" : kind === "snow" ? "snow-globe.png" : "cookie-gingerbread-04.png"}`} alt=""/>{names[kind]}</button>)}</section></div>}
    {editing !== null && <GiftEditor testMode={environment !== "production"} key={editing} index={editing} initial={gifts[editing] ?? emptyGift(newKind)} onCancel={()=>setEditing(null)} onSave={gift=>{updateGifts(gifts.map((g,i)=>i===editing?gift:g));setEditing(null)}} onDelete={()=>{updateGifts(gifts.map((g,i)=>i===editing?null:g));setEditing(null)}}/>}
    {inspecting !== null && gifts[inspecting] && <div className="overlay"><section className="dialog" role="dialog" aria-modal="true" aria-label="禮物預覽"><h2>12/{19+inspecting} · {names[gifts[inspecting]!.type]}</h2><GiftArt gift={gifts[inspecting]!}/><p className="note">{w("這只是預覽", "Preview only")}</p><button className="secondary" onClick={()=>setInspecting(null)}>{w("關閉", "Close")}</button></section></div>}
  </div></main>;
}
