/**
 * Polar（Sandbox 起）結帳與退款的核心邏輯。
 *
 * 設計原則：
 * 1. 解鎖只由 webhook 的 order.paid 寫入資料庫決定，回跳頁面只是「確認中」，
 *    不能因為使用者從 Polar 跳回來就假設付款成功。
 * 2. 重送同一個 webhook 事件不會多解鎖（用 last_event_id 與 order 主鍵擋）；
 *    唯一例外是本地誤判成部分退款的全額退款事件，重送時要能重新分類。
 * 3. 全額退款才停用解鎖；部分退款只記錄、不停用。之後重新付款成功，
 *    先前因退款停用的日曆會改綁新訂單並自動重新打開。
 * 4. 沒有 order 的日曆（免費額度、親友贈送）永遠不受影響，因為它們不在
 *    calendar_unlocks 裡。
 *
 * 這個檔不 import 'server-only'，讓測試可以直接用 PGlite 餵假的 db client。
 */
import { createHash } from 'node:crypto';

export type Queryable = { query: (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]> };
const databasesWithOrders = new WeakSet<Queryable>();

/**
 * 兩個已知價格，單位是 Polar 的最小單位（minor units）：
 * TWD 8800 = NT$88、USD 299 = US$2.99。
 *
 * 注意 TWD 不是「88」：Polar 回傳的金額一律是最小單位，NT$95.81 會是
 * 9581。之前這裡寫 88，意思是連不含稅的 TWD 訂單都會被拒收（8800 ≠ 88）；
 * USD 剛好是 299 才沒爆出來。
 */
export const POLAR_PRICES = {
  TWD: { currency: 'TWD' as const, amount: 8800 },
  USD: { currency: 'USD' as const, amount: 299 },
};

export type CheckoutMode = 'sandbox' | 'production';

/** Polar 結帳支援的兩個幣別：中文介面顯示 NT$88，英文介面顯示 US$2.99。 */
export type PolarCurrency = 'twd' | 'usd';

/**
 * 只接受本站賣的兩個幣別，其他一律回 null——結帳金額只能是已知價格之一，
 * 不能讓前端隨便傳一個幣別就改價。
 */
export function normalizePolarCurrency(value: unknown): PolarCurrency | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'twd' || lower === 'usd') return lower;
  return null;
}

/**
 * Digi Xmas 在 Polar 的組織 ID。不是金鑰，只是 webhook 白名單：
 * 收到的 order 事件組織不是這串就拒收。寫死在程式裡當最後一道防線，
 * 即使環境變數沒填組織 ID，驗證也不會被悄悄關掉。
 */
export const POLAR_ORGANIZATION_ID = 'e8b24b36-64cc-4e52-8f43-6f36b1b88dd4';

export type PolarConfig = {
  mode: CheckoutMode;
  /** 這個模式實際要用的 access token 與 product id。 */
  accessToken: string;
  productId: string;
  /** 組織 id：有值時 webhook 會驗證 organization.id 相符，避免收到別人的訂單。 */
  organizationId: string | null;
};

/**
 * 依環境變數組出 Polar 設定。
 *
 * 刻意把 sandbox 與 production 的變數完全分開：一旦誤把正式金鑰放進 Preview，
 * POLAR_MODE 仍會是 sandbox，於是拿不到 sandbox 金鑰就不會發出請求，
 * 而不是拿正式金鑰去建立假訂單。
 *
 * 另外接受不帶前綴的舊名字（POLAR_ACCESS_TOKEN / POLAR_PRODUCT_ID /
 * POLAR_ORGANIZATION_ID）當備援：帶前綴的優先，沒填才退回舊名字，
 * 所以 Jolene 照任一組說明填都不會拿到 missing-config。
 */
export function readPolarConfig(env: Record<string, string | undefined>): PolarConfig | { error: 'missing-config'; missing: string[] } {
  const rawMode = (env.POLAR_MODE ?? 'sandbox').trim().toLowerCase();
  if (rawMode !== 'sandbox' && rawMode !== 'production') return { error: 'missing-config', missing: ['POLAR_MODE (sandbox|production)'] };
  const mode = rawMode as CheckoutMode;
  const prefix = mode === 'sandbox' ? 'POLAR_SANDBOX' : 'POLAR_PRODUCTION';
  const accessToken = (env[`${prefix}_ACCESS_TOKEN`] ?? env.POLAR_ACCESS_TOKEN ?? '').trim();
  const productId = (env[`${prefix}_PRODUCT_ID`] ?? env.POLAR_PRODUCT_ID ?? '').trim();
  const organizationId = (env[`${prefix}_ORGANIZATION_ID`] ?? env.POLAR_ORGANIZATION_ID ?? '').trim() || null;
  const missing: string[] = [];
  if (!accessToken) missing.push(`${prefix}_ACCESS_TOKEN`);
  if (!productId) missing.push(`${prefix}_PRODUCT_ID`);
  if (missing.length) return { error: 'missing-config', missing };
  return { mode, accessToken, productId, organizationId };
}

/** 只把 IP 的雜湊存進資料庫，不保存原始 IP。 */
export function hashIp(ip: string): string {
  return createHash('sha256').update(ip.trim().toLowerCase()).digest('hex');
}

/**
 * 從 Vercel 的請求標頭取得訪客 IP。
 * Vercel 會把使用者 IP 放在 x-forwarded-for 的第一段；x-real-ip 是備援。
 * 兩者都沒有就回 null —— 寧可讓 Polar 用訂單自己的資訊，也不要瞎猜。
 */
export function visitorIp(headers: Headers): string | null {
  const forwarded = headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  if (first) return first;
  const real = headers.get('x-real-ip')?.trim();
  return real || null;
}

/**
 * 建立 Checkout 時要送出的參數。
 *
 * 幣別：有指定時明確送 `currency`，Polar 就用那個幣別的目錄價；沒指定時
 * Polar 依 customer_ip_address 判定的地區決定，地區沒有對應幣別就退回
 * 組織預設幣別（本站是 USD）。這就是為什麼北京 IP 的測試帳號永遠拿到
 * US$2.99：帳單國家只影響稅金，不影響幣別；幣別在建立結帳的那一刻就
 * 定了，結帳頁上改國家也改不回來。所以本站顯示哪個價格，就要明確送
 * 哪個幣別——中文介面按鈕寫 NT$88，結帳就要送 twd，不能只靠 IP 猜。
 */
export function checkoutPayload(input: {
  productId: string;
  accountEmail: string;
  ipHash: string | null;
  customerIp: string | null;
  successUrl: string;
  returnUrl: string;
  currency?: PolarCurrency;
}) {
  return {
    products: [input.productId],
    ...(input.currency ? { currency: input.currency } : {}),
    success_url: input.successUrl,
    return_url: input.returnUrl,
    // 使用者從 Polar 回來時，我們只顯示「確認中」，真正解鎖等 webhook。
    // 這裡不帶 customer_id，因為 DigiXmas 帳號不是 Polar customer。
    customer_ip_address: input.customerIp ?? undefined,
    // Polar 的 metadata 字串值最短 1 個字元：ip_hash 沒有值時不要送空字串，
    // 否則整個請求會被當成格式錯誤（422）退回。
    metadata: {
      account_email: input.accountEmail,
      ...(input.ipHash ? { ip_hash: input.ipHash } : {}),
    },
    external_customer_id: input.accountEmail,
  };
}

/** Polar 的 /v1/checkouts 回應中我們會用到的欄位。 */
type PolarCheckoutResponse = {
  id?: string;
  amount?: number;
  currency?: string;
  product_id?: string;
  status?: string;
};

export type CreateCheckoutResult =
  | { ok: true; checkoutId: string; url: string }
  | { ok: false; reason: 'config' | 'upstream' | 'record'; status?: number; detail?: string };

/**
 * 呼叫 Polar 建立 Checkout 並寫入 polar_checkouts。
 *
 * 注意：這裡不寫 polar_orders。order 要等 webhook 的 order.paid 才知道 id 與
 * 實際金額，提早寫會讓「webhook 沒來」的情況看起來像已付款。
 */
export async function createCheckout(
  db: Queryable,
  config: PolarConfig,
  input: { accountEmail: string; ipHash: string | null; customerIp: string | null; appUrl: string; currency?: PolarCurrency },
  fetchImpl: typeof fetch = fetch,
): Promise<CreateCheckoutResult> {
  const base = config.mode === 'sandbox' ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh';
  const payload = checkoutPayload({
    productId: config.productId,
    accountEmail: input.accountEmail,
    ipHash: input.ipHash,
    customerIp: input.customerIp,
    successUrl: `${input.appUrl}/payment/return?checkout={CHECKOUT_ID}`,
    returnUrl: `${input.appUrl}/studio`,
    currency: input.currency,
  });

  let response: Response;
  try {
    response = await fetchImpl(`${base}/v1/checkouts/`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // 網路錯誤：不記錄任何 checkout，讓使用者可以重試。
    return { ok: false, reason: 'upstream', detail: 'network' };
  }

  if (!response.ok) {
    // 不要把上游回應原文寫進 log：裡面可能夾帶金鑰片段或使用者資料。
    // 只留狀態碼：401 通常是金鑰無效、403 是 scope 不足、404 是商品 ID
    // 不在這個環境、422 是請求格式被拒；沒有這個數字，線上失敗完全無從查。
    console.error('polar checkout upstream failed', response.status);
    return { ok: false, reason: 'upstream', status: response.status };
  }

  const body = (await response.json().catch(() => null)) as PolarCheckoutResponse | null;
  const checkoutId = typeof body?.id === 'string' ? body.id : '';
  const url = typeof (body as { url?: unknown } | null)?.url === 'string' ? (body as { url: string }).url : '';
  if (!checkoutId || !url) return { ok: false, reason: 'upstream', detail: 'malformed' };

  const amount = Number(body?.amount ?? 0);
  const currency = String(body?.currency ?? '').toUpperCase();
  try {
    await db.query(
      `INSERT INTO digixmas.polar_checkouts (id, account_email, product_id, currency, amount, ip_hash, status)
       VALUES ($1,$2,$3,$4,$5,$6,'created')
       ON CONFLICT (id) DO NOTHING`,
      [checkoutId, input.accountEmail, config.productId, currency === 'TWD' ? 'TWD' : 'USD', Number.isFinite(amount) ? Math.round(amount) : 0, input.ipHash],
    );
  } catch {
    // Polar 已經建好 checkout，但寫不進資料庫：不要假裝是 Polar 失敗，
    // 否則下次查 log 會往錯誤的方向找。呼叫端回一個不同的錯誤碼。
    console.error('polar checkout record failed', checkoutId);
    return { ok: false, reason: 'record', detail: 'insert-failed' };
  }

  return { ok: true, checkoutId, url };
}

/** webhook 事件最小結構；只取我們會用到的欄位，其餘忽略。 */
export type PolarEvent = {
  type?: string;
  data?: {
    id?: string;
    checkout_id?: string | null;
    product_id?: string;
    amount?: number;
    /** Polar Raw 格式的 order 實際上用 total_amount，不是 amount。 */
    total_amount?: number;
    /** 不含稅的小計（最小單位）：NT$88 的訂單就是 8800，稅另外算。 */
    subtotal_amount?: number;
    /** Polar 代收的稅（最小單位）：美國各州銷售稅、台灣 5% 營業稅都在這裡。 */
    tax_amount?: number;
    /** 不含稅的訂單淨額（最小單位），退款金額備援判定要用同一個稅基。 */
    net_amount?: number;
    /** 已退還的不含稅金額（最小單位）；多次部分退款時是累計值。 */
    refunded_amount?: number;
    /** 已退還的稅金（最小單位）；和 refunded_amount 相加才是含稅退款總額。 */
    refunded_tax_amount?: number;
    currency?: string;
    status?: string;
    metadata?: Record<string, string> | null;
    customer?: { external_id?: string | null; email?: string | null; organization_id?: string | null } | null;
    product?: { id?: string | null; organization_id?: string | null } | null;
    organization_id?: string | null;
    organization?: { id?: string } | null;
  } | null;
};

/**
 * 訂單「不含稅」的金額（最小單位），用來跟目錄價比對。
 *
 * Polar 是 Merchant of Record，稅由它代收：美國各州銷售稅、台灣 5%
 * 營業稅都會加在 total_amount 上面，所以總額永遠不能直接跟 NT$88 /
 * US$2.99 比——2026-12-08 的真實訂單就是這樣被拒收的（小計 8800、
 * 稅 781、總額 9581，舊程式拿 9581 去比 88，連單位都是錯的）。
 *
 * 優先用 subtotal_amount（Polar 2026-10 的 order 一定有）；沒有時用
 * total_amount 減 tax_amount；兩者都沒有才退回 total_amount（舊行為，
 * 只適用於不含稅的訂單）。三個都沒有回 null，呼叫端當作金額不符。
 */
export function preTaxAmount(data: {
  subtotal_amount?: number;
  total_amount?: number;
  amount?: number;
  tax_amount?: number;
}): number | null {
  const subtotal = Number(data.subtotal_amount ?? NaN);
  if (Number.isFinite(subtotal)) return Math.round(subtotal);
  const total = Number(data.total_amount ?? data.amount ?? NaN);
  const tax = Number(data.tax_amount ?? NaN);
  if (Number.isFinite(total) && Number.isFinite(tax)) return Math.round(total - tax);
  if (Number.isFinite(total)) return Math.round(total);
  return null;
}

export type RefundClassification = {
  status: 'refunded' | 'partially_refunded';
  isFull: boolean;
  polarStatus: string | null;
  netAmount: number | null;
  totalAmount: number | null;
  refundedAmount: number | null;
  refundedTaxAmount: number | null;
};

function finiteAmount(value: unknown): number | null {
  const amount = Number(value ?? NaN);
  return Number.isFinite(amount) ? Math.round(amount) : null;
}

/**
 * 判斷 order.refunded 是全額還是部分退款。
 *
 * Polar 的 status 是權威來源：refunded = 全額、partially_refunded = 部分。
 * 只有 status 缺漏或不是這兩個值時，才用金額備援，而且必須同稅基比：
 * refunded_amount 是未稅金額，要跟 net_amount 比；若要跟含稅 total_amount
 * 比，必須先加回 refunded_tax_amount。2026-12-08 的真實訂單就是把未稅
 * 8800 直接跟含稅 9581 比，才把全額退款誤判成部分退款。
 */
export function classifyRefund(data: NonNullable<PolarEvent['data']>): RefundClassification {
  const polarStatus = typeof data.status === 'string' && data.status ? data.status : null;
  const totalAmount = finiteAmount(data.total_amount ?? data.amount);
  const taxAmount = finiteAmount(data.tax_amount);
  const netAmount = finiteAmount(data.net_amount)
    ?? finiteAmount(data.subtotal_amount)
    ?? (totalAmount !== null && taxAmount !== null ? totalAmount - taxAmount : null);
  const refundedAmount = finiteAmount(data.refunded_amount);
  const refundedTaxAmount = finiteAmount(data.refunded_tax_amount);

  let isFull: boolean;
  if (polarStatus === 'refunded') {
    isFull = true;
  } else if (polarStatus === 'partially_refunded') {
    isFull = false;
  } else {
    isFull = refundedAmount !== null && refundedAmount > 0 && (
      (netAmount !== null && netAmount > 0 && refundedAmount >= netAmount)
      || (totalAmount !== null && totalAmount > 0 && refundedAmount + (refundedTaxAmount ?? 0) >= totalAmount)
    );
  }

  return {
    status: isFull ? 'refunded' : 'partially_refunded',
    isFull,
    polarStatus,
    netAmount,
    totalAmount,
    refundedAmount,
    refundedTaxAmount,
  };
}

export type WebhookOutcome =
  | { outcome: 'ignored'; reason: string }
  | { outcome: 'rejected'; reason: string; status: number }
  | { outcome: 'unlocked'; orderId: string; giftCodes: string[] }
  | { outcome: 'recorded'; orderId: string; status: string }
  | { outcome: 'duplicate'; orderId: string };

/**
 * 處理 order.paid / order.refunded。
 *
 * 所有金額與商品驗證都對著本地 polar_checkouts 的紀錄做 —— 不信任 webhook
 * payload 本身宣稱的金額，因為攻擊者若能偽造簽章，就能宣稱任何金額。
 */
export async function handlePolarEvent(
  db: Queryable,
  config: PolarConfig,
  event: PolarEvent,
  eventId: string,
): Promise<WebhookOutcome> {
  const type = event.type ?? '';
  const data = event.data ?? {};
  if (type !== 'order.paid' && type !== 'order.refunded') return { outcome: 'ignored', reason: `unsupported-type:${type || 'none'}` };

  const orderId = typeof data.id === 'string' ? data.id : '';
  if (!orderId) return { outcome: 'rejected', reason: 'missing-order-id', status: 400 };

  // 組織比對（白名單）：Polar Raw 格式的 order 本身沒有 organization 欄位，
  // 組織 ID 藏在 customer.organization_id 與 product.organization_id；
  // 另外也接受 data.organization_id 與 data.organization.id 兩種寫法。
  // 預期值是設定裡的組織 ID，沒設定就退回程式內建的 Digi Xmas 組織 ID，
  // 所以驗證永遠不會因為「忘記填環境變數」而被悄悄關掉。
  // payload 沒帶組織 ID 也算不符，一律拒收（不能用「沒寫」繞過檢查）。
  const payloadOrgId =
    (typeof data.organization_id === 'string' ? data.organization_id : null) ??
    data.organization?.id ??
    data.customer?.organization_id ??
    data.product?.organization_id ??
    null;
  const expectedOrgId = config.organizationId ?? POLAR_ORGANIZATION_ID;
  if (payloadOrgId !== expectedOrgId) {
    return { outcome: 'rejected', reason: 'organization-mismatch', status: 400 };
  }

  // 重送事件：已經處理過同一個 event id 就當 duplicate，不再重複解鎖。
  // 例外：舊版曾把含稅訂單的全額退款誤判成本地 partially_refunded；同一個
  // 事件重送時若 payload 實際是全額退款，必須重新分類並停用日曆，否則
  // 既有訂單只能靠手改資料庫修復。重新處理是冪等的：狀態只會往 refunded
  // 走，停用也只碰仍綁在這筆 order 上的日曆。
  const [existingOrder] = await db.query(
    'SELECT status, last_event_id FROM digixmas.polar_orders WHERE id=$1',
    [orderId],
  );
  const refundClassification = type === 'order.refunded' ? classifyRefund(data) : null;
  if (existingOrder?.last_event_id === eventId) {
    const canReclassifyRefund = Boolean(
      refundClassification?.isFull && existingOrder.status === 'partially_refunded',
    );
    if (!canReclassifyRefund) return { outcome: 'duplicate', orderId };
  }

  const checkoutId = typeof data.checkout_id === 'string' ? data.checkout_id : null;

  // 找出這筆訂單對應的 checkout 紀錄。沒有紀錄就代表這筆訂單不是從我們的
  // 結帳頁建立的（或是別的組織的），一律拒收。
  const [checkout] = checkoutId
    ? await db.query('SELECT id, account_email, product_id, currency, amount FROM digixmas.polar_checkouts WHERE id=$1', [checkoutId])
    : [];

  const accountEmail = String(checkout?.account_email ?? data.metadata?.account_email ?? data.customer?.external_id ?? '').trim().toLowerCase();
  const expectedProduct = String(checkout?.product_id ?? config.productId);
  const actualProduct = typeof data.product_id === 'string' ? data.product_id : '';
  // 實際收到的總額（含稅）以 Polar Raw 格式的 total_amount 為準，舊測試用
  // 的 amount 當備援。這是「記錄」用的數字，寫進 polar_orders；金額驗證
  // 另外用 preTaxAmount 比不含稅小計，不要把兩個混在一起。
  const actualAmount = Number(data.total_amount ?? data.amount ?? 0);
  const actualCurrency = String(data.currency ?? '').toUpperCase();

  if (!accountEmail) return { outcome: 'rejected', reason: 'unknown-account', status: 400 };
  if (actualProduct && actualProduct !== expectedProduct) return { outcome: 'rejected', reason: 'product-mismatch', status: 400 };

  if (type === 'order.paid') {
    // 金額驗證：比「不含稅的小計」，不是總額。稅是 Polar 代收的，美國
    // 各州銷售稅、台灣營業稅都會讓總額高於目錄價；只認總額等於 8800 /
    // 299，等於宣告「所有要繳稅的用戶都付不了錢」。多收或少收（小計
    // 不是剛好目錄價）還是拒收，留給人看。
    const preTax = preTaxAmount(data);
    const expected = actualCurrency === 'TWD' ? POLAR_PRICES.TWD.amount : actualCurrency === 'USD' ? POLAR_PRICES.USD.amount : null;
    if (expected === null) return { outcome: 'rejected', reason: `unexpected-currency:${actualCurrency || 'none'}`, status: 400 };
    if (preTax === null || preTax !== expected) {
      return { outcome: 'rejected', reason: `unexpected-amount:${actualCurrency}:${preTax ?? 'none'}`, status: 400 };
    }

    // 已記錄部分或全額退款的同一筆訂單，不因遲到的 paid 事件倒退成 paid；
    // 重新付款必須是另一筆新訂單，才會重新打開先前停用的日曆。
    if (existingOrder && (existingOrder.status === 'refunded' || existingOrder.status === 'partially_refunded')) {
      await db.query('UPDATE digixmas.polar_orders SET last_event_id=$2, updated_at=now() WHERE id=$1', [orderId, eventId]);
      return { outcome: 'recorded', orderId, status: 'already-refunded' };
    }

    await db.query(
      `INSERT INTO digixmas.polar_orders (id, account_email, checkout_id, product_id, amount, currency, status, paid_at, last_event_id)
       VALUES ($1,$2,$3,$4,$5,$6,'paid',now(),$7)
       ON CONFLICT (id) DO UPDATE SET status='paid', paid_at=COALESCE(digixmas.polar_orders.paid_at, now()), last_event_id=$7, updated_at=now()`,
      [orderId, accountEmail, checkoutId, expectedProduct, Math.round(actualAmount), actualCurrency, eventId],
    );

    // 付款當下「不」綁任何日曆 —— 這是刻意的。
    //
    // 舊版在這裡挑「最早一份還沒被解鎖的日曆」綁到訂單上，結果是：使用者
    // 付完錢，被升級成付費額度的是他很久以前、甚至別人拿到的舊日曆；等他
    // 真的做完新日曆要打包時，新日曆本身沒有綁訂單，退款就收不回來。
    //
    // 現在改成：付款先記帳（status=paid），新日曆的綁定發生在「打包成功」
    // 的那一刻、和打包寫在同一筆交易裡（見 paidUnlockBindStatement）：
    // 只有「超出免費／親友額度、動用到付費額度」的那幾份會綁上 order_id，
    // 一筆訂單可以綁多份。這樣退款只會收回真的靠付費送出的那幾份，
    // 也不會誤傷免費與親友額度的日曆。
    //
    // 唯一在付款當下處理的是「重新付款」：先前因全額退款停用的付費日曆
    // 改綁這筆新訂單並重新啟用。改綁很重要——之後若新訂單也全額退款，
    // 才能再次停用同一批日曆；舊退款事件重送也不會誤關已恢復的日曆。
    const giftCodes = await reactivateRefundDisabledUnlocks(db, accountEmail, orderId);

    if (checkoutId) await db.query("UPDATE digixmas.polar_checkouts SET status='paid', updated_at=now() WHERE id=$1", [checkoutId]);
    return { outcome: 'unlocked', orderId, giftCodes };
  }

  // order.refunded
  const classification = refundClassification ?? classifyRefund(data);
  // 全額退款是終態：之後遲到的部分退款事件不能把本地狀態倒退回 partial。
  const status = existingOrder?.status === 'refunded' ? 'refunded' : classification.status;
  const total = classification.totalAmount ?? actualAmount;

  await db.query(
    `INSERT INTO digixmas.polar_orders (id, account_email, checkout_id, product_id, amount, currency, status, refunded_at, last_event_id)
     VALUES ($1,$2,$3,$4,$5,$6,$8,now(),$7)
     ON CONFLICT (id) DO UPDATE SET status=$8, refunded_at=now(), last_event_id=$7, updated_at=now()`,
    [orderId, accountEmail, checkoutId, expectedProduct, Math.round(total || actualAmount), actualCurrency || 'TWD', eventId, status],
  );

  if (status === 'refunded') {
    // 只處理這筆 order 解鎖的日曆；免費／親友贈送的日曆不在表裡，天然不受影響。
    // 若帳號另有一筆仍有效的付款，日曆改綁那筆訂單繼續可用；沒有才停用。
    await disableOrTransferUnlocksForRefundedOrder(db, orderId, accountEmail);
    if (checkoutId) await db.query("UPDATE digixmas.polar_checkouts SET status='refunded', updated_at=now() WHERE id=$1", [checkoutId]);
  } else if (checkoutId) {
    await db.query("UPDATE digixmas.polar_checkouts SET status='partially_refunded', updated_at=now() WHERE id=$1", [checkoutId]);
  }

  // 診斷紀錄只放訂單與金額分類，不放簽章、secret 或完整 payload。
  console.info('[polar] order.refunded processed', {
    orderId,
    polarStatus: classification.polarStatus,
    netAmount: classification.netAmount,
    totalAmount: classification.totalAmount,
    refundedAmount: classification.refundedAmount,
    refundedTaxAmount: classification.refundedTaxAmount,
    localStatus: status,
  });

  return { outcome: 'recorded', orderId, status };
}

/**
 * 全額退款時把某筆訂單解鎖過的日曆全部關掉。
 *
 * 只動 calendar_unlocks 這張表，不刪 gifts / 任何內容資料 —— 退款的使用者
 * 之後補錢就能原樣恢復。免費額度做的與親友贈送的日曆不在這張表裡，所以
 * 天然不受影響。
 */
export async function disableUnlocksForOrder(db: Queryable, orderId: string): Promise<number> {
  const before = await db.query(
    "SELECT count(*)::int AS n FROM digixmas.calendar_unlocks WHERE order_id=$1 AND enabled=true", [orderId]);
  await db.query(
    `UPDATE digixmas.calendar_unlocks
     SET enabled=false, disabled_reason='refunded', disabled_at=now()
     WHERE order_id=$1 AND enabled=true`,
    [orderId],
  );
  return Number(before[0]?.n ?? 0);
}

/**
 * 全額退款後處理綁在該訂單上的日曆。
 *
 * 若帳號另有一筆仍有效的付款（paid / partially_refunded），使用者其實
 * 仍有付費資格，日曆改綁最早的有效訂單並保持啟用；沒有其他有效付款
 * 才停用。免費／親友日曆沒有 calendar_unlocks 列，不會被碰到。
 */
export async function disableOrTransferUnlocksForRefundedOrder(
  db: Queryable,
  orderId: string,
  accountEmail: string,
): Promise<{ disabled: number; transferredTo: string | null }> {
  const [activeOrder] = await db.query(
    `SELECT id FROM digixmas.polar_orders
     WHERE lower(account_email)=lower($1) AND id<>$2 AND status IN ('paid','partially_refunded')
     ORDER BY paid_at ASC NULLS LAST, created_at ASC, id ASC
     LIMIT 1`,
    [accountEmail, orderId],
  );
  if (activeOrder?.id) {
    await db.query(
      `UPDATE digixmas.calendar_unlocks
       SET order_id=$2, enabled=true, disabled_reason=NULL, disabled_at=NULL
       WHERE order_id=$1`,
      [orderId, activeOrder.id],
    );
    return { disabled: 0, transferredTo: String(activeOrder.id) };
  }
  return { disabled: await disableUnlocksForOrder(db, orderId), transferredTo: null };
}

/**
 * 重新付款成功後，恢復先前因全額退款停用的付費日曆。
 *
 * 只碰 disabled_reason='refunded' 的列，並改綁新訂單；免費／親友日曆
 * 沒有列，不會被誤重開。回傳實際恢復的 gift codes，供 webhook outcome
 * 與測試確認。
 */
export async function reactivateRefundDisabledUnlocks(
  db: Queryable,
  accountEmail: string,
  orderId: string,
): Promise<string[]> {
  const rows = await db.query(
    `UPDATE digixmas.calendar_unlocks
     SET order_id=$2, enabled=true, disabled_reason=NULL, disabled_at=NULL
     WHERE lower(account_email)=lower($1)
       AND enabled=false
       AND disabled_reason='refunded'
     RETURNING gift_code`,
    [accountEmail, orderId],
  );
  return rows.map(row => String(row.gift_code)).sort();
}

/**
 * 某個帳號目前的日曆能不能再送一份。
 *
 * 規則：base（免費）+ 已付費解鎖的份數。promo 額度由 promo-store 另外計入
 * （PR #22 範圍，這裡不碰）。
 */
export async function paidUnlockCount(db: Queryable, email: string): Promise<number> {
  const [row] = await db.query(
    "SELECT count(*)::int AS used FROM digixmas.calendar_unlocks WHERE lower(account_email)=lower($1) AND enabled=true",
    [email],
  );
  return Number(row?.used ?? 0);
}

/**
 * 帳號是否有一筆「還有效」的 Polar 付款（全額退款的不算）。
 *
 * 這是「付一次、無限做日曆」的開關：額度檢查（register/finalize、readQuota）
 * 只認免費額度 + 親友 bonus，從來沒看過付款紀錄，所以付過錢的帳號建立
 * 第 2 份日曆仍被 402 quota-exceeded 擋下、前端又沒有付費入口，整條
 * 結帳流程等於不存在。呼叫端把這個結果併進 quota.exempt。
 *
 * 部分退款（partially_refunded）仍算有效：按 migration 024 的註解，
 * 部分退款是否停用尚未定案，現行做法是只記錄、不停用。
 */
export async function hasActivePaidOrder(db: Queryable, email: string): Promise<boolean> {
  if (!databasesWithOrders.has(db)) {
    const [table] = await db.query("SELECT to_regclass('digixmas.polar_orders') IS NOT NULL AS present");
    if (!table?.present) return false;
    databasesWithOrders.add(db);
  }
  const [row] = await db.query(
    "SELECT 1 AS paid FROM digixmas.polar_orders WHERE lower(account_email)=lower($1) AND status IN ('paid', 'partially_refunded') LIMIT 1",
    [email],
  );
  return Boolean(row);
}

/** 測試用：判斷一份日曆目前是否因為退款被停用。 */
export async function isUnlockEnabled(db: Queryable, giftCode: string): Promise<boolean | null> {
  const [row] = await db.query('SELECT enabled FROM digixmas.calendar_unlocks WHERE gift_code=$1', [giftCode]);
  return row ? row.enabled === true : null;
}

/**
 * 這份日曆是否已被停用（全額退款）。
 *
 * 沒被任何訂單解鎖的日曆（免費、親友贈送）不會有列，一律視為可用。
 * 表不存在（舊資料庫、正式站尚未套用 024）時也視為可用，避免因為缺少
 * 遷移而讓所有人打不開自己的禮物。
 */
export async function isUnlockDisabled(db: Queryable, giftCode: string): Promise<boolean> {
  try {
    const [table] = await db.query("SELECT to_regclass('digixmas.calendar_unlocks') IS NOT NULL AS present");
    if (!table?.present) return false;
    const [row] = await db.query('SELECT enabled FROM digixmas.calendar_unlocks WHERE gift_code=$1', [giftCode]);
    return Boolean(row) && row.enabled !== true;
  } catch (error) {
    // 查詢失敗時「不」擋：寧可讓一份該關的日曆多活一時，也不要讓所有人的
    // 禮物因為一次資料庫錯誤而全部打不開。但要留下痕跡，不然退款沒生效
    // 會完全查不到原因。
    console.error("[polar] 查不到日曆停用狀態，先當作可用", { giftCode, error: error instanceof Error ? error.message : String(error) });
    return false;
  }
}

/**
 * 打包交易裡用的綁定語句：只有這份日曆真的動用到「付費額度」才寫入
 * calendar_unlocks，而且和 gifts 的寫入在同一筆交易裡 —— 打包成功
 * 就一定有綁定紀錄，打包失敗就什麼都不留，不會再有「日曆建好了、
 * 訂單卻沒綁上」的漏記。
 *
 * 怎麼判斷這份是不是用付費額度：同一帳號已完成的日曆數（含正在打包
 * 的這一份）超過免費／親友額度（nonPaidLimit = 免費 1 + 親友 bonus），
 * 超出的那幾份就是付費額度送的。訂單挑最早一筆還有效的（paid /
 * partially_refunded、paid_at 早於這份日曆完成時間）；一筆訂單可以
 * 綁多份日曆，退款時全部一起停用。
 *
 * 這條語句必須放在 gifts 的 INSERT 之後執行：它要靠 gifts 列做 FK、
 * 靠 completed_at 判斷付款先後、靠 count(*) 判斷這份是不是超出額度。
 * finalize 的交易本來就按語句順序執行（Neon 非互動交易、PGlite
 * 測試同理），順序不能亂。
 */
export function paidUnlockBindStatement(
  owner: string,
  giftCode: string,
  nonPaidLimit: number,
): { text: string; values: unknown[] } {
  return {
    text: `INSERT INTO digixmas.calendar_unlocks (gift_code, order_id, account_email, enabled)
           SELECT $1, o.id, $2, true
           FROM digixmas.polar_orders o
           WHERE lower(o.account_email)=lower($2)
             AND o.status IN ('paid','partially_refunded')
             AND o.paid_at IS NOT NULL
             AND o.paid_at <= (SELECT completed_at FROM digixmas.gifts WHERE gift_code=$1)
             AND (SELECT count(*) FROM digixmas.gifts WHERE lower(sender_email)=lower($2) AND completed_at IS NOT NULL) > $3
           ORDER BY o.paid_at ASC
           LIMIT 1
           ON CONFLICT (gift_code) DO NOTHING`,
    values: [giftCode, owner, Math.max(0, Math.floor(nonPaidLimit))],
  };
}

/**
 * 打包成功時，若這份日曆用掉的是「付費額度」，把它綁到那筆訂單上。
 *
 * 規則：
 *  - 只有「超出免費／親友額度」的日曆才綁。免費額度與親友贈送的日曆
 *    不會走到這裡（它們不需要付費額度），天生不受退款影響。
 *  - 一筆訂單可以綁多份日曆；已經綁過的日曆直接回傳原本的訂單。
 *  - 只綁「還有效」的訂單（paid；partially_refunded 依現行規則仍算有效）。
 *  - 付款時間必須早於這份日曆完成時間：舊日曆就算帳號後來付了錢，
 *    也不會被追溯綁定。
 *
 * 正式流程裡這件事是在 finalize 的交易內做的（見
 * paidUnlockBindStatement）；這個函式只留給測試與補綁的工具呼叫，
 * 判斷邏輯與交易內用的同一條語句完全一致。回傳綁到的 order id 或 null。
 */
export async function bindUnlockForCalendar(
  db: Queryable,
  email: string,
  giftCode: string,
  nonPaidLimit = 1,
): Promise<string | null> {
  const [table] = await db.query("SELECT to_regclass('digixmas.polar_orders') IS NOT NULL AS present");
  if (!table?.present) return null;

  // 已經有解鎖紀錄就直接回傳（重送 finalize 不會重複綁）。
  const [bound] = await db.query('SELECT order_id FROM digixmas.calendar_unlocks WHERE gift_code=$1', [giftCode]);
  if (bound) return String(bound.order_id);

  const statement = paidUnlockBindStatement(email, giftCode, nonPaidLimit);
  await db.query(statement.text, statement.values);
  const [after] = await db.query('SELECT order_id FROM digixmas.calendar_unlocks WHERE gift_code=$1', [giftCode]);
  return after ? String(after.order_id) : null;
}
