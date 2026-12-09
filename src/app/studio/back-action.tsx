import "./back-action.css";

export default function BackAction({ label, onClick, disabled, href }: { label: string; onClick?: () => void; disabled?: boolean; href?: string }) {
  const contents = <>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5L8 12L15 19" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
    <span>{label}</span>
  </>;
  return href ? <a className="sender-flat-back" href={href}>{contents}</a> :
    <button type="button" className="sender-flat-back" onClick={onClick} disabled={disabled}>{contents}</button>;
}
