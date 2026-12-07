-- 記住使用者實際選過的介面語言，讓排程提醒信不必從姓名、信箱或時區猜。
-- 收件人的語言放在 recipient_settings；寄件人的語言放在 gifts。
-- 允許 NULL：舊資料與未明確選過語言的人一律回退中文（寫入 outbox 時決定），不在這裡塞預設值。
-- 用 IF NOT EXISTS，讓已經手動加過欄位的資料庫也能安全重跑。
-- 編號是 025：024 已被 feat/polar-payment 的 024_polar_payments.sql 用掉，測試庫已套用，不可改。
ALTER TABLE digixmas.recipient_settings ADD COLUMN IF NOT EXISTS language text CHECK (language IS NULL OR language IN ('zh', 'en'));
ALTER TABLE digixmas.gifts ADD COLUMN IF NOT EXISTS sender_language text CHECK (sender_language IS NULL OR sender_language IN ('zh', 'en'));
