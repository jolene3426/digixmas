import { Suspense } from "react";
import { connection } from "next/server";
import { auth } from "@/auth";
import RequestLanguage from "../../request-language";
import PromoClaim from "./promo-claim";

export const metadata = {
  title: "DigiXmas",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

export default function PromoPage({ params }: PageProps<"/promo/[token]">) {
  return <Suspense><RequestPromo params={params} /></Suspense>;
}

async function RequestPromo({ params }: Pick<PageProps<"/promo/[token]">, "params">) {
  await connection();
  const [{ token }, session] = await Promise.all([params, auth()]);
  return <RequestLanguage><PromoClaim key={token} token={token} signedIn={Boolean(session?.user?.email)} /></RequestLanguage>;
}
