"use server";

import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { isTestAuthEnabled, TEST_PROVIDER_ID } from "@/lib/test-auth";

/**
 * Signs the caller in as a fake user. Only reachable when the test identity is
 * enabled, which requires a non-production process that opted in.
 */
export async function signInWithTestIdentity(formData: FormData) {
  if (!isTestAuthEnabled()) redirect("/login-test?error=disabled");

  const userId = String(formData.get("userId") ?? "").trim();
  if (!userId) redirect("/login-test?error=missing-user");

  await signIn(TEST_PROVIDER_ID, { userId, redirectTo: "/studio" });
}
