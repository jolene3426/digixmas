-- Polar（Sandbox 起）付款紀錄與付費解鎖。
--
-- 三個表：
--   polar_orders        一筆 Polar order 一行，保存狀態轉移的結果（可重送）。
--   polar_checkouts     每次建立 Checkout 一行，記住是哪個帳號、對哪個商品、
--                       用哪個幣別。webhook 收到 order.paid 時靠它把 order 對回帳號。
--   calendar_unlocks    哪一份日曆是被哪筆 order 解鎖的；退款時只把 enabled 設 false，
--                       不刪列，也不動沒有 order 的免費／親友贈送日曆。
--
-- 只往後加，不改既有表。

create table digixmas.polar_orders (
  -- Polar 的 order id（UUID）。同一筆訂單重送 webhook 只會撞到同一個 primary key。
  id                  text primary key,
  -- 這筆訂單屬於哪個 DigiXmas 帳號。建立 Checkout 時就寫入，webhook 只做比對。
  account_email       text not null,
  checkout_id         text,
  -- Polar 的 product id（Sandbox 與正式是不同 id，所以不寫死在這）。
  product_id          text not null,
  -- 實際成交金額與幣別，用來比對「台灣 NT$88 / 其他地區 USD $2.99」是否成立。
  amount              integer not null check (amount >= 0),
  currency            text not null check (currency in ('TWD', 'USD')),
  -- paid / refunded / partially_refunded。partially_refunded 只記錄、不停用解鎖，
  -- 因為「部分退款是否也停用」尚未定案。
  status              text not null check (status in ('paid', 'refunded', 'partially_refunded')),
  paid_at             timestamptz,
  refunded_at         timestamptz,
  -- 收到過的事件 id，重送同一個事件不再處理。
  last_event_id       text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index polar_orders_by_account on digixmas.polar_orders (lower(account_email), created_at desc);
create index polar_orders_by_checkout on digixmas.polar_orders (checkout_id);

create table digixmas.polar_checkouts (
  -- Polar 的 checkout id。
  id                  text primary key,
  account_email       text not null,
  product_id          text not null,
  -- 建立時送出的幣別；webhook 回來時可以對照，確認 Polar 真的照我們要求計價。
  currency            text not null check (currency in ('TWD', 'USD')),
  amount              integer not null check (amount >= 0),
  -- 訪客 IP 只存雜湊，不落原始 IP；用來排錯「幣別沒照 IP 走」時對照，但不保存個資。
  ip_hash             text,
  status              text not null default 'created' check (status in ('created', 'paid', 'refunded', 'partially_refunded', 'expired')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index polar_checkouts_by_account on digixmas.polar_checkouts (lower(account_email), created_at desc);

create table digixmas.calendar_unlocks (
  gift_code           text primary key references digixmas.gifts (gift_code) on delete cascade,
  -- 這份日曆是靠哪筆 order 解鎖的。free / gift 沒有 order，就不會在這裡有列。
  order_id            text not null,
  account_email       text not null,
  enabled             boolean not null default true,
  disabled_reason     text check (disabled_reason is null or disabled_reason in ('refunded')),
  disabled_at         timestamptz,
  created_at          timestamptz not null default now()
);

create index calendar_unlocks_by_order on digixmas.calendar_unlocks (order_id);
create index calendar_unlocks_by_account on digixmas.calendar_unlocks (lower(account_email), created_at desc);
