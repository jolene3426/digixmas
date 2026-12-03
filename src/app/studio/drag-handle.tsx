"use client";

import { useRef, useState, type PointerEvent, type ReactNode } from "react";

export function DragHandle({ label, onDrop, onActivate, className = "", children = "⋮⋮" }: {
  label: string;
  onDrop: (target: string) => void;
  onActivate?: () => void;
  className?: string;
  children?: ReactNode;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  const [dragging, setDragging] = useState(false);
  function down(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, y: event.clientY };
    moved.current = false;
    setDragging(true);
  }
  function up(event: PointerEvent<HTMLButtonElement>) {
    if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) {
      moved.current = true;
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-drop-target]");
      if (target?.dataset.dropTarget) onDrop(target.dataset.dropTarget);
    }
    start.current = null;
    setDragging(false);
  }
  return <button type="button" className={`drag-handle ${className} ${dragging ? "drag-active" : ""}`}
    aria-label={label} title={label} onPointerDown={down} onPointerUp={up}
    onClick={event => { if (event.detail === 0 || !moved.current) onActivate?.(); }}
    onPointerCancel={() => { start.current = null; setDragging(false); }}>{children}</button>;
}
