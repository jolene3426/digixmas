"use client";
import { useRef, useState, type PointerEvent } from "react";

export function DragHandle({label,onDrop}:{label:string;onDrop:(target:string)=>void}) {
  const start=useRef<{x:number;y:number}|null>(null); const [dragging,setDragging]=useState(false);
  function down(e:PointerEvent<HTMLButtonElement>){if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);start.current={x:e.clientX,y:e.clientY};setDragging(true);}
  function up(e:PointerEvent<HTMLButtonElement>){if(start.current&&Math.hypot(e.clientX-start.current.x,e.clientY-start.current.y)>10){const target=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>("[data-drop-target]"); if(target?.dataset.dropTarget)onDrop(target.dataset.dropTarget);}start.current=null;setDragging(false);}
  return <button type="button" className={`drag-handle ${dragging?"drag-active":""}`} aria-label={label} title={label} onPointerDown={down} onPointerUp={up} onPointerCancel={()=>{start.current=null;setDragging(false)}}>⋮⋮</button>;
}
