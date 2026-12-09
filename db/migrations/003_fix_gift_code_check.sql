-- 修正 gift_code 的 check：001 的字元類別 [a-hj-km-np-z] 漏掉 i，
-- 但 makeGiftCode 的字母表含 i，導致約 1/32 的 code 寫不進去。
-- 改成與字母表一致的完整字元集合（仍排除 0 o 1 l）。
alter table digixmas.gifts drop constraint gifts_gift_code_check;
alter table digixmas.gifts add constraint gifts_gift_code_check
  check (gift_code ~ '^[abcdefghijkmnpqrstuvwxyz2-9]{12}$');
