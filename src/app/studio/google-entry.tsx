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
    } catch { /* The name can still be entered after sign-in. */ }
    void signIn("google", { redirectTo: "/studio" });
  }
  return <div><label htmlFor="first-name">{w("第一次使用？先填寫你的名字", "First visit? Enter your name")}</label><input id="first-name" maxLength={80} value={name} onChange={event => setName(event.target.value)}/><button className="secondary" onClick={start}>{w("使用 Google 登入", "Sign in with Google")}</button><p className="note">{w("回訪可直接登入。", "Returning? Sign in directly.")}</p></div>;
}
