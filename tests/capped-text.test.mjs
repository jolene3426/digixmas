import assert from "node:assert/strict";
import { test } from "node:test";
import { capTextEdit } from "../src/app/studio/use-capped-text.ts";

test("insertion at the cap preserves the untouched text and caret", () => {
  assert.deepEqual(capTextEdit("abcX", "ZabcX", 1, 4), { value: "abcX", caret: 0 });
});

test("an oversized replacement preserves the suffix and accepts only the available room", () => {
  assert.deepEqual(capTextEdit("abcd", "aXYZd", 4, 4), { value: "aXYd", caret: 3 });
});

test("emoji and committed Traditional Chinese text count as code points", () => {
  assert.deepEqual(capTextEdit("甲😀乙", "甲😀測試乙", 5, 4), { value: "甲😀測乙", caret: 4 });
});

test("legacy text is preserved, cannot grow, and can be shortened", () => {
  assert.deepEqual(capTextEdit("abcde", "abcdef", 6, 4), { value: "abcde", caret: 5 });
  assert.deepEqual(capTextEdit("abcde", "bcde", 0, 4), { value: "bcde", caret: 0 });
});
