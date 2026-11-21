import { existsSync } from "node:fs";
import { isolatedCalendarTest } from "../lib/isolated-test.ts";
import { join } from "node:path";
import { CalendarService } from "./calendar-service.ts";
import { SqliteCalendarStore } from "./sqlite-store.ts";
import { PostgresCalendarStore } from "./postgres-store.ts";
import type { CalendarStore } from "./store.ts";
import type { Clock } from "./calendar-service.ts";

/**
 * Process-wide store handle.
 *
 * The database path comes from `CALENDAR_DB_PATH`. In production it must point
 * at real storage; outside production it defaults to a file under `.data/`
 * that is git-ignored, so a dev server never touches a production database.
 * `NODE_ENV=test` forces an in-memory database.
 */
let cached: { store: CalendarStore; service: CalendarService } | null = null;

export function calendarDatabasePath(): string {
  const configured = process.env.CALENDAR_DB_PATH?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "test") return ":memory:";
  return join(process.cwd(), ".data", `calendar-${process.env.NODE_ENV ?? "development"}.sqlite`);
}

export function assertIsolatedDatabase(): void {
  if (process.env.CALENDAR_STORE === "postgres") {
    if (!process.env.DATABASE_URL?.trim()) throw new Error("DATABASE_URL is required for Postgres");
    return;
  }
  const path = calendarDatabasePath();
  const inProduction = process.env.NODE_ENV === "production";
  if (inProduction && path === ":memory:") {
    throw new Error("CALENDAR_DB_PATH must point at a persistent file in production");
  }
  if (inProduction && !process.env.CALENDAR_DB_PATH) {
    throw new Error("CALENDAR_DB_PATH is required in production");
  }
}

/** The HMAC key for share tokens and content digests. Derived from AUTH_SECRET. */
export function storageKey(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error("AUTH_SECRET is required");
  return secret;
}

export function defaultClock(): Clock {
  // Test-only hook: lets an isolated test drive the unlock boundary without
  // touching the wall clock. Guarded so it can never fire in production.
  const pinned = process.env.CALENDAR_TEST_NOW?.trim();
  if (pinned && isolatedCalendarTest()) {
    const instant = new Date(pinned);
    if (Number.isNaN(instant.getTime())) throw new Error("CALENDAR_TEST_NOW is not a valid instant");
    return () => instant;
  }
  return () => new Date();
}

export function getCalendarStore(): CalendarStore {
  if (cached) return cached.store;
  assertIsolatedDatabase();
  const store = process.env.CALENDAR_STORE === "postgres"
    ? new PostgresCalendarStore(process.env.DATABASE_URL!, storageKey())
    : new SqliteCalendarStore(calendarDatabasePath(), storageKey());
  cached = {
    store,
    service: new CalendarService({ store, key: storageKey(), clock: defaultClock() }),
  };
  return store;
}

export function getCalendarService(): CalendarService {
  getCalendarStore();
  return cached!.service;
}

/** Test helper: drop the cached handle so a fresh one is built. */
export async function resetCalendarStoreForTests(): Promise<void> {
  if (cached) {
    await cached.store.close();
    cached = null;
  }
}

export function calendarDataDirExists(): boolean {
  return existsSync(join(process.cwd(), ".data"));
}
