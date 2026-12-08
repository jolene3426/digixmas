import type { Viewport } from 'next';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { auth } from '@/auth';
import { redirect } from 'next/navigation';
import { isDbConfigured, sql } from '@/lib/db';

export const viewport: Viewport = { viewportFit: 'cover' };

type State = 'confirming' | 'paid' | 'refunded' | 'partially_refunded' | 'missing' | 'unauthenticated';

async function readState(checkoutId: string | null, email: string | null): Promise<State> {
  if (!email) return 'unauthenticated';
  if (!checkoutId || !isDbConfigured()) return 'missing';
  const rows = await sql()`
    SELECT c.status, c.account_email, o.status AS order_status
    FROM digixmas.polar_checkouts c
    LEFT JOIN digixmas.polar_orders o ON o.checkout_id = c.id
    WHERE c.id = ${checkoutId}`;
  const row = (rows as unknown as Record<string, unknown>[])[0];
  if (!row || String(row.account_email).toLowerCase() !== email.toLowerCase()) return 'missing';
  const status = String(row.order_status ?? row.status ?? 'created');
  if (status === 'paid') return 'paid';
  if (status === 'refunded') return 'refunded';
  if (status === 'partially_refunded') return 'partially_refunded';
  return 'confirming';
}

const COPY: Record<State, { zh: string; en: string; detailZh: string; detailEn: string }> = {
  confirming: {
    zh: '正在確認付款…',
    en: 'Confirming your payment…',
    detailZh: 'Polar 還在通知我們。這個頁面會重新整理，通常幾秒鐘就好，請不要關掉。',
    detailEn: 'Polar has not confirmed yet. This page refreshes itself; it usually takes a few seconds.',
  },
  paid: {
    zh: '付款完成，已解鎖',
    en: 'Payment complete — unlocked',
    detailZh: '你現在可以回去工作坊繼續製作日曆了。',
    detailEn: 'Head back to the workshop to keep building your calendar.',
  },
  refunded: {
    zh: '這筆付款已退款',
    en: 'This payment was refunded',
    detailZh: '用這筆付款解鎖的日曆已停用。其他沒有用這筆付款的日曆不受影響。有疑問請聯絡我們。',
    detailEn: 'Calendars unlocked by this payment are disabled. Others are unaffected. Contact us if you have questions.',
  },
  partially_refunded: {
    zh: '這筆付款有部分退款紀錄',
    en: 'A partial refund was recorded',
    detailZh: '我們已記錄這筆部分退款，目前沒有變更你的日曆。若你需要協助，請聯絡我們。',
    detailEn: 'We recorded the partial refund and have not changed your calendars. Contact us if you need help.',
  },
  missing: {
    zh: '找不到這筆付款紀錄',
    en: 'We could not find this payment',
    detailZh: '如果剛剛才付款，請稍候再重新整理；還是不行請聯絡我們。',
    detailEn: 'If you just paid, wait a moment and refresh. If it still fails, contact us.',
  },
  unauthenticated: {
    zh: '請先登入',
    en: 'Please sign in',
    detailZh: '登入後才能確認這筆付款屬於你的帳號。',
    detailEn: 'Sign in so we can match the payment to your account.',
  },
};

async function PaymentReturn({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const params = await searchParams;
  const raw = params.checkout;
  const checkoutId = Array.isArray(raw) ? raw[0] : raw;
  const session = await auth();
  const email = session?.user?.email ?? null;
  const state = await readState(checkoutId ?? null, email);

  if (state === 'unauthenticated') redirect('/');

  const copy = COPY[state];
  return (
    <main className="payment-return" data-state={state}>
      {/* 確認中時自動重整；其他狀態就停下來，不讓使用者盯著會一直跳的頁面。 */}
      {state === 'confirming' && <meta httpEquiv="refresh" content="3" />}
      <h1>
        <span className="zh-only">{copy.zh}</span>
        <span className="en-only">{copy.en}</span>
      </h1>
      <p>
        <span className="zh-only">{copy.detailZh}</span>
        <span className="en-only">{copy.detailEn}</span>
      </p>
      <a className="button" href="/studio">
        <span className="zh-only">回工作坊</span>
        <span className="en-only">Back to the workshop</span>
      </a>
    </main>
  );
}

export default function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<p>載入中…</p>}>
      <PaymentReturn searchParams={searchParams} />
    </Suspense>
  );
}
