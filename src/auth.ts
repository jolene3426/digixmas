import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { cookies } from "next/headers";
import { loginConfig, exchange, stateCookie } from "@/lib/wechat-login";
import { isWechatAccount } from "@/lib/wechat-account";
import Google from "next-auth/providers/google";
import { ensureProfile } from "@/lib/account-store";
import { isDbConfigured, sql } from "@/lib/db";
import type { SubmissionDatabase } from "@/lib/submission-store";

const wechat = loginConfig();

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google, ...(wechat ? [Credentials({
    id: "wechat", name: "WeChat",
    credentials: { code: {}, state: {} },
    async authorize({ code, state }) {
      return exchange(wechat, code, state, (await cookies()).get(stateCookie)?.value);
    },
  })] : [])],
  callbacks: {
    signIn({ account, user }) {
      return (account?.provider === "wechat") === isWechatAccount(user.email);
    },
    jwt({ token, account, user }) {
      // Remains inside Auth.js's encrypted HTTP-only JWT, never in session.user.
      if (account?.provider === "wechat") token.wechatOpenId = user.id;
      return token;
    },
  },
  events: {
    async signIn({ user }) {
      if (isDbConfigured() && user.email) {
        await ensureProfile(sql() as unknown as SubmissionDatabase, user.email, user.name);
      }
    },
  },
});
