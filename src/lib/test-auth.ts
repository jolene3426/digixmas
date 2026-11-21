/**
 * Test-only identity used by the automated HTTP connectivity test.
 *
 * The Google provider needs a real OAuth round-trip, which cannot run unattended,
 * so a test needs a way to act as two different people in two sessions. This
 * provider only exists when `CALENDAR_TEST_AUTH` is explicitly "1" at module
 * load — a build or boot without that flag has no such provider at all. The
 * harness therefore builds with the same flag it runs with, and asserts the
 * database is a throwaway temp file.
 */
import type { Provider } from "next-auth/providers";
import Credentials from "next-auth/providers/credentials";
import { isolatedCalendarTest } from "./isolated-test";

export const TEST_PROVIDER_ID = "test-user";

export function isTestAuthEnabled(): boolean {
  return isolatedCalendarTest();
}

const provider: Provider | null = isTestAuthEnabled()
  ? Credentials({
      id: TEST_PROVIDER_ID,
      name: "Test identity",
      credentials: { userId: { label: "user id", type: "text" } },
      authorize(credentials) {
        const userId = typeof credentials?.userId === "string" ? credentials.userId.trim() : "";
        if (!userId) return null;
        return { id: userId, name: userId, email: `${userId}@test.local` };
      },
    })
  : null;

export const testProviders: Provider[] = provider ? [provider] : [];
