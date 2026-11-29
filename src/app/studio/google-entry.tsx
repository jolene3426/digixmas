"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";
import { useWords } from "./controls";

export default function GoogleEntry() {
  const [name, setName] = useState("");
  const { w } = useWords();
  function start() {
    if (!name.trim()) return;
    try {
      if (name.trim()) sessionStorage.setItem("digixmas-pending-name", name.trim());
      else sessionStorage.removeItem("digixmas-pending-name");
    } catch { return; }
    void signIn("google", { redirectTo: "/studio" });
  }
  return <div><label htmlFor="first-name">{w("你的名字（必填）", "Your name (required)")}</label><input id="first-name" maxLength={80} required value={name} onChange={event => setName(event.target.value)}/><button className="secondary" disabled={!name.trim()} onClick={start}>{w("使用 Google 登入", "Sign in with Google")}</button></div>;
}
