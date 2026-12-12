"use client";

import { withPreviewLanguage } from "@/lib/preview-language";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import type { ReceiverView } from "@/storage/types";
import type { MediaCache } from "@/lib/client-media-cache";
import { useWords } from "../../studio/controls";
import GiftDialog from "../../studio/gift-dialog";
import { GiftArt, type Gift } from "../../studio/gifts";
import artworkHulls from "../../studio/workshop-artwork.json";
import StitchedButton from "../../studio/stitched-button";
import GiftReveal from "./gift-reveal";
import { createTreeKeepsake } from "./tree-keepsake";
import { isGiftDropTarget, ornamentRotation, ornamentHeight, pointerGesture, receiverTreeCopy, treeAsset, treeLights, treePositions, treeState } from "./tree-state";
import "../../studio/gift-workshop.css";
import "./receiver-tree.css";

type Slot = ReceiverView["slots"][number];
type Media = Record<number, string>;
function giftFrom(slot: Slot, media?: string): Gift | null {
  const item = slot.content;
  if (!item?.kind) return null;
  return { type: item.kind, text: item.note, signature: item.signature, caption: item.caption,
    frame: item.frame, paper: item.paper, dough: item.dough,
    photo: item.image ? media : undefined, audio: item.audio ? media : undefined };
}
function artBounds(gift: Gift) {
  const file = gift.type === "photo" ? `polaroid-0${(gift.frame ?? 0) + 1}.png`
    : gift.type === "letter" ? `letter-0${(gift.paper ?? 0) + 1}.png` : gift.type === "bear" ? "teddybear.png"
    : gift.type === "snow" ? "snow-globe.png" : `cookie-${gift.dough === "巧克力豆" ? "chocolate" : "gingerbread"}-04.png`;
  const points = (artworkHulls as Record<string, number[][]>)[file];
  const xs = points.map(([x]) => x), ys = points.map(([,y]) => y);
  const left = Math.min(...xs), top = Math.min(...ys);
  return { left, top, width: Math.max(...xs)-left, height: Math.max(...ys)-top };
}
function Ornament({ gift }: { gift: Gift }) {
  const { left, top, width, height } = artBounds(gift);
  return <span className="r07-visible" style={{ aspectRatio: width/height }}>
    <span className="r07-art-box v15-thumbnail" style={{ width: `${100/width}%`, height: `${100/height}%`, left: `${-100*(left+.5)/width}%`, top: `${-100*(top+.5)/height}%` }}>
      <GiftArt gift={gift} thumbnail hideAudio />
    </span>
  </span>;
}
function ornaments(gifts: (Gift | null)[], onOpen?: (index: number) => void, names?: Record<Gift["type"],string>, fresh?: number | null) {
  return treePositions.map(([x,y],index)=>{
    const gift=gifts[index];
    if(!gift)return null;
    const bounds=artBounds(gift);
    const style={ left:`${x}%`, top:`${y}%`, width:`${100*ornamentHeight*bounds.width/bounds.height}%`, "--tilt":`${ornamentRotation(index)}deg` } as CSSProperties;
    return onOpen
      ? <button key={index} type="button" className={`r07-ornament${fresh===index?" fresh":""}`} style={style} onClick={()=>onOpen(index)} aria-label={names?.[gift.type]}><Ornament gift={gift}/></button>
      : <span key={index} className="r07-ornament" style={style}><Ornament gift={gift}/></span>;
  });
}
function TreeArt({ gifts, onOpen, fresh }: {gifts:(Gift|null)[];onOpen?:(index:number)=>void;fresh?:number|null}) {
  const {w}=useWords();
  const names={letter:w("打開信件","Open letter"),photo:w("打開照片","Open photo"),bear:w("打開泰迪熊","Open teddy bear"),snow:w("打開雪景球","Open snow globe"),ginger:w("打開薑餅人","Open gingerbread")};
  return <>
    <div className="r07-tree-crop"><img src={treeAsset} alt="" fetchPriority="high" decoding="async" /></div>
    {treeLights.map(([x,y],i)=><i aria-hidden="true" key={i} className={i===0?"r07-light r07-star":"r07-light"} style={{left:`${x}%`,top:`${y}%`,"--delay":`${-i*.47}s`} as CSSProperties}/>)}
    {ornaments(gifts,onOpen,names,fresh)}
  </>;
}
export default function ReceiverTree({ mediaCache, calendar, date, selected, onHang, onBack, busy, error }: {
  mediaCache: MediaCache; calendar: ReceiverView; date: string; selected: number | null; onHang: () => void; onBack: () => void; busy: boolean; error: string;
}) {
  const { lang, w } = useWords();
  const room = useRef<HTMLElement>(null), target = useRef<HTMLDivElement>(null), giftArt = useRef<HTMLDivElement>(null);
  const drag = useRef<{id:number;x:number;y:number}|null>(null);
  const suppressClickUntil = useRef(0);
  const returnTimer = useRef<number | null>(null);
  const [dropActive,setDropActive]=useState(false);
  const [dropNotice,setDropNotice]=useState("");
  const [fresh,setFresh]=useState<number|null>(null);
  const [active, setActive] = useState<number|null>(null);
  const [media,setMedia]=useState<Media>({});
  const [mediaFailures,setMediaFailures]=useState<Record<number,string>>({});
  const [mediaRetry,setMediaRetry]=useState(0);
  const [sharing,setSharing]=useState(false);
  const [jpeg,setJpeg]=useState("");
  const [notice,setNotice]=useState("");
  const [shareLoading,setShareLoading]=useState(false);
  const slots=[...calendar.slots].sort((a,b)=>a.date.localeCompare(b.date));
  const selectedSlot=slots.find(slot=>slot.id===selected);
  const pending=selectedSlot&&!selectedSlot.progress.hangingAt?giftFrom(selectedSlot,media[selectedSlot.id]):null;
  const status=treeState(date,slots);
  const night=!pending&&status.count>0;
  const shareBlocked=slots.some(slot=>slot.progress.openedAt&&!slot.progress.hangingAt);
  const { title, subtitle } = receiverTreeCopy(date, !!pending, status, w, slots[6]?.date);
  const mediaIds=slots.filter(slot=>(slot.progress.hangingAt || slot.id===selected) && slot.content?.image).map(slot=>slot.id).join(",");
  useEffect(()=>()=>{ if(returnTimer.current) window.clearTimeout(returnTimer.current); },[]);
  useEffect(()=>{
    if(!mediaIds)return;
    let active=true;
    void mediaCache.getMany(calendar.id,mediaIds.split(",").map(Number))
      .then(result=>{
        if(!active)return;
        setMedia(previous=>({...previous,...result.media}));
        setMediaFailures(previous=>{
          const next={...previous};
          for(const day of mediaIds.split(",").map(Number)) delete next[day];
          return {...next,...result.failures};
        });
      })
      .catch(()=>{});
    return ()=>{active=false;};
  },[calendar.id,mediaIds,mediaCache,mediaRetry]);
  const activeAudio=active === null ? undefined : slots[active];
  useEffect(()=>{
    if (!activeAudio?.content?.audio || !activeAudio.progress.hangingAt) return;
    let current=true;
    void mediaCache.getMany(calendar.id,[activeAudio.id]).then(result=>{
      if(!current)return;
      setMedia(previous=>({...previous,...result.media}));
      setMediaFailures(previous=>{
        const next={...previous};
        delete next[activeAudio.id];
        return {...next,...result.failures};
      });
    }).catch(()=>{});
    return ()=>{current=false;};
  },[activeAudio?.id,activeAudio?.content?.audio,activeAudio?.progress.hangingAt,calendar.id,mediaCache,mediaRetry]);
  const gifts=slots.map(slot=>slot.progress.hangingAt?giftFrom(slot,media[slot.id]):null);
  const activeGift=active===null?null:gifts[active];
  function hang() {
    if(busy || !selectedSlot || !pending)return;
    setDropActive(false);
    setDropNotice("");
    setFresh(slots.findIndex(slot=>slot.id===selectedSlot.id));
    onHang();
  }
  function updateDropActive(element: HTMLButtonElement) {
    const tree = target.current?.getBoundingClientRect();
    const active = !!tree && isGiftDropTarget(element.getBoundingClientRect(), tree);
    setDropActive(previous => previous === active ? previous : active);
    return active;
  }
  function move(event:PointerEvent<HTMLButtonElement>){
    if(drag.current?.id!==event.pointerId)return;
    event.currentTarget.style.transform=`translate(${event.clientX-drag.current.x}px,${event.clientY-drag.current.y}px)`;
    updateDropActive(event.currentTarget);
  }
  function returnGift(element: HTMLButtonElement) {
    element.dataset.returning="true";
    window.requestAnimationFrame(()=>{ element.style.transform=""; });
    if(returnTimer.current) window.clearTimeout(returnTimer.current);
    returnTimer.current=window.setTimeout(()=>{ delete element.dataset.returning; },320);
  }
  function release(event:PointerEvent<HTMLButtonElement>,drop:boolean){
    if(drag.current?.id!==event.pointerId)return;
    const start=drag.current;
    const element=event.currentTarget;
    const gesture=pointerGesture(start,{x:event.clientX,y:event.clientY});
    const canDrop=drop && updateDropActive(element);
    drag.current=null;
    delete element.dataset.grabbed;
    setDropActive(false);
    // Pointerup is followed by click; the gesture already decided the result.
    suppressClickUntil.current=Date.now()+700;
    if(drop && (gesture==="tap" || canDrop)){
      element.style.transform="";
      hang();
      return;
    }
    if(drop && gesture==="drag") {
      setDropNotice(w("再拖近一點，或點一下禮物掛上","Drag a little closer, or tap the gift to hang it"));
    }
    returnGift(element);
  }
  async function share(){
    if(!room.current||!target.current||busy||shareLoading||shareBlocked)return;
    setNotice("");setShareLoading(true);setJpeg("");setSharing(true);
    try {
      setJpeg(await createTreeKeepsake(target.current,lang,gifts,{title,subtitle},status.complete));
    } catch {setNotice(w("無法建立聖誕樹圖片，請再試一次。","Could not create the tree image. Please try again."));}
    finally {setShareLoading(false);}
  }
  return <main ref={room} className={`studio gift-workshop r07-room${night?" night":""}${status.complete?" finale":""}`} lang={lang==="zh"?"zh-Hant":"en"} data-lang={lang}>
    <div className="v15-frame" aria-hidden="true"><i/><i/><i/><i/></div>
    {status.snow&&!pending&&<div className="r07-snow" aria-hidden="true">{Array.from({length:48},(_,i)=>{
      const duration=18+(i*7)%17;return <i key={i} style={{"--x":`${(i*37+7)%100}%`,"--size":`${2+(i*7%13)/4}px`,"--duration":`${duration}s`,"--delay":`${-duration*((i*29)%48)/48}s`,"--drift":`${-18+i*13%37}px`,"--opacity":.24+(i*11%40)/100} as CSSProperties}/>;
    })}</div>}
    <a className="r07-back r07-top" href="/studio">{w("‹ 回到我的工作坊","‹ Back to my workshop")}</a>
    <div className="r07-content">
      <header><h1>{title}</h1>{error ? <p role="alert">{error}</p> : Object.keys(mediaFailures).length ? <p className="r07-media-notice" role="status">{w("有一份照片或錄音暫時無法讀取，其他禮物不受影響。","One photo or recording could not be loaded. The other gifts are unaffected.")} <button type="button" onClick={()=>setMediaRetry(value=>value+1)}>{w("重試","Retry")}</button></p> : dropNotice ? <p role="status">{dropNotice}</p> : subtitle&&<p>{subtitle}</p>}</header>
      <div className="r07-stage">
        <div className={`r07-tree${dropActive ? " drop-active" : ""}`} ref={target} aria-label={w("聖誕樹","Christmas tree")}>
          <TreeArt gifts={gifts} onOpen={busy ? undefined : setActive} fresh={fresh}/>
        </div>
      </div>
      <div className="r07-actions">
        {pending ? <><button type="button" className="r07-pending" disabled={busy} aria-label={w("點一下或拖動禮物到樹上，或按 Enter 掛上","Tap or drag the gift onto the tree, or press Enter to hang")}
          onPointerDown={event=>{if(event.button!==0)return;if(returnTimer.current)window.clearTimeout(returnTimer.current);delete event.currentTarget.dataset.returning;event.currentTarget.style.transform="";setDropNotice("");drag.current={id:event.pointerId,x:event.clientX,y:event.clientY};event.currentTarget.dataset.grabbed="true";event.currentTarget.setPointerCapture(event.pointerId);}}
          onPointerMove={move} onPointerUp={event=>release(event,true)} onPointerCancel={event=>release(event,false)} onLostPointerCapture={event=>release(event,false)}
          onClick={event=>{if(event.detail!==0 && Date.now()<suppressClickUntil.current){suppressClickUntil.current=0;return;}if(event.detail===0)hang();}}><Ornament gift={pending}/></button><button className="r07-back" type="button" disabled={busy} onClick={onBack}>{w("‹ 返回","‹ Back")}</button></>
          : <><StitchedButton onClick={()=>void share()} disabled={busy||shareLoading||shareBlocked}>{w("分享我的聖誕樹","Share my tree")}</StitchedButton><button className="r07-back" type="button" disabled={busy} onClick={onBack}>{w("‹ 返回","‹ Back")}</button></>}
      </div>
    </div>
    {active !== null && activeGift && <GiftReveal angle={ornamentRotation(active)} gift={activeGift} art={giftArt} onClose={()=>setActive(null)} onHang={()=>{}} onShare={()=>{}} onArtworkChange={()=>{}} shareBusy={false} notice="" treeGift />}
    {sharing&&<GiftDialog title={w("分享我的聖誕樹","Share my tree")} variant="r07-share" onClose={()=>setSharing(false)} dismissOutside>
      <div className="r07-tree r07-share-tree"><TreeArt gifts={gifts}/></div>
      <div className="r07-actions">
        <StitchedButton disabled={shareLoading} onClick={async()=>{
          if(!jpeg){void share();return;}
          try {
            const bytes=Uint8Array.from(atob(jpeg.split(",")[1]),character=>character.charCodeAt(0));
            const file=new File([bytes],"digixmas-tree.jpg",{type:"image/jpeg"});
            if(navigator.share && navigator.canShare?.({files:[file]})) await navigator.share({files:[file]});
            else {const a=document.createElement("a");a.href=jpeg;a.download=file.name;document.body.append(a);a.click();a.remove();}
          } catch(error) {if(!(error instanceof Error && error.name==="AbortError"))setNotice(w("無法分享圖片，請再試一次。","Could not share the image. Please try again."));}
        }}>{w("分享圖片","Share image")}</StitchedButton>
        <button className="r07-share-site" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(withPreviewLanguage("https://digi-xmas.com", lang));setNotice(w("已複製網址！","Link copied!"));}catch{setNotice(w("無法複製網址，請再試一次。","Could not copy the link. Please try again."));}}}>{notice === w("已複製網址！","Link copied!") ? notice : w("複製 DigiXmas 網址","Copy DigiXmas link")}</button>
        {notice && notice !== w("已複製網址！","Link copied!") && <p role="status">{notice}</p>}
      </div>
    </GiftDialog>}
  </main>;
}
