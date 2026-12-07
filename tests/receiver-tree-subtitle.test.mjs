// 收禮人頁面副標題規則。測的是真的函式，不是掃檔案字串。
// 12/19–12/24 掛完樹要提醒「明天記得也要回來哦」；12/25 當天不能再說明天。
import test from "node:test";
import assert from "node:assert/strict";
import { receiverSubtitle } from "../src/app/gift/[token]/tree-state.ts";

// 假的 i18n 取詞器：直接回傳中文，方便斷言。
const zh = (cn, _en) => cn;
const en = (_cn, english) => english;

test("12/25 當天顯示聖誕快樂，不是『明天記得也要回來哦』", () => {
  assert.equal(receiverSubtitle("2026-12-25", false, zh), "聖誕快樂！");
  assert.equal(receiverSubtitle("2026-12-25", false, en), "Merry Christmas!");
});

test("12/19–12/24 掛完樹後維持『明天記得也要回來哦』", () => {
  for (const date of ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]) {
    assert.equal(receiverSubtitle(date, false, zh), "明天記得也要回來哦", `${date} 應顯示明天提醒`);
    assert.equal(receiverSubtitle(date, false, en), "Remember to come back tomorrow!", `${date} 英文應顯示明天提醒`);
  }
});

test("拖曳禮物中顯示拖曳提示，優先於日期規則（含 12/25）", () => {
  assert.equal(receiverSubtitle("2026-12-24", true, zh), "把禮物拖到聖誕樹上就會自動掛好囉！");
  assert.equal(receiverSubtitle("2026-12-25", true, zh), "把禮物拖到聖誕樹上就會自動掛好囉！");
  assert.equal(receiverSubtitle("2026-12-25", true, en), "Drag your gift onto the tree");
});

test("12/25 之前（12/18）與之後（12/26）不會誤觸聖誕快樂分支", () => {
  assert.equal(receiverSubtitle("2026-12-18", false, zh), "明天記得也要回來哦");
  assert.equal(receiverSubtitle("2026-12-26", false, zh), "明天記得也要回來哦");
});
