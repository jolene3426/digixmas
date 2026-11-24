-- 寄信紀錄補強 + 明年活動的獨立同意表。001–003 不動。

-- 記下隔離模式、原本要寄給誰、實際送出的地址、Resend 回傳 id、失敗原因。
alter table digixmas.email_log add column mode        text;
alter table digixmas.email_log add column to_email    text;   -- decide() 算出的收件人（sandbox 會不同）
alter table digixmas.email_log add column to_actual   text;   -- 真正交給 Resend 的地址
alter table digixmas.email_log add column provider_id text;   -- Resend email id，log 模式為 null
alter table digixmas.email_log add column error       text;

-- 同一封信只能成功寄一次（kind + day）。day 可為 null，用 coalesce 當唯一鍵。
-- log 模式的成功紀錄也算，因為它代表「這封已經處理過了」，重跑不該再送。
create unique index email_log_sent_once_idx
  on digixmas.email_log (gift_code, kind, coalesce(day, 0))
  where ok;

-- 明年（2027）活動的同意，以登入 email 為鍵。
-- 2027-02-01 刪禮物時 recipient_settings 會隨 gifts 連帶刪除，所以同意狀態要另外存。
create table digixmas.event_consents (
  email        text primary key,
  consented_at timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
