import test from "node:test";
import assert from "node:assert/strict";
import { receiverTreeCopy, treeState } from "../src/app/gift/[token]/tree-state.ts";

const zh = (chinese, _english) => chinese;
const en = (_chinese, english) => english;
const slots = hung => Array.from({length: 7}, (_, index) => ({
  date: `2026-12-${19 + index}`, progress: { openedAt: null, hangingAt: index < hung ? "hung" : null }
}));

test("future gifts use the approved copy once every available gift is hung", () => {
  const date = "2026-12-20", state = treeState(date, slots(2));
  assert.deepEqual(receiverTreeCopy(date, false, state, en), {title: "Sweeet!", subtitle: "5 more gifts until Christmas Day"});
  assert.deepEqual(receiverTreeCopy(date, false, state, zh), {title: "太棒啦！", subtitle: "記得明天也要回來"});
});

test("pending placement takes priority, then the completed tree", () => {
  for (const date of ["2026-12-25", "2026-12-26"]) {
    const state = treeState(date, slots(7));
    assert.deepEqual(receiverTreeCopy(date, true, state, en), {title: "Hang your gift!", subtitle: "Drag your gift onto the tree, or tap it to hang"});
    assert.deepEqual(receiverTreeCopy(date, true, state, zh), {title: "掛上你的禮物！", subtitle: "把禮物拖到聖誕樹上，或點一下掛上"});
    assert.deepEqual(receiverTreeCopy(date, false, state, en), {title: "Merry Christmas!", subtitle: "Cheers to making\nmore memories together"});
    assert.deepEqual(receiverTreeCopy(date, false, state, zh), {title: "聖誕快樂！", subtitle: "一起創造更多美好的回憶吧"});
    assert.equal(state.snow, true);
    const partial = treeState(date, slots(6));
    assert.equal(partial.snow, false);
    assert.deepEqual(receiverTreeCopy(date, false, partial, en), {title: "Sweet!", subtitle: "Looks like there's more to unwrap"});
    assert.deepEqual(receiverTreeCopy(date, false, partial, zh), {title: "太棒了！", subtitle: "還有其他禮物等著你拆開呢"});
  }
});


test("an eligible gift takes precedence over future gifts", () => {
  const date = "2026-12-20";
  const state = treeState(date, slots(1));
  assert.equal(receiverTreeCopy(date, false, state, en).subtitle, "Looks like there's more to unwrap");
});
