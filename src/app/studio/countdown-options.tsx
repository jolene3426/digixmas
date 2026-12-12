import { useWords } from "./controls";
import "./countdown-options.css";

export default function CountdownOptions({ recipient = false, value, onChange, disabled }: {
  recipient?: boolean; value: boolean | null; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  const { w } = useWords();
  const options = recipient ? [
    [w("現在開啟", "Start now"), w("從今天開始，每天拆一份，倒數 7 天", "One gift a day for the next 7 days")],
    [w("維持原本設定", "Keep the original plan"), w("從 12 月 19 日開始，每天拆一份，拆到聖誕節", "Start on December 19, one gift a day until Christmas")],
  ] : [
    [w("收到就可以開始", "Start upon receiving"), w("連續 7 天，每天拆一份禮物", "Unwrap one gift daily for 7 consecutive days.")],
    [w("12 月 19 日開始", "Start on December 19"), w("每天拆一份，一路拆到聖誕節", "Unwrap one gift daily until Christmas Day.")],
  ];
  return <fieldset className="countdown-options" disabled={disabled}>
    <legend className={recipient ? "sr-only" : undefined}>{recipient ? w("這是你的倒數禮物，是否選擇現在開啟？", "This is your countdown gift. Start opening it now?")
      : w("倒數要從什麼時候開始？", "When should the countdown begin?")}</legend>
    {options.map(([title, detail], i) => <label key={i}>
      <input type="radio" name="countdown" checked={value === (i === 0)} onChange={() => onChange(i === 0)} />
      <span><strong>{title}</strong><small>{detail}</small></span>
    </label>)}
  </fieldset>;
}
