"use client";

type Entry = { url: string; expiresAt: number };
export type MediaBatchResult = {
  media: Record<number, string>;
  failures: Record<number, string>;
};
type PendingResult = { url: string } | { error: string };

// Scoped to one receiver and account; signed URLs are never persisted.
export function createMediaCache(account = "") {
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Promise<PendingResult>>();
  const key = (code: string, day: number) => `${account}:${code}:${day}`;
  async function getMany(code: string, days: number[]): Promise<MediaBatchResult> {
    const unique = [...new Set(days)];
    const missing = unique.filter(day => {
      const id = key(code, day), entry = entries.get(id);
      return !(entry && entry.expiresAt > Date.now() + 5000) && !pending.has(id);
    });
    if (missing.length) {
      const request = fetch('/api/gift/media/access/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, days: missing }) })
        .then(async response => {
          const data = await response.json().catch(() => null) as {
            items?: { day: number; url: string; expiresAt: string }[];
            failures?: { day: number; error: string }[];
          } | null;
          const failures = new Map<number, string>();
          if (Array.isArray(data?.items)) {
            for (const item of data.items) {
              const expiry = Date.parse(item.expiresAt);
              if (missing.includes(item.day) && typeof item.url === 'string' && Number.isFinite(expiry) && expiry > Date.now()) {
                entries.set(key(code, item.day), { url: item.url, expiresAt: expiry });
              }
            }
          }
          if (Array.isArray(data?.failures)) {
            for (const failure of data.failures) {
              if (missing.includes(failure.day) && typeof failure.error === 'string') failures.set(failure.day, failure.error);
            }
          }
          return failures;
        })
        .catch(() => new Map<number, string>());
      for (const day of missing) {
        const id = key(code, day);
        const result = request.then(failures => {
          const entry = entries.get(id);
          return entry && entry.expiresAt > Date.now()
            ? { url: entry.url }
            : { error: failures.get(day) ?? 'media-unavailable' };
        }).finally(() => pending.delete(id));
        pending.set(id, result);
      }
    }
    const media: Record<number, string> = {};
    const failures: Record<number, string> = {};
    await Promise.all(unique.map(async day => {
      const id = key(code, day), entry = entries.get(id);
      if (entry && entry.expiresAt > Date.now() + 5000) {
        media[day] = entry.url;
        return;
      }
      const result = await pending.get(id)!;
      if ('url' in result) media[day] = result.url;
      else failures[day] = result.error;
    }));
    return { media, failures };
  }
  return { getMany };
}
export type MediaCache = ReturnType<typeof createMediaCache>;
