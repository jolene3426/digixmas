// 用假資料跑一次完整流程。需要 DATABASE_URL 指向測試資料庫。
// 執行：node --env-file=.env.local --experimental-strip-types db/smoke.ts
import assert from "node:assert/strict";
import { createCalendar, getGift, getDays, getContents, completeGift, updateDay } from "../src/lib/gift-store.ts";
import { resolveLogin } from "../src/lib/access.ts";
import { openDay, hangDay, getProgress, isDayOpen } from "../src/lib/progress.ts";
import { saveSettings, getSettings } from "../src/lib/recipient-settings.ts";
import { dueEmails, logEmail } from "../src/lib/email-rules.ts";
import { sql } from "../src/lib/db.ts";

const SENDER = "smoke-sender@example.com";
const WINNER = "smoke-a@example.com";
const LOSER = "smoke-b@example.com";

// 先清掉上次中斷殘留的假資料，讓重跑安全；只碰這三個測試帳號的紀錄。
await sql()`delete from digixmas.gifts where sender_email = ${SENDER}`;

const code = await createCalendar({
  senderEmail: SENDER,
  senderName: "測試寄件人",
  recipientName: "測試收件人",
  days: [1, 2, 3, 4, 5, 6, 7].map(day => ({ day, type: "letter", style: `letter-0${(day % 4) + 1}`, text: `第 ${day} 天`, mediaUrl: null })),
});
assert.match(code, /^[abcdefghijkmnpqrstuvwxyz2-9]{12}$/, "gift_code 格式");
console.log("1. 建立日曆", code, "七天:", (await getDays(code)).length, "內容:", (await getContents(code)).length);

assert.equal((await resolveLogin(code, SENDER)).action, "preview", "寄件人只能預覽");
assert.equal((await getGift(code))!.recipient_email, null, "寄件人預覽不寫入綁定");
console.log("2. 寄件人預覽不寫入進度 OK");

// ② 12/21 未綁定提醒：此時還沒有人綁定（必須放在綁定之前才測得到）。
const dueUnbound = await dueEmails(code, new Date("2026-12-21T10:30:00Z"));
assert.ok(dueUnbound.some(m => m.kind === "sender_unbound"), "12/21 未綁定應提醒寄件人");
assert.ok(!dueUnbound.some(m => m.audience === "recipient"), "未綁定時不寄收件人信");
await logEmail(code, dueUnbound.find(m => m.kind === "sender_unbound")!, { status: "sent", mode: "log", to: ["smoke@example.com"] });
assert.ok(!(await dueEmails(code, new Date("2026-12-21T10:30:00Z"))).some(m => m.kind === "sender_unbound"), "② 不會重寄");
console.log("2b. ② 12/21 未綁定提醒 OK");

assert.equal((await resolveLogin(code, WINNER)).action, "bound", "第一個非寄件人綁定");
assert.equal((await resolveLogin(code, LOSER)).action, "blocked", "第二個帳號被擋");
assert.equal((await resolveLogin(code, WINNER)).action, "enter", "收件人回訪進入");
console.log("3. 綁定 / 擋下 / 回訪 OK");

assert.equal(await completeGift(code), true, "第一次確認送出");
assert.equal(await completeGift(code), false, "重複確認被拒");
assert.equal(await updateDay(code, 1, { type: "photo" }), false, "送出後不能再改內容");
console.log("4. confirmed_at 鎖定 OK");

// ① 製作完成信：completeGift 當下就寄給寄件人，且只寄一次。
const doneRows = await sql()`select kind, mode, provider_id from digixmas.email_log where gift_code = ${code} and kind = 'sender_done' and ok`;
assert.equal(doneRows.length, 1, "① 製作完成信只寄一次");
assert.equal(doneRows[0].mode, "log", "本機走 log 模式");
assert.equal(doneRows[0].provider_id, null, "log 模式沒有 provider id（未呼叫 Resend）");
console.log("4b. ① 製作完成信由 completeGift 觸發 OK");

await saveSettings(code, { name: "小明", timezone: "Asia/Taipei", emailConsent: true });
assert.equal((await getSettings(code))!.email_consent, true, "同意收信");
await saveSettings(code, { emailConsent: false });
const s = (await getSettings(code))!;
assert.equal(s.email_consent, false, "取消同意");
assert.ok(s.revoked_at, "記錄取消時間");
await saveSettings(code, { emailConsent: true });
console.log("5. 收信同意 / 取消 / 再同意 OK");

const past = new Date("2026-12-19T12:00:00Z");
const future = new Date("2026-12-01T00:00:00Z");

// ④ 12/19 第一天開格：要在真的開格之前問「該寄什麼」。
const dueDay1 = await dueEmails(code, past);
assert.ok(dueDay1.some(m => m.kind === "day_open" && m.day === 1), "12/19 應寄第一封（④）");
assert.ok(!dueDay1.some(m => m.kind === "makeup_open"), "12/19 不該有補開信");
assert.ok(!dueDay1.some(m => m.kind === "final_day"), "12/19 不該有最後一天信");
await logEmail(code, dueDay1.find(m => m.kind === "day_open" && m.day === 1)!, { status: "sent", mode: "log", to: ["smoke@example.com"] });
assert.ok(!(await dueEmails(code, past)).some(m => m.kind === "day_open" && m.day === 1), "同一封不會重寄");
console.log("5b. ④ 12/19 第一封 + 去重 OK");

assert.equal(await openDay(code, 1, true, past), "ok", "12/19 可開");
assert.equal(await openDay(code, 1, false, past), "ok", "重複開不覆蓋");
assert.equal(await openDay(code, 2, false, past), "not-open", "12/19 不能開第二天");
assert.equal(isDayOpen(1, future), false, "未到期不可開");
const p1 = await getProgress(code);
assert.equal(p1.opens[0].from_email, true, "第一次是從提醒信進來");
assert.equal(await hangDay(code, 1), true, "第一次掛樹");
assert.equal(await hangDay(code, 1), false, "重複掛樹不覆蓋日期");
console.log("6. 開格 / 掛樹 / 未到期擋下 OK");

// 12/20：第一天已開，不該再寄補開信。
const dueDay2 = await dueEmails(code, new Date("2026-12-20T10:30:00Z"));
assert.ok(!dueDay2.some(m => m.kind === "makeup_open"), "第一天已開，12/20 不寄補開");
// 12/22：前一天（第 3 天）沒開 → 補開信，但上限兩封。
const dueDay4 = await dueEmails(code, new Date("2026-12-22T10:30:00Z"));
const mk = dueDay4.find(m => m.kind === "makeup_open");
assert.ok(mk && mk.day === 3, "12/22 補開前一天");
await logEmail(code, mk!, { status: "sent", mode: "log", to: ["smoke@example.com"] });
const dueDay4b = await dueEmails(code, new Date("2026-12-22T10:30:00Z"));
assert.ok(!dueDay4b.some(m => m.kind === "makeup_open" && m.day === 3), "補開信不重寄");
console.log("8. ⑤ 補開信依前一天判斷、不重寄 OK");

// 12/25：最後一天（⑥），且未打開才寄。
const dueDay7 = await dueEmails(code, new Date("2026-12-25T10:30:00Z"));
assert.ok(dueDay7.some(m => m.kind === "final_day"), "12/25 應寄最後一天（⑥）");
assert.ok(!dueDay7.some(m => m.kind === "day_open"), "12/19–12/25 期間不再每天排 day_open");
console.log("9. ⑥ 12/25 最後一天，且不再每天排 day_open OK");

// 12/26 之後：時間窗結束，不該再有任何信。
const after = await dueEmails(code, new Date("2026-12-26T10:30:00Z"));
assert.equal(after.length, 0, "12/26 之後不再寄信");
console.log("10. 時間窗外不再寄信 OK");

// 讀回
const back = await getGift(code);
assert.equal(back!.recipient_email, WINNER);
assert.ok(back!.completed_at);
console.log("8. 讀回資料 OK:", { sender: back!.sender_email, recipient: back!.recipient_email, completed: back!.completed_at });

// 清掉這次假資料
await sql()`delete from digixmas.gifts where gift_code = ${code}`;
console.log("9. 清理測試資料 OK");
console.log("\n全部通過");
