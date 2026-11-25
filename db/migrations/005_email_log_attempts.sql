-- 寄送結果不明時的防重：把 email_log 從「每寄一次寫一列」改成「一封信一列，反覆更新狀態」。
-- 001–004 不動。004 已建好的唯一索引在這一版被更嚴格的版本取代。

-- 一封信的身分 = (gift_code, kind, day) + 穩定的 idempotencyKey。
-- idempotencyKey 對同一封信固定不變，重試時沿用同一把，Resend 端才擋得住重複。
alter table digixmas.email_log add column idempotency_key text;
alter table digixmas.email_log add column attempts        smallint not null default 0;
alter table digixmas.email_log add column last_attempt_at timestamptz;
alter table digixmas.email_log add column updated_at      timestamptz not null default now();

-- 狀態：pending（已記錄、結果未知）| sent（Resend 確認送出）| failed（明確失敗或重試用盡）。
-- ok 是 001 留下來的欄位，保留並與 status 對齊：sent → true，其餘 → false。
alter table digixmas.email_log add column status text not null default 'failed';
alter table digixmas.email_log drop constraint if exists email_log_status_check;
alter table digixmas.email_log
  add constraint email_log_status_check check (status in ('pending', 'sent', 'failed'));

-- 004 的唯一索引只涵蓋 ok=true，擋不住「pending 與 sent 各一列」的重複。
-- 換成一封信只能有一列的索引，重試就是更新同一列，不可能長出第二列。
drop index if exists digixmas.email_log_sent_once_idx;
create unique index email_log_one_per_mail_idx
  on digixmas.email_log (gift_code, kind, coalesce(day, 0));

-- 既有資料回填：先標出成功過的，再把其餘標成失敗，避免歷史列被當成 pending 重寄。
update digixmas.email_log set status = 'sent'   where ok;
update digixmas.email_log set status = 'failed' where not ok;
update digixmas.email_log set idempotency_key =
  'digixmas-' || gift_code || '-' || kind || '-' || coalesce(day, 0)::text
  where idempotency_key is null;

-- 防重複的歷史列（001–004 期間可能有多列 failed）只留最後一列，其餘刪掉，
-- 否則上面的唯一索引建不起來。sent 的那一列優先保留。
delete from digixmas.email_log a
  using digixmas.email_log b
  where a.gift_code = b.gift_code
    and a.kind = b.kind
    and coalesce(a.day, 0) = coalesce(b.day, 0)
    and (
      (b.ok and not a.ok)
      or (a.ok = b.ok and (a.sent_at, a.id) < (b.sent_at, b.id))
    );

-- 下一輪 cron 掃 pending 用。
create index email_log_pending_idx
  on digixmas.email_log (status, last_attempt_at)
  where status = 'pending';
