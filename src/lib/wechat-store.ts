import "server-only";
import { randomBytes } from "node:crypto";
import type { SubmissionDatabase } from "./submission-store";
import { bridgeParams, merchantRequest, priceFen, type Merchant, type Verifier } from "./wechat-pay";
import { wechatAccount } from "./wechat-login";

type Result = {
  mchid?: string; appid?: string; trade_state?: string; trade_type?: string;
  out_trade_no?: string; transaction_id?: string; payer?: { openid?: string };
  refund_status?: string; refund_id?: string;
  amount?: { total?: number; currency?: string; refund?: number };
};

// Only called with verified notification or query data. Refunds may precede the
// payment callback, but can never grant access without a verified payment.
export async function settle(db: SubmissionDatabase, config: Verifier, data: Result, refund: boolean) {
  const { out_trade_no: id, transaction_id: transaction, amount } = data;
  if (!id || !/^[a-f0-9]{32}$/.test(id) || !transaction || !/^\d{1,32}$/.test(transaction) ||
      data.mchid !== config.merchant || amount?.total !== priceFen ||
      (amount.currency !== undefined && amount.currency !== "CNY")) throw Error("Invalid order");
  const [order] = await db.query("SELECT account_email,amount FROM digixmas.wechat_checkouts WHERE id=$1", [id]);
  const owner = order?.account_email;
  if (!owner || order.amount !== priceFen) throw Error("Unknown order");
  if (refund) {
    if ((data.appid !== undefined && data.appid !== config.appId) || data.refund_status !== "SUCCESS" || !data.refund_id || !/^\d{1,32}$/.test(data.refund_id) ||
        !Number.isInteger(amount.refund) || !amount.refund || amount.refund < 1 || amount.refund > priceFen) throw Error("Invalid refund");
  } else if (data.trade_state !== "SUCCESS" || data.trade_type !== "JSAPI" || data.appid !== config.appId ||
      amount.currency !== "CNY" || wechatAccount(config.appId, data.payer?.openid) !== owner) throw Error("Wrong payer");

  // Share the finalize lock. Every update, including restoring/disabling calendars,
  // commits together. Replays recompute from unique successful refund IDs.
  await db.transaction(tx => [
    tx.query("SELECT pg_advisory_xact_lock(hashtextextended(lower($1),0))", [owner]),
    tx.query(`UPDATE digixmas.wechat_checkouts SET transaction_id=COALESCE(transaction_id,$2),
      paid_at=CASE WHEN $3 THEN paid_at ELSE COALESCE(paid_at,now()) END WHERE id=$1
      RETURNING 1 / ((transaction_id=$2)::int)`, [id, transaction, refund]),
    ...(refund ? [tx.query(`INSERT INTO digixmas.wechat_refunds AS r(refund_id,checkout_id,amount) VALUES($1,$2,$3)
      ON CONFLICT(refund_id) DO UPDATE SET amount=r.amount
      RETURNING 1 / ((checkout_id=$2 AND amount=$3)::int)`, [data.refund_id,id,amount.refund])] : []),
    tx.query(`WITH totals AS (SELECT COALESCE(sum(amount),0) AS refunded FROM digixmas.wechat_refunds WHERE checkout_id=$1)
      INSERT INTO digixmas.polar_orders(id,account_email,checkout_id,product_id,amount,currency,status,paid_at,refunded_at)
      SELECT 'wx:'||id,account_email,id,'wx-unlimited',amount,'CNY',
        CASE WHEN refunded>=amount THEN 'refunded' WHEN refunded>0 THEN 'partially_refunded' ELSE 'paid' END,
        paid_at,CASE WHEN refunded>=amount THEN now() END
      FROM digixmas.wechat_checkouts CROSS JOIN totals WHERE id=$1 AND paid_at IS NOT NULL
      ON CONFLICT(id) DO UPDATE SET status=excluded.status,refunded_at=excluded.refunded_at,updated_at=now()`, [id]),
    tx.query(`UPDATE digixmas.calendar_unlocks u SET enabled=false,disabled_reason='refunded',disabled_at=now()
      FROM digixmas.polar_orders o WHERE u.order_id=o.id AND o.id=$1 AND o.status='refunded' AND u.enabled`, ["wx:"+id]),
    tx.query(`UPDATE digixmas.calendar_unlocks SET enabled=true,disabled_reason=NULL,disabled_at=NULL,
      order_id=(SELECT id FROM digixmas.polar_orders WHERE account_email=$1 AND status IN ('paid','partially_refunded')
                ORDER BY paid_at,id LIMIT 1)
      WHERE account_email=$1 AND disabled_reason='refunded'
        AND EXISTS (SELECT 1 FROM digixmas.polar_orders WHERE account_email=$1 AND status IN ('paid','partially_refunded'))`, [owner]),
  ]);
}

export async function reconcile(db: SubmissionDatabase, config: Merchant, owner: string) {
  const [pending] = await db.query(`SELECT id, expires_at<=now() AS expired,prepay_id
    FROM digixmas.wechat_checkouts WHERE account_email=$1 AND NOT closed AND transaction_id IS NULL`, [owner]);
  if (!pending) return;
  const path = "/v3/pay/transactions/out-trade-no/" + pending.id;
  const data = await merchantRequest(config, path + "?mchid=" + encodeURIComponent(config.merchant));
  if (!data && !pending.prepay_id) {
    if (pending.expired) await db.query("UPDATE digixmas.wechat_checkouts SET closed=true WHERE id=$1 AND prepay_id IS NULL AND transaction_id IS NULL", [pending.id]);
    return;
  }
  if (data.out_trade_no !== pending.id || data.mchid !== config.merchant || data.appid !== config.appId) throw Error("Wrong order");
  if (data.trade_state === "SUCCESS") return settle(db, config, data, false);
  if (data.trade_state === "CLOSED" || (data.trade_state === "NOTPAY" && pending.expired)) {
    if (data.trade_state !== "CLOSED") await merchantRequest(config, path + "/close", { mchid: config.merchant });
    await db.query("UPDATE digixmas.wechat_checkouts SET closed=true WHERE id=$1 AND transaction_id IS NULL", [pending.id]);
  } else if (data.trade_state !== "NOTPAY") throw Error("Order pending");
}

export async function startOrder(db: SubmissionDatabase, config: Merchant, openid: string) {
  const owner = wechatAccount(config.appId, openid);
  const id = randomBytes(16).toString("hex");
  const results = await db.transaction(tx => [
    tx.query("SELECT pg_advisory_xact_lock(hashtextextended(lower($1),0))", [owner]),
    tx.query(`INSERT INTO digixmas.wechat_checkouts(id,account_email,amount,expires_at)
      SELECT $1,$2,$3,now()+interval '15 minutes' WHERE NOT EXISTS (
        SELECT 1 FROM digixmas.polar_orders WHERE account_email=$2 AND status IN ('paid','partially_refunded'))
      ON CONFLICT DO NOTHING`, [id,owner,priceFen]),
    tx.query(`SELECT id,prepay_id,expires_at FROM digixmas.wechat_checkouts
      WHERE account_email=$1 AND NOT closed AND transaction_id IS NULL AND expires_at>now()`, [owner]),
  ]) as Record<string, string>[][];
  const [order] = results[2];
  if (!order) throw Error("Checkout unavailable");
  if (order.prepay_id) return bridgeParams(config, order.prepay_id);
  const data = await merchantRequest(config, "/v3/pay/transactions/jsapi", {
    appid: config.appId, mchid: config.merchant, description: "DigiXmas 无限日历",
    out_trade_no: order.id, time_expire: new Date(order.expires_at).toISOString().replace(/\.\d{3}Z$/, "+00:00"),
    notify_url: config.origin + "/api/webhook/wechat", payer: { openid }, amount: { total: priceFen, currency: "CNY" },
  });
  if (typeof data.prepay_id !== "string" || !data.prepay_id) throw Error("No prepayment");
  const [saved] = await db.query(`UPDATE digixmas.wechat_checkouts SET prepay_id=COALESCE(prepay_id,$2)
    WHERE id=$1 AND transaction_id IS NULL AND NOT closed RETURNING prepay_id`, [order.id,data.prepay_id]);
  if (!saved) throw Error("Checkout changed");
  return bridgeParams(config, String(saved.prepay_id));
}
