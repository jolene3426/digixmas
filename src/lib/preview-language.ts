export function withPreviewLanguage(url: string, language: "en" | "zh"): string {
  const shareUrl = new URL(url);
  shareUrl.searchParams.set("previewLang", language === "zh" ? "zh-Hant" : "en");
  return shareUrl.toString();
}
