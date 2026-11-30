"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";
import { useWords } from "./controls";

export default function GoogleEntry() {
  const [name, setName] = useState("");
  const { w } = useWords();
  function start() {
    try {
      if (name.trim()) sessionStorage.setItem("digixmas-pending-name", name.trim());
      else sessionStorage.removeItem("digixmas-pending-name");
    } catch { /* New users can enter their name after signing in. */ }
    void signIn("google", { redirectTo: "/studio" });
  }
  return <div><p>{w("讓我們認識你", "Let’s get to know you")}</p><label htmlFor="first-name">{w("你的名字（首次使用可先填寫）", "Your name (optional before sign-in)")}</label><input id="first-name" maxLength={80} value={name} onChange={event => setName(event.target.value)}/><button className="secondary" onClick={start}>{w("使用 Google 登入", "Sign in with Google")}</button><p className="note">{w("登入即表示你同意我們的 ", "By signing in, you agree to our ")}<a href="https://docs.google.com/document/d/1nVE-tAGpX1bGKkStlF7jozU6fM_H-gUNhnMEklXXBLk/edit?tab=t.0" target="_blank" rel="noopener noreferrer">{w("服務條款", "Terms of Service")}</a>{w(" 及 ", " and ")}<a href="https://docs.google.com/document/d/1SFfs0iTIvyLolhvR-6X_MmAKZOIb7aIqpjKwD1Ntb28/edit?tab=t.0" target="_blank" rel="noopener noreferrer">{w("隱私權政策", "Privacy Policy")}</a>{w("。", ".")}</p></div>;
}
