"use client";

import { useEffect, useId, useRef, type RefObject } from "react";
import GoogleEntry, { type LegalDialogProps } from "../studio/google-entry";
import { useWords } from "../studio/controls";
import styles from "./sender-landing.module.css";

export function ModalClose({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <div className={styles.modalTop}>
      <button type="button" className={styles.close} disabled={disabled} onClick={onClick} aria-label={label}>×</button>
    </div>
  );
}

function SenderLegalDialog({ title, closeLabel, onClose, children }: LegalDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog className={styles.legal} ref={dialog} onClose={event => {
      event.stopPropagation();
      onClose();
    }} aria-label={title}>
      <div className={styles.legalPanel}>
        <ModalClose label={closeLabel} onClick={() => dialog.current?.close()} />
        <div className={styles.legalContent} tabIndex={0} role="region" aria-label={title}>
          {children}
        </div>
      </div>
    </dialog>
  );
}

export default function SenderLogin({ dialog, open, onClose, redirectTo, onStarting }: {
  dialog: RefObject<HTMLDialogElement | null>; open: boolean; onClose: () => void;
  redirectTo?: string; onStarting?: () => void;
}) {
  const { w } = useWords();
  const title = useId();
  return <dialog className={styles.login} ref={dialog} tabIndex={-1} onClose={onClose} aria-labelledby={title}
    onClick={event => { if (redirectTo && event.target === event.currentTarget) dialog.current?.close(); }}>
    <div className={styles.loginPanel}>
      <ModalClose label={w("關閉登入視窗", "Close login")} onClick={() => dialog.current?.close()} />
      <h2 id={title}>{"Who's there?"}</h2>
      {open && <GoogleEntry requireName LegalDialog={SenderLegalDialog} redirectTo={redirectTo} onStarting={onStarting} />}
    </div>
  </dialog>;
}
