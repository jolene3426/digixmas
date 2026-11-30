"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";
import { useWords } from "./controls";
import { legalDocuments } from "./legal-documents";

export default function GoogleEntry() {
  const [name, setName] = useState("");
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);
  const { w, lang } = useWords();
  function start() {
    try {
      if (name.trim()) sessionStorage.setItem("digixmas-pending-name", name.trim());
      else sessionStorage.removeItem("digixmas-pending-name");
    } catch { /* New users can enter their name after signing in. */ }
    void signIn("google", { redirectTo: "/studio" });
  }
  return <div><p>{w("讓我們認識你", "Let’s get to know you")}</p><label htmlFor="first-name">{w("你的名字（首次使用可先填寫）", "Your name (optional before sign-in)")}</label><input id="first-name" maxLength={80} value={name} onChange={event => setName(event.target.value)}/><button className="secondary" onClick={start}>{w("使用 Google 登入", "Sign in with Google")}</button><p className="note legal-links">{w("登入即表示你同意我們的 ", "By signing in, you agree to our ")}<button type="button" onClick={()=>setLegal("terms")}>{w("服務條款", "Terms of Service")}</button>{w(" 及 ", " and ")}<button type="button" onClick={()=>setLegal("privacy")}>{w("隱私權政策", "Privacy Policy")}</button>{w("。", ".")}</p>{legal && <div className="legal-overlay"><section className="legal-dialog" role="dialog" aria-modal="true" aria-label={legal === "terms" ? w("服務條款", "Terms of Service") : w("隱私權政策", "Privacy Policy")}><button type="button" className="legal-close" onClick={()=>setLegal(null)} aria-label={w("關閉", "Close")}>×</button><div className="legal-content">{legalDocuments[legal][lang].map((paragraph,index)=>paragraph.namedStyleType === "HEADING_1" ? <h2 key={index}>{paragraph.text}</h2> : paragraph.namedStyleType === "HEADING_2" ? <h3 key={index}>{paragraph.text}</h3> : <p key={index}>{paragraph.isListItem && "• "}{paragraph.text}</p>)}</div></section></div>}</div>;
}
