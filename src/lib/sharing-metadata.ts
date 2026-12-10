import type { Metadata } from "next";

const copy = {
  en: {
    title: "DigiXmas | A 7-day Christmas countdown",
    site: "Make and receive personalized surprises!",
    gift: "Someone made a little surprise for you!",
    locale: "en_US",
  },
  "zh-Hant": {
    title: "DigiXmas | 7 天聖誕倒數日曆",
    site: "製作與收下專屬的聖誕驚喜！",
    gift: "有人為你準備了一份小驚喜！",
    locale: "zh_TW",
  },
};

export function sharingMetadata(
  path: "/" | `/gift/${string}`,
  previewLanguage: string | string[] | undefined,
): Metadata {
  const language = previewLanguage === "zh-Hant" ? "zh-Hant" : "en";
  const { title, locale, site, gift } = copy[language];
  const description = path === "/" ? site : gift;
  const previewHost = process.env.VERCEL_ENV === "preview"
    ? process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL
    : undefined;
  const origin = previewHost ? `https://${previewHost}` : "https://digi-xmas.com";
  const url = new URL(path, origin);
  url.searchParams.set("previewLang", language);
  const image = {
    url: new URL("/digixmas-og-two-line.jpg", origin),
    width: 1200,
    height: 630,
    type: "image/jpeg",
    alt: "DigiXmas",
  };

  return {
    openGraph: { type: "website", url, title, description, locale, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
