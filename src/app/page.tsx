import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { auth } from "@/auth";
import SenderLanding from "./sender-landing/sender-landing";

async function SenderEntry() {
  await connection();
  if ((await auth())?.user) redirect("/studio");
  return <SenderLanding />;
}

export default function Home() {
  return <Suspense><SenderEntry /></Suspense>;
}
