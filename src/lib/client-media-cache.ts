"use client";

type Entry = { url: string; expiresAt: number };

// Scoped to one receiver and account; signed URLs are never persisted.
export function createMediaCache(account = "") {
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Promise<string>>();
  const key = (code: string, day: number) => `${account}:${code}:${day}`;
  async function getMany(code: string, days: number[]): Promise<Record<number, string>> {
    const unique = [...new Set(days)];
    const missing = unique.filter(day => {
      const id = key(code, day), entry = entries.get(id);
      return !(entry && entry.expiresAt > Date.now() + 5000) && !pending.has(id);
    });
    if (missing.length) {
      const request = fetch('/api/gift/media/access/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, days: missing }) })
        .then(async response => {
          if (!response.ok) throw new Error('media-unavailable');
          const data = await response.json() as { items: { day: number; url: string; expiresAt: string }[] };
          if (!Array.isArray(data.items)) throw new Error('media-unavailable');
          for (const item of data.items) {
            const expiry = Date.parse(item.expiresAt);
            if (missing.includes(item.day) && typeof item.url === 'string' && Number.isFinite(expiry)) entries.set(key(code, item.day), { url: item.url, expiresAt: expiry });
          }
        });
      for (const day of missing) {
        const id = key(code, day);
        const result = request.then(() => {
          const entry = entries.get(id);
          if (!entry || entry.expiresAt <= Date.now()) throw new Error('media-unavailable');
          return entry.url;
        }).finally(() => pending.delete(id));
        pending.set(id, result);
      }
    }
    const pairs = await Promise.all(unique.map(async day => {
      const id = key(code, day), entry = entries.get(id);
      return [day, entry && entry.expiresAt > Date.now() + 5000 ? entry.url : await pending.get(id)!] as const;
    }));
    return Object.fromEntries(pairs);
  }
  return { getMany };
}
export type MediaCache = ReturnType<typeof createMediaCache>;
