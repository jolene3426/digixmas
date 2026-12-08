import { useEffect, useRef, type ReactNode } from "react";

export default function StitchedButton({ children, onClick, disabled, standalone = false, type = "button", className = "" }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; standalone?: boolean; type?: "button" | "submit"; className?: string;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const stitch = useRef<SVGRectElement>(null);
  useEffect(() => {
    const target = button.current;
    const rect = stitch.current;
    if (!standalone || !target || !rect) return;
    function resize() {
      if (!target || !rect) return;
      const radius = String(Math.max(0, (target.offsetHeight - 8) / 2));
      rect.setAttribute("rx", radius);
      rect.setAttribute("ry", radius);
    }
    resize();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
    observer?.observe(target);
    return () => observer?.disconnect();
  }, [standalone]);

  return <button ref={button} type={type} className={`${standalone ? "v15-primary v15-standalone" : "v15-primary"} ${className}`.trim()} disabled={disabled} onClick={onClick}>
    <svg aria-hidden="true"><rect ref={stitch} width="100%" height="100%" rx="22" ry={standalone ? "22" : undefined} fill="none"
      stroke="currentColor" strokeWidth="1.2" strokeDasharray="6 5" strokeLinecap="round" /></svg>
    {children}
  </button>;
}
