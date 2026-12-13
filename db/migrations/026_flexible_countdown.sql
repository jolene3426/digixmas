-- 彈性倒數起算日：寄件人在完成打包後可決定讓收件人「現在就開始」倒數，而不是固定 12/19。
-- allow_early_start 放在 gifts（寄件人層級的授權開關）；start_date 放在 recipient_settings（收件人實際選定的起算日）。
-- 兩欄都給預設值，讓既有資料沿用固定 12/19 的行為：allow_early_start=false、start_date=NULL。
-- start_date 允許 NULL（＝還沒選，回退 FIXED_START）；上限 2026-12-19 是聖誕倒數的固定終點，不可延後。
-- 用 IF NOT EXISTS，讓已經手動加過欄位的資料庫（測試分支可能已手動補過）也能安全重跑。
ALTER TABLE digixmas.gifts ADD COLUMN IF NOT EXISTS allow_early_start boolean NOT NULL DEFAULT false;
ALTER TABLE digixmas.recipient_settings ADD COLUMN IF NOT EXISTS start_date date
  CHECK (start_date IS NULL OR start_date <= DATE '2026-12-19');
