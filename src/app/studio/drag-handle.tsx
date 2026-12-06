"use client";

import { useEffect, useRef, useState, type KeyboardEventHandler, type PointerEvent, type ReactNode } from "react";
import "./drag-handle.css";

type Drag = {
  pointer: number; x: number; y: number;
  ghost?: HTMLElement;
  target?: HTMLElement;
};

function clearDrag(drag: Drag | null) {
  drag?.ghost?.remove();
  drag?.target?.removeAttribute("data-drag-over");
}

export function DragHandle({ label, onDrop, dropKind, onActivate, onKeyDown, describedBy, pressed, className = "", children }: {
  label: string;
  onDrop: (target: string) => void;
  dropKind: "order" | "trash";
  onActivate?: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
  describedBy?: string;
  pressed?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const [dragging, setDragging] = useState(false);
  useEffect(() => () => clearDrag(drag.current), []);

  function down(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || drag.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
    moved.current = false;
  }

  function hover(event: PointerEvent<HTMLButtonElement>) {
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-drop-target]");
    const name = target?.dataset.dropTarget;
    return target && !target.contains(event.currentTarget) &&
      (dropKind === "trash" ? name === "trash" : name?.startsWith("order-")) ? target : undefined;
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (!moved.current) {
      if (Math.hypot(dx, dy) <= 10) return;
      moved.current = true;
      const artwork = event.currentTarget.querySelector<HTMLElement>(".v15-thumbnail");
      if (artwork) {
        const source = artwork.getBoundingClientRect();
        const ghost = document.createElement("div");
        ghost.className = "gift-drag-preview";
        ghost.setAttribute("aria-hidden", "true");
        Object.assign(ghost.style, { width: `${artwork.offsetWidth}px`, height: `${artwork.offsetHeight}px` });
        const clone = artwork.cloneNode(true) as HTMLElement;
        clone.style.inset = "0";
        ghost.append(clone);
        document.body.append(ghost);
        const copy = clone.getBoundingClientRect();
        ghost.style.left = `${source.left - copy.left}px`;
        ghost.style.top = `${source.top - copy.top}px`;
        current.ghost = ghost;
      }
      setDragging(true);
    }
    if (current.ghost) current.ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    const target = hover(event);
    if (target !== current.target) {
      current.target?.removeAttribute("data-drag-over");
      target?.setAttribute("data-drag-over", "");
      current.target = target;
    }
  }

  function finish(event: PointerEvent<HTMLButtonElement>, drop: boolean) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    const traveled = Math.hypot(event.clientX - current.x, event.clientY - current.y) > 10;
    const target = drop && (moved.current || traveled) ? hover(event)?.dataset.dropTarget : undefined;
    moved.current ||= traveled;
    clearDrag(current);
    drag.current = null;
    setDragging(false);
    if (target) onDrop(target);
  }

  return <button type="button" className={`drag-handle ${className} ${dragging ? "drag-active" : ""}`}
    aria-pressed={pressed} aria-label={label} aria-describedby={describedBy} title={label} onKeyDown={onKeyDown}
    onPointerDown={down} onPointerMove={move} onPointerUp={event => finish(event, true)}
    onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}
    onClick={event => { if (event.detail === 0 || !moved.current) onActivate?.(); }}>{children}</button>;
}
