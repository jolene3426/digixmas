import type { ReceiverView, GiftContent } from "@/storage/types";

type UnifiedDay = {
  day: number; date: string; type: string | null; unlocked: boolean;
  text: string | null; details: Record<string, unknown> | null;
  mediaAvailable: boolean; openedAt: string | null; hangingAt: string | null;
};
export type UnifiedRecipient = {
  action: "preview" | "bound" | "enter";
  recipientName: string;
  senderName?: string | null;
  calendarUrl?: string | null;
  previewTestDate?: string | null;
  days: UnifiedDay[];
  canChooseStart?: boolean;
  startEarly?: boolean;
  settings: { timezone?: string; email_consent: boolean } | null;
};

/** Adapt the server's authorised recipient view for the existing screen. */
export function recipientCalendar(id: string, result: UnifiedRecipient, timezone: string): ReceiverView {
  const kinds = new Set(["letter", "photo", "bear", "snow", "ginger"]);
  return {
    id, startEarly: result.startEarly, status: "shared", timezone: result.settings?.timezone ?? timezone, canChooseStart: result.canChooseStart, createdAt: "", recipientName: result.recipientName, shareKey: "",
    slots: result.days.map(day => {
      const details = day.details ?? {};
      const kind = day.unlocked && day.type && kinds.has(day.type) ? day.type as GiftContent["kind"] : "";
      const content: GiftContent | null = kind ? {
        kind, title: typeof details.legacyTitle === "string" ? details.legacyTitle : "", note: day.text ?? "", signature: typeof details.signature === "string" ? details.signature : "",
        caption: typeof details.caption === "string" ? details.caption : "", frame: typeof details.frame === "number" ? details.frame : 0, paper: typeof details.paper === "number" ? details.paper : 0,
        dough: details.dough === "巧克力豆" ? "巧克力豆" : "原味", theme: "",
        image: kind === "photo" && day.mediaAvailable ? "available" : "", audio: kind === "bear" && day.mediaAvailable ? "available" : "",
      } : null;
      return { id: day.day, label: kind && typeof details.legacyLabel === "string" ? details.legacyLabel : "", date: day.date, status: "shared", content, progress: { openedAt: day.openedAt, hangingAt: day.hangingAt } };
    }),
  };
}
