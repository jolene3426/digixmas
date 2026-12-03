"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useWords } from "./controls";
import VoiceRecorder from "./voice-recorder";
import GiftDialog from "./gift-dialog";
import StitchedButton from "./stitched-button";
import { centeredCrop, photoApertures, photoCropRect } from "./photo-apertures";
import { pauseForRecording, playEditorEffect } from "./editor-audio";

export type Kind = "letter" | "photo" | "bear" | "snow" | "ginger";
export type Gift = { type: Kind; text: string; signature: string; photo?: string; photoSource?: string; caption?: string; frame?: number; paper?: number; dough?: string; recorded?: boolean; audio?: string; crop?: typeof centeredCrop };
export const labels: Record<Kind, string> = { letter: "信件", photo: "照片", bear: "泰迪熊", snow: "雪球", ginger: "薑餅人" };
export const emptyGift = (type: Kind): Gift => ({ type, text: "", signature: "" });

const assetPath = "/v14/workshop";
const choices = [0, 1, 2, 3];
const count = (text: string) => Array.from(text).length;
const limit = (text: string, size: number) => Array.from(text).slice(0, size).join("");
function trinketPath(kind: Kind, dough?: string, stage = 4, popup = false) {
  return `${assetPath}/${kind === "bear" ? (popup ? "teddybear-popup.png" : "teddybear.png") :
    kind === "snow" ? "snow-globe.png" : `cookie-${dough === "巧克力豆" ? "chocolate" : "gingerbread"}-0${stage}.png`}`;
}

function Polaroid({ gift }: { gift: Gift }) {
  const frame = gift.frame ?? 0;
  const [left, top, width, height] = photoApertures[frame] ?? photoApertures[0];
  return <span className="v15-polaroid">
    {gift.photo && <img className="v15-photo-window" src={gift.photo} alt=""
      style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }} />}
    <img className="v15-photo-frame" src={`${assetPath}/polaroid-0${frame + 1}.png`} alt="" />
  </span>;
}

export function GiftArt({ gift, hideAudio = false, thumbnail = false }: {
  gift: Gift; hideAudio?: boolean; thumbnail?: boolean;
}) {
  const { w, lang } = useWords();
  const names = lang === "zh" ? labels : { letter:"Letter", photo:"Photo", bear:"Teddy Bear", snow:"Snow Globe", ginger:"Gingerbread" };
  if (gift.type === "letter") {
    const art = <img src={`${assetPath}/letter-0${(gift.paper ?? 0) + 1}.png`} alt={thumbnail ? "" : w("信紙", "Stationery")} />;
    return thumbnail ? art : <div className="letter-paper">{art}<div className="letter-words"><div>{gift.text}</div><span>{gift.signature}</span></div></div>;
  }
  if (gift.type === "photo") return thumbnail ? <Polaroid gift={gift} /> :
    <div className="v15-photo-gift"><Polaroid gift={gift} />{gift.caption && <p>{gift.caption}</p>}</div>;
  const image = <img src={trinketPath(gift.type, gift.dough)} alt={thumbnail ? "" : names[gift.type]} />;
  return thumbnail ? image : <div className="v14-trinket">{image}{
    gift.type === "ginger" && <span>{w("口味", "Flavor")}：{gift.dough === "巧克力豆" ? w("巧克力豆", "Chocolate chip") : w("原味", "Classic")}</span>
  }{gift.type === "bear" && !hideAudio && (gift.audio ?
    <audio controls loop src={gift.audio} aria-label={w("播放熊熊錄音", "Play teddy bear recording")} /> :
    <span>{w("尚未錄音", "No recording")}</span>)}</div>;
}

function drawCrop(canvas: HTMLCanvasElement, image: HTMLImageElement, frame: number, crop: typeof centeredCrop) {
  const { sx, sy, sw, sh, ratio } = photoCropRect(image.naturalWidth, image.naturalHeight, frame, crop);
  canvas.width = 480;
  canvas.height = Math.round(480 / ratio);
  const context = canvas.getContext("2d");
  if (!context) return false;
  context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return true;
}

function PhotoCrop({ source, frame, initial, onDone }: {
  source: string; frame: number; initial?: typeof centeredCrop;
  onDone: (photo: string, crop: typeof centeredCrop) => void;
}) {
  const { w } = useWords();
  const [crop, setCrop] = useState(initial ?? centeredCrop);
  const [loaded, setLoaded] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x:number;y:number;crop:typeof centeredCrop } | null>(null);
  useEffect(() => {
    if (loaded && image.current && preview.current) drawCrop(preview.current, image.current, frame, crop);
  }, [crop, frame, loaded]);
  function dragStart(event: PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x:event.clientX, y:event.clientY, crop };
  }
  function dragMove(event: PointerEvent<HTMLCanvasElement>) {
    const img = image.current;
    const start = drag.current;
    if (!img?.naturalWidth || !start) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const { sw, sh } = photoCropRect(img.naturalWidth, img.naturalHeight, frame, start.crop);
    const clamp = (value: number) => Math.min(100, Math.max(0, value));
    setCrop({
      zoom:start.crop.zoom,
      x:img.naturalWidth > sw ? clamp(start.crop.x - (event.clientX-start.x)*sw/bounds.width*100/(img.naturalWidth-sw)) : start.crop.x,
      y:img.naturalHeight > sh ? clamp(start.crop.y - (event.clientY-start.y)*sh/bounds.height*100/(img.naturalHeight-sh)) : start.crop.y,
    });
  }
  return <div className="v15-crop">
    <img ref={image} src={source} alt="" hidden onLoad={() => setLoaded(true)} />
    <canvas ref={preview} aria-label={w("照片裁切預覽", "Photo crop preview")} onPointerDown={dragStart}
      onPointerMove={dragMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
    {(["zoom", "x", "y"] as const).map(key => (
      <label key={key}>
        {key === "zoom" ? w("縮放", "Zoom") : key === "x" ? w("左右位置", "Horizontal position") : w("上下位置", "Vertical position")}
        <input type="range" min={key === "zoom" ? 1 : 0} max={key === "zoom" ? 3 : 100}
          step={key === "zoom" ? .05 : 1} value={crop[key]} onChange={event => setCrop({...crop,[key]:Number(event.target.value)})} />
      </label>
    ))}
    <StitchedButton disabled={!loaded} onClick={() => {
      if (image.current && preview.current && drawCrop(preview.current, image.current, frame, crop)) {
        onDone(preview.current.toDataURL("image/jpeg", .85), crop);
      }
    }}>{w("完成", "Done")}</StitchedButton>
  </div>;
}

function Carousel({ type, value, onChange, children }: {
  type: "photo" | "letter"; value: number; onChange: (value: number) => void; children: ReactNode;
}) {
  const { w } = useWords();
  const swipe = useRef<number | null>(null);
  const label = type === "photo" ? w("相框", "Frame") : w("信紙", "Paper");
  return <>
    <div className={`v15-carousel v15-carousel-${type}`}>
      <button type="button" className="v15-arrow" onClick={() => onChange((value + 3) % 4)}
        aria-label={w(`上一款${label}`, `Previous ${label.toLowerCase()}`)}>‹</button>
      <div className="v15-carousel-art" onTouchStart={e => { swipe.current = e.touches[0]?.clientX ?? null; }}
        onTouchEnd={e => {
          const delta = (e.changedTouches[0]?.clientX ?? 0) - (swipe.current ?? 0);
          if (swipe.current !== null && Math.abs(delta) > 35) onChange((value + (delta < 0 ? 1 : 3)) % 4);
          swipe.current = null;
        }}>{children}</div>
      <button type="button" className="v15-arrow" onClick={() => onChange((value + 1) % 4)}
        aria-label={w(`下一款${label}`, `Next ${label.toLowerCase()}`)}>›</button>
    </div>
    <div className="v15-dots">{choices.map(i => <button type="button" key={i} aria-label={`${label} ${i + 1}`}
      aria-pressed={value === i} onClick={() => onChange(i)} />)}</div>
    <p className="v15-editor-line">{type === "photo" ? w("選個相框", "Choose a frame") : w("選個信紙", "Choose paper")}</p>
  </>;
}

type Flake = { x: number; y: number; r: number; drift: number; duration: number };
function Snow({ show, flakes }: { show: number; flakes: Flake[] }) {
  const clip = useId();
  return show > 0 ? <svg key={show} viewBox="0 0 520 650" className="v15-snow-layer" aria-hidden="true">
    <defs><clipPath id={clip}><ellipse cx="262" cy="258" rx="173" ry="169" /></clipPath></defs>
    <g clipPath={`url(#${clip})`}>{flakes.map(({x,y,r,drift,duration}, i) => (
      <circle key={i} cx={x} cy={y} r={r} fill="white" ref={node => {
        node?.animate?.([{ transform:"translate(0px,-24px)",opacity:0 }, { opacity:.95,offset:.12 },
          { transform:`translate(${drift}px,110px)`,opacity:0 }], { duration,fill:"both" });
      }} />
    ))}</g>
  </svg> : null;
}

export function GiftEditor({ initial, onCancel, onSave, onDelete, testMode }: {
  testMode: boolean; index: number; initial: Gift; onCancel: () => void; onSave: (gift: Gift) => void; onDelete: () => void;
}) {
  const { w } = useWords();
  const [draft, setDraft] = useState(initial);
  const [stage, setStage] = useState<"edit" | "letter-preview" | "crop">("edit");
  const [source, setSource] = useState(initial.photoSource ?? initial.photo ?? "");
  const [error, setError] = useState("");
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [flakes, setFlakes] = useState<Flake[]>([]);
  const [snowfall, setSnowfall] = useState(0);
  const [doughStep, setDoughStep] = useState(1);
  const upload = useRef<HTMLInputElement>(null);
  const imageRequest = useRef(0);
  const frame = draft.frame ?? 0;
  const paper = draft.paper ?? 0;

  useEffect(() => () => { imageRequest.current++; pauseForRecording(false); }, []);

  function close() {
    if (stage !== "edit") { setStage("edit"); return; }
    if (voiceBusy && !window.confirm(w("停止錄音並關閉？", "Stop recording and close?"))) return;
    if (draft !== initial && (draft.photo || draft.text || draft.signature || draft.audio) &&
      !window.confirm(w("關閉後不會保留這份禮物的修改。確定關閉？", "Discard this gift’s unsaved changes?"))) return;
    onCancel();
  }

  function choose(file?: File) {
    if (!file) return;
    const request = ++imageRequest.current;
    if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
      setError(w("請選擇 10 MB 以內的圖片。", "Choose an image up to 10 MB."));
      return;
    }
    const unreadable = () => {
      if (request === imageRequest.current) setError(w("無法讀取圖片。", "Could not read this image."));
    };
    const reader = new FileReader();
    reader.onerror = unreadable;
    reader.onload = () => {
      const value = reader.result;
      if (typeof value !== "string" || request !== imageRequest.current) return;
      const image = new Image();
      image.onerror = unreadable;
      image.onload = () => {
        if (request !== imageRequest.current) return;
        const canvas = document.createElement("canvas");
        if (!drawCrop(canvas, image, frame, centeredCrop)) { unreadable(); return; }
        setSource(value);
        setDraft(current => ({...current, photo:canvas.toDataURL("image/jpeg", .85), photoSource:value, crop:centeredCrop}));
        setError("");
      };
      image.src = value;
    };
    reader.readAsDataURL(file);
  }

  function poke() {
    const next = Math.min(4, doughStep + 1);
    setDoughStep(next);
    playEditorEffect(next === 4 ? "sfx-oven-ding" : `sfx-clay-${Math.max(1, next - 1)}`);
  }

  function makeSnow() {
    setFlakes(Array.from({length:38}, () => ({
      x:100+Math.random()*325, y:85+Math.random()*295, r:2+Math.random()*3, drift:(Math.random()-.5)*55, duration:1600+Math.random()*1600,
    })));
    setSnowfall(n => n+1);
    playEditorEffect("sfx-snowglobe-shake");
  }

  const titles = {
    photo:w("照片", "Frame a memory"), letter:w("寫點什麼", "Pen a letter"), bear:w("泰迪熊", "Teddy Bear"),
    snow:w("雪花球", "Snow Globe"), ginger:w("薑餅人", "Gingerbread"),
  };
  const title = stage === "crop" ? w("調整照片", "Adjust photo") :
    stage === "letter-preview" ? w("信件預覽", "Letter preview") : titles[draft.type];
  const done = w("完成", draft.type === "photo" ? "Done" : "Done!");
  const alreadySaved = Boolean(initial.photo || initial.text || initial.audio || initial.type === "snow" || initial.dough);
  return <GiftDialog title={title} variant={stage === "edit" ? draft.type : stage} onClose={close}>
    {stage === "crop" ? (
      <PhotoCrop source={source} frame={frame} initial={draft.crop} onDone={(photo, crop) => {
        setDraft({...draft,photo,photoSource:source,crop}); setStage("edit");
      }} />
    ) : stage === "letter-preview" ? <>
      <GiftArt gift={draft} />
      <StitchedButton onClick={() => onSave(draft)}>{done}</StitchedButton>
    </> : draft.type === "photo" ? <>
      <Carousel type="photo" value={frame} onChange={i => setDraft({...draft,frame:i})}>
        {draft.photo ? <button type="button" className="v15-adjust" onClick={() => setStage("crop")}
          aria-label={w("調整照片", "Adjust photo")}><Polaroid gift={draft} /></button> : <Polaroid gift={draft} />}
      </Carousel>
      <input ref={upload} type="file" accept="image/*" hidden
        onChange={event => { choose(event.target.files?.[0]); event.target.value = ""; }} />
      <button type="button" className="v15-upload" onClick={() => upload.current?.click()}>{w("＋ 上傳照片", "+ Upload photo")}</button>
      <p className="v15-limit">{w("單張最多 10 MB", "Max file size 10MB")}</p>
      {testMode && <span className="sr-only">{w("僅使用測試照片", "Use sample photos in this environment.")}</span>}
      <input className="v15-caption-input" aria-label={w("照片留言（選填）", "Photo caption (optional)")}
        placeholder={w("留個言吧～", "Write a little note")} value={draft.caption ?? ""}
        onChange={e => setDraft({...draft,caption:limit(e.target.value,45)})} />
      <p className="v15-count">{count(draft.caption ?? "")}/45</p>
      <StitchedButton disabled={!draft.photo} onClick={() => onSave(draft)}>{done}</StitchedButton>
    </> : draft.type === "letter" ? <>
      <Carousel type="letter" value={paper} onChange={i => setDraft({...draft,paper:i})}>
        <img src={`${assetPath}/letter-0${paper+1}.png`} alt={w("信紙預覽", "Stationery preview")} />
      </Carousel>
      <label htmlFor="letter">{w("信件內容", "Letter content")}</label>
      <textarea id="letter" value={draft.text} onChange={e => setDraft({...draft,text:limit(e.target.value,250)})} />
      <p className="v15-count">{count(draft.text)}/250</p>
      <label htmlFor="signature">{w("給個簽名吧！", "Sign it")}</label>
      <input id="signature" maxLength={100} value={draft.signature} onChange={e => setDraft({...draft,signature:e.target.value})} />
      <StitchedButton disabled={!draft.text.trim()} onClick={() => setStage("letter-preview")}>
        {w("預覽信件", "Preview letter")}
      </StitchedButton>
    </> : <>
      {draft.type === "bear" ? <>
        <img className="v15-trinket-stage" src={trinketPath("bear",undefined,4,true)} alt="" />
        <p className="v15-editor-line">{w("讓小熊開口說話！", "Let the bear speak!")}</p>
        <VoiceRecorder audio={draft.audio} onChange={audio => setDraft(current => ({...current,audio,recorded:!!audio}))}
          onBusyChange={busy => { pauseForRecording(busy); setVoiceBusy(busy); }} />
      </> : draft.type === "snow" ? <>
        <button type="button" className="v15-trinket-stage"
          onClick={event => {
            makeSnow();
            if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
              event.currentTarget.animate?.([
                {transform:"rotate(0)"},{transform:"rotate(-4deg)"},{transform:"rotate(4deg)"},{transform:"rotate(0)"},
              ], {duration:500});
            }
          }} aria-label={w("點一下看下雪", "Tap to make it snow")}>
          <img src={trinketPath("snow")} alt="" /><Snow show={snowfall} flakes={flakes} />
        </button>
        <p className="v15-editor-line">{w("按一下會下雪哦～", "Tap to make it snow!")}</p>
      </> : <>
        <button type="button" className="v15-trinket-stage" onClick={poke} aria-label={w("戳戳麵糰", "Poke the dough")}>
          <img src={trinketPath("ginger",draft.dough,doughStep)} alt="" />
        </button>
        <p className="v15-editor-line">{doughStep === 4 ? w("收件人也會經歷一樣的捏麵團過程唷", "The recipient will\nshape the dough too!") :
          w("選擇口味，\n戳一下麵糰！", "Pick a flavor and\ngive the dough a poke!")}</p>
        <div className="v15-flavors">{["原味","巧克力豆"].map(flavor => (
          <button type="button" key={flavor} aria-pressed={(draft.dough ?? "原味") === flavor}
            onClick={() => { setDraft({...draft,dough:flavor}); setDoughStep(1); }}>
            {flavor === "原味" ? w("原味", "Classic") : w("巧克力", "Chocolate")}
          </button>
        ))}</div>
      </>}
      <StitchedButton disabled={voiceBusy || (draft.type === "bear" && !draft.audio)}
        onClick={() => onSave(draft.type === "ginger" && !draft.dough ? {...draft,dough:"原味"} : draft)}>
        {done}
      </StitchedButton>
    </>}
    {error && <p role="alert">{error}</p>}
    {alreadySaved && stage === "edit" && !voiceBusy && <button type="button" className="v15-keyboard-delete"
      onClick={onDelete}>{w("刪除這份禮物", "Delete gift")}</button>}
  </GiftDialog>;
}
