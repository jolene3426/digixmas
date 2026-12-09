import test from "node:test";
import assert from "node:assert/strict";
import { calendarState, receiverDate, showTomorrowReminder } from "../src/app/gift/[token]/calendar-state.ts";

const scenarios = [
  [19, [], "tap", "countdown"], [21, [19], "tap", "catch-up"],
  [21, [19, 20, 21], "opened", "countdown"], [21, [19, 20], "tap", "countdown"],
  [21, [19, 20, 21], "opened", "countdown"], [25, [19, 20, 21, 22, 23, 24], "tap", "christmas"],
  [25, [19, 20, 21, 22, 23, 24, 25], "all", "christmas"],
  [25, [19, 22, 24], "tap", "catch-up"], [21, [19, 21], "opened", "catch-up"],
  [24, [19, 20, 21, 22, 23], "tap", "countdown"], [25, [19, 22, 24, 25], "opened", "catch-up"],
  [26, [19, 22, 25], "remaining", "blank"], [26, [19, 20, 21, 22, 23, 24, 25], "all", "blank"],
];

test("V15 calendar states and countdown are derived from dates and persisted opens", () => {
  for (const [day, opened, subtitle, supporting] of scenarios) {
    const slots = Array.from({ length: 7 }, (_, index) => ({
      date: `2026-12-${19 + index}`,
      progress: { openedAt: opened.includes(19 + index) ? "2026-12-25T00:00:00Z" : null },
    }));
    assert.deepEqual(calendarState(`2026-12-${day}`, slots), {
      afterChristmas: day > 25, daysRemaining: Math.max(0, 25 - day), subtitle, supporting,
    });
  }
});

test('tree message mentions tomorrow only from December 19 through 24', () => {
  for (const date of ['2026-12-19', '2026-12-24']) assert.equal(showTomorrowReminder(date), true);
  for (const date of ['2026-12-18', '2026-12-25', '2026-12-26']) assert.equal(showTomorrowReminder(date), false);
});

test("receiver date uses the calendar timezone at midnight", () => {
  const now = new Date("2026-12-18T16:01:00Z");
  assert.equal(receiverDate("Asia/Taipei", now), "2026-12-19");
  assert.equal(receiverDate("America/Los_Angeles", now), "2026-12-18");
});
