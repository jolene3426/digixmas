import type { ReactNode } from "react";

export default function StitchedButton({ children, onClick, disabled }: {
  children: ReactNode; onClick: () => void; disabled?: boolean;
}) {
  return <button type="button" className="v15-primary" disabled={disabled} onClick={onClick}>
    <svg aria-hidden="true"><rect width="100%" height="100%" rx="22" fill="none"
      stroke="currentColor" strokeWidth="1.2" strokeDasharray="6 5" strokeLinecap="round" /></svg>
    {children}
  </button>;
}
