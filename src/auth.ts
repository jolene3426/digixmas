import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { ensureProfile } from "@/lib/account-store";
import { isDbConfigured, sql } from "@/lib/db";
import type { SubmissionDatabase } from "@/lib/submission-store";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  events: {
    async signIn({ user }) {
      if (isDbConfigured() && user.email) {
        await ensureProfile(sql() as unknown as SubmissionDatabase, user.email, user.name);
      }
    },
  },
});
