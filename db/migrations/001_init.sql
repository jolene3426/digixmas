-- DigiXmas 初始資料表。以 Neon 為目標，schema 名稱統一用 digixmas 以便與同專案其他資料隔離。
-- 執行方式見 db/README.md。每個 migration 只往後加，已上線的欄位不刪不改名。

create schema if not exists digixmas;

-- 一份日曆一份禮物。gift_code 是對外唯一識別，12 碼小寫英數、去掉 0 o 1 l。
create table digixmas.gifts (
  gift_code          text primary key check (gift_code ~ '^[a-hj-km-np-z2-9]{12}$'),
  sender_email       text not null,
  sender_name        text,
  recipient_name     text,                 -- 寄件人填的名字
  recipient_email    text unique,          -- 第一個非寄件人登入時寫入，之後不可改
  bound_date         date,                 -- 收件人綁定日
  completed_at       timestamptz,          -- 送出確認時間；一旦有值就不能再改內容
  created_at         timestamptz not null default now(),
  sender_country     text,                 -- 只存國家（x-vercel-ip-country）
  recipient_country  text
);

-- 七天格子：放什麼類型、用哪款素材。
create table digixmas.gift_days (
  gift_code   text not null references digixmas.gifts(gift_code) on delete cascade,
  day         smallint not null check (day between 1 and 7),
  type        text not null,
  style       text,
  hung_date   date,                        -- 第一次掛到樹上的日期
  primary key (gift_code, day)
);

-- 信件文字、照片、錄音。不進營運進度表。
create table digixmas.gift_content (
  gift_code  text not null references digixmas.gifts(gift_code) on delete cascade,
  day        smallint not null check (day between 1 and 7),
  text       text,
  media_url  text,                         -- Vercel Blob 位置
  primary key (gift_code, day)
);

-- 開格紀錄：只記第一次打開。
create table digixmas.opens (
  gift_code   text not null references digixmas.gifts(gift_code) on delete cascade,
  day         smallint not null check (day between 1 and 7),
  opened_date date,
  from_email  boolean not null default false,  -- 是否從 ?from=email 進來
  primary key (gift_code, day)
);

-- 收件人設定：時區與收信同意。
create table digixmas.recipient_settings (
  gift_code    text primary key references digixmas.gifts(gift_code) on delete cascade,
  timezone     text,
  email_consent boolean not null default false,
  consent_at   timestamptz,
  revoked_at   timestamptz,
  name         text,                       -- 收件人第一次填的名字，回訪讀回
  updated_at   timestamptz not null default now()
);

-- 寄信紀錄：靠它算出提醒該不該寄。
create table digixmas.email_log (
  id          bigserial primary key,
  gift_code   text not null references digixmas.gifts(gift_code) on delete cascade,
  kind        text not null,               -- sender_done | sender_unbound | day_open | makeup_open | final_day
  audience    text not null check (audience in ('sender','recipient')),
  day         smallint,
  sent_at     timestamptz not null default now(),
  ok          boolean not null
);

create index email_log_gift_idx on digixmas.email_log (gift_code, kind, sent_at);
