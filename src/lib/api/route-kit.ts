import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { CalendarError, type CalendarService } from "@/storage/calendar-service";
import type { AccessFailure } from "@/storage/types";
import { getCalendarService } from "@/lib/calendar-runtime";
import { testToday, testViewer } from "@/lib/test-overrides";

/** 404 for someone outside the calendar, 403 for the wrong role. */
export function failureResponse(failure: AccessFailure): NextResponse {
  const status =
    failure.reason === "not-owner"
      ? 403
      : failure.reason === "not-authenticated"
        ? 401
        : 404;
  return NextResponse.json({ error: failure.reason }, { status });
}

const ERROR_STATUS: Record<string, number> = {
  "not-owner": 403,
  "already-bound": 409,
  "invalid-transition": 409,
  "version-conflict": 409,
  "version-mismatch": 409,
  "not-published": 409,
  "empty-share-token": 400,
  "invalid-date": 400,
  "invalid-body": 400,
  "invalid-timezone": 400,
  "too-many-media": 400,
  "gift-locked": 403,
  "not-found": 404,
  "locked": 403,
  "not-opened": 409,
  "share-link-unavailable": 409,
  "incomplete-gift": 400,
  "invalid-recipient": 400,
};

export function calendarErrorResponse(error: unknown): NextResponse {
  if (error instanceof CalendarError) {
    const status = ERROR_STATUS[error.code] ?? 400;
    return NextResponse.json({ error: error.code }, { status });
  }
  console.error("[calendar] unexpected error", error);
  return NextResponse.json({ error: "internal-error" }, { status: 500 });
}

export function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

/**
 * The signed-in sender.
 *
 * `x-test-viewer` is honoured only inside an opted-in non-production test
 * process, which is how the HTTP connectivity test simulates a second browser
 * session without a Google OAuth round-trip.
 */
export async function viewerId(request?: NextRequest): Promise<string | null> {
  const session = await auth();
  if (session?.user?.email) return session.user.email;
  return request ? testViewer(request) : null;
}

export function service(): CalendarService {
  return getCalendarService();
}

/**
 * Today's date as the *server* sees it, or the test clock when explicitly
 * enabled. Never derived from anything the browser sends in production.
 */
export function todayFor(request?: NextRequest): string | undefined {
  return request ? (testToday(request) ?? undefined) : undefined;
}

export type CalendarParams = { id: string };

/**
 * Wraps a route so it only runs when the session email owns the calendar.
 *
 * The viewer is read from the session, never from the URL, so a caller cannot
 * claim someone else's identity by editing the path.
 */
export function withCalendar<P extends { id: string }>(
  handler: (
    ctx: { id: string; calendarId: string; today?: string },
    request: NextRequest,
    params: P,
  ) => Promise<NextResponse>,
) {
  return async (request: NextRequest, context: { params: Promise<P> }) => {
    const id = await viewerId(request);
    if (!id) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
    const params = await context.params;
    try {
      return await handler({ id, calendarId: params.id, today: todayFor(request) }, request, params);
    } catch (error) {
      return calendarErrorResponse(error);
    }
  };
}
