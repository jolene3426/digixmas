"use client";
import { useState } from "react";
import { GiftArt, type Gift } from "../../studio/gifts";
import { useWords } from "../../studio/controls";
import "./interactive-gift.css";

export default function InteractiveGift({ gift }: { gift: Gift }) {
  const { w } = useWords();
  const [snow, setSnow] = useState(0);
  const [steps, setSteps] = useState(0);

  function playSnow() {
    setSnow(value => value + 1);
    try {
      const audio = new AudioContext();
      const gain = audio.createGain(); gain.gain.value = 0.025; gain.connect(audio.destination);
      const start = audio.currentTime;
      [523.25, 659.25, 783.99].forEach((frequency, index) => {
        const tone = audio.createOscillator(); tone.frequency.value = frequency; tone.connect(gain);
        tone.start(start + index * 0.2); tone.stop(start + index * 0.2 + 0.16);
        if (index === 2) tone.onended = () => { void audio.close(); };
      });
      void audio.resume().catch(() => { void audio.close(); });
    } catch { /* The snow remains usable if sound is unavailable. */ }
  }

  if (gift.type === "snow") return <section className="gift-interaction"><button className="snow-globe" onClick={playSnow} aria-label={w("點一下看下雪", "Tap to make it snow")}><span aria-hidden="true">❄️</span>{snow > 0 && <span className="falling-snow" key={snow} aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <span key={index}>❄</span>)}</span>}</button><p>{w("點一下雪球，讓雪花飄落。", "Tap the snow globe to watch it snow.")}</p></section>;
  if (gift.type === "ginger") return <section className="gift-interaction"><button className="ginger-dough" onClick={() => setSteps(value => Math.min(3, value + 1))} disabled={steps === 3} aria-label={w("點一下塑形薑餅人", "Tap to shape the gingerbread")}><span className={`ginger-shape ginger-step-${steps}${gift.dough === "巧克力豆" ? " ginger-chip" : ""}`} aria-hidden="true"><i className="ginger-head"/><i className="ginger-arm left"/><i className="ginger-arm right"/><i className="ginger-leg left"/><i className="ginger-leg right"/><i className="ginger-body"/></span></button><p>{w(`口味：${gift.dough === "巧克力豆" ? "巧克力豆" : "原味"}`, `Flavor: ${gift.dough === "巧克力豆" ? "chocolate chip" : "original"}`)}</p><p role="status">{steps === 3 ? w("薑餅人完成了！", "Your gingerbread is ready!") : w(`點一下塑形（${steps} / 3）`, `Tap to shape (${steps} / 3)`)}</p></section>;
  return <GiftArt gift={gift}/>;
}
