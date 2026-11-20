"use client";
import { useEffect, useState } from "react";
import { GiftArt, labels, type Gift } from "../../studio/gifts";
import CalendarReminder from "./calendar-reminder";
type Calendar = {recipient:string;gifts:Gift[]};
export default function Receiver({id}:{id:string}) { const [data,setData]=useState<Calendar|null>(null);const [error,setError]=useState(""); useEffect(()=>{fetch(`/api/demo-calendar?id=${encodeURIComponent(id)}`).then(async r=>{const x=await r.json();if(!r.ok)throw new Error(x.error);setData(x);}).catch(e=>setError(e.message));},[id]);return <main className="studio"><div className="studio-inner"><p className="demo-label">收件人連通測試 · 假資料</p>{error?<p role="alert">{error}</p>:!data?<p>載入中…</p>:<><h1>給 {data.recipient} 的測試日曆</h1><p>測試用途：日期解鎖、收件人登入與掛樹尚未接入。</p><CalendarReminder/><ol className="order-list">{data.gifts.map((g,i)=><li key={i}><div>12/{19+i} · {labels[g.type]}<GiftArt gift={g}/></div></li>)}</ol></>}</div></main> }
