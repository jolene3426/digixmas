import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { testProviders } from "@/lib/test-auth";

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Google is always available; the fake-credential provider only appears when
  // CALENDAR_TEST_AUTH=1 at build/boot (see lib/test-auth.ts).
  providers: [Google, ...testProviders],
  callbacks: {
    // The default session does not expose the user id, but every calendar call
    // needs a stable owner key, so surface it on the session.
    session({ session, token }) {
      if (session.user && typeof token?.sub === "string") {
        session.user.id = token.sub;
      }
      return session;
    },
  },
});
