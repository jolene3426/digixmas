import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import InputModality from "./input-modality";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  preload: false,
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  preload: false,
});

export const metadata: Metadata = {
  title: "DigiXmas",
  description: "一份為你準備的聖誕倒數禮物日曆",
  icons: { icon: { url: "/gift-tab.png", type: "image/png" } },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head><link rel="preload" href="/fonts/Comic_CAT.otf" as="font" type="font/otf" crossOrigin="anonymous" /></head>
      <body className="min-h-full flex flex-col"><InputModality />{children}<Analytics /></body>
    </html>
  );
}
