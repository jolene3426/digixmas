"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useWords } from "./controls";
import "./gift-editors.css";

export default function GiftDialog({ title, variant, onClose, children, dismissOutside, closeDisabled }: {
  title: ReactNode; variant: string; onClose?: () => void; children: ReactNode; dismissOutside?: boolean; closeDisabled?: boolean;
}) {
  const { w } = useWords();
  const id = useId();
  const frame = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = frame.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    dialog.focus();
    const viewport = window.visualViewport;
    if (!viewport) return;
    function sync() {
      if (!viewport || !dialog) return;
      if (viewport.scale === 1) {
        dialog.style.setProperty("--v15-visible-top", `${viewport.offsetTop}px`);
        dialog.style.setProperty("--v15-visible-height", `${viewport.height}px`);
      } else {
        dialog.style.removeProperty("--v15-visible-top");
        dialog.style.removeProperty("--v15-visible-height");
      }
    }
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
    };
  }, []);

  return <dialog ref={frame} tabIndex={-1} className={`v15-dialog v15-${variant}`} aria-labelledby={id}
    onClick={event => {
      if (closeDisabled || !dismissOutside || event.target !== event.currentTarget) return;
      const rect=event.currentTarget.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)onClose?.();
    }}
    onCancel={event => { event.preventDefault(); if (!closeDisabled) onClose?.(); }}>
    {onClose && <div className="v15-dialog-top"><button className="v15-close" type="button" disabled={closeDisabled} onClick={onClose}
      aria-label={w("關閉", "Close")}>×</button></div>}
    <h2 id={id}>{title}</h2>
    {children}
  </dialog>;
}
