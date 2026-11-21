import type { NextRequest } from "next/server";
import { failureResponse, json, service } from "@/lib/api/route-kit";
import { withCalendar } from "@/lib/api/route-kit";
import { isIsoDate } from "@/lib/time-zone";
import { versionFor } from "@/storage/content-hash";
import { contentHash } from "@/storage/content-hash";
import { storageKey } from "@/lib/calendar-runtime";
import type { GiftContent, SlotUpdate } from "@/storage/types";

type Incoming = {
  id?: unknown;
  date?: unknown;
  label?: unknown;
  text?: unknown;
  content?: unknown;
  ifVersion?: unknown;
  version?: unknown;
};

type Body = {
  gifts?: Incoming[];
  slots?: Incoming[];
  updates?: Incoming[];
};

/**
 * Partial update of the sender's gift slots.
 *
 * Two body shapes are accepted so the studio prototype and scripted callers can
 * both talk to it: `{ gifts: [...] }` (prototype wording, each item uses `text`
 * for the message) and `{ updates: [...] }` (server wording, each item uses
 * `ifVersion` + `version`/`content`). Dates are validated here, everything else
 * in the service.
 */
export const PUT = withCalendar<{ id: string }>(async ({ id, calendarId }, request) => {
  const body = (await safeJson(request)) as Body;
  const items = Array.isArray(body.gifts)
    ? body.gifts
    : Array.isArray(body.slots)
      ? body.slots
      : Array.isArray(body.updates)
        ? body.updates
        : null;
  if (!items) return json({ error: "invalid-body" }, 400);

  // Patching only a message body needs the digest the caller read *before* the
  // patch, so the current contents are loaded once and chained item by item.
  const current = await service().readAsSender(calendarId, id);
  if (!current.ok) return failureResponse(current.error);
  const chain = new Map<number, { content: GiftContent; version: string }>();
  for (const slot of current.value.slots) {
    chain.set(slot.id, { content: slot.content, version: slot.version });
  }

  const updates: SlotUpdate[] = [];
  for (const item of items) {
    const giftId = typeof item.id === "number" ? item.id : Number(item.id);
    if (!Number.isInteger(giftId)) return json({ error: "invalid-body" }, 400);

    const update: SlotUpdate = { id: giftId };
    const ifVersion = typeof item.ifVersion === "string" ? item.ifVersion : undefined;
    if (ifVersion) update.ifVersion = ifVersion;

    if ("date" in item) {
      if (item.date === null) update.date = null;
      else if (typeof item.date === "string" && (item.date === "" || isIsoDate(item.date))) {
        update.date = item.date;
      } else return json({ error: "invalid-date" }, 400);
    }

    if ("label" in item) {
      if (typeof item.label === "string") update.label = item.label.trim().slice(0, 80);
      else return json({ error: "invalid-label" }, 400);
    }

    // `text` is the prototype's field name for the message body. A caller that
    // sends it gets a content patch derived from the version it read, which is
    // what keeps the digest chain intact.
    if ("text" in item || item.content !== undefined) {
      if (item.content !== undefined) {
        const content = item.content as { version?: unknown; content?: unknown };
        if (typeof content?.version !== "string" || !content.content) {
          return json({ error: "invalid-content" }, 400);
        }
        update.content = {
          version: content.version,
          content: content.content as unknown as GiftContent,
        };
      } else if (typeof item.text === "string") {
        const previous = chain.get(giftId);
        if (!previous) return json({ error: "unknown-gift" }, 404);
        if (ifVersion && ifVersion !== previous.version) {
          return json({ error: "version-mismatch" }, 409);
        }
        // The digest is always derived from the version the caller actually read,
        // so the server can verify it is not accepting a stale edit.
        const nextContent = { ...previous.content, note: Array.from(item.text).slice(0, 250).join("") };
        update.content = { version: previous.version, content: nextContent };
        chain.set(giftId, {
          content: nextContent,
          version: contentHash(nextContent, storageKey()),
        });
      }
    }

    if (typeof item.version === "string" && !update.content) {
      // An explicit digest without a body means "only proceed if this is still
      // the current version" — same guard as ifVersion.
      update.ifVersion = item.version;
    }

    updates.push(update);
  }

  const result = await service().saveGifts(calendarId, id, updates);
  if (!result.ok) return failureResponse(result.error);
  return json({ calendar: result.value });
});

export { versionFor };

async function safeJson(request: NextRequest): Promise<Record<string, unknown>> {
  try {
    return ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}
