import { createHmac } from "node:crypto";
import type { GiftContent } from "./types.ts";

/**
 * Stable digest of a gift's content so the server can detect tampering: the
 * client may send a gift body back for editing, but the stored `content` is
 * only replaced when the digest of the new body matches what the server
 * computed for the record it holds. Keeps the client from silently dropping
 * fields (e.g. a non-public photo) while "saving".
 *
 * The key is derived from AUTH_SECRET so the digest is not forgeable from the
 * payload alone. It never leaves the server.
 */
export function contentHash(content: GiftContent, key: string): string {
  return createHmac("sha256", key).update(canonicalJson(content)).digest("base64url");
}

/**
 * Digest of a share token. Links carry the raw token; the database only ever
 * holds this digest, so a database leak does not hand out working links.
 */
export function digestOfShareToken(rawToken: string, key: string): string {
  return createHmac("sha256", key).update(`share:${rawToken}`).digest("base64url");
}

/**
 * The opaque version string handed to the client for optimistic concurrency.
 * A change to any part of the gift changes it, so a stale client is rejected
 * instead of overwriting a newer body.
 */
export function versionFor(content: GiftContent, key: string): string {
  return contentHash(content, key).slice(0, 16);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}
