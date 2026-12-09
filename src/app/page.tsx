import type { Viewport } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { auth } from "@/auth";
import SenderLanding from "./sender-landing/sender-landing";

export const viewport: Viewport = { viewportFit: "cover" };

async function SenderEntry() {
  await connection();
  if ((await auth())?.user) redirect("/studio");
  return <SenderLanding />;
}

export default function Home() {
  return <Suspense><SenderEntry /></Suspense>;
}
