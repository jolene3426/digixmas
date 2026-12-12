import type { Viewport } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { auth } from "@/auth";
import { sharingMetadata } from "@/lib/sharing-metadata";
import RequestLanguage from "./request-language";
import SenderLanding from "./sender-landing/sender-landing";

export async function generateMetadata({ searchParams }: PageProps<"/">) {
  return sharingMetadata("/", (await searchParams).previewLang);
}

export const viewport: Viewport = { viewportFit: "cover" };

async function SenderEntry() {
  await connection();
  if ((await auth())?.user) redirect("/studio");
  return <RequestLanguage><SenderLanding /></RequestLanguage>;
}

export default function Home() {
  return <Suspense><SenderEntry /></Suspense>;
}
