/**
 * Dev-only request seam.
 *
 * Production always uses the real clock. A test run may ask for a pretend
 * "today" and a pretend viewer through headers — but only when the process was
 * started with `CALENDAR_TEST_AUTH=1` and is not a production build, so the
 * production server has no code path that trusts a caller-supplied clock.
 */
import { isolatedCalendarTest } from "./isolated-test";

export function testOverridesEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && isolatedCalendarTest();
}

export function testToday(request: { headers: { get(name: string): string | null } }): string | null {
  if (!testOverridesEnabled()) return null;
  const value = request.headers.get("x-test-today");
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}

export function testViewer(request: { headers: { get(name: string): string | null } }): string | null {
  if (!testOverridesEnabled()) return null;
  const value = request.headers.get("x-test-viewer");
  if (!value) return null;
  return /^[a-z0-9._-]+@(example\.com|test\.local)$/i.test(value) ? value : null;
}
