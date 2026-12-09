import { useRef, useState, type ChangeEvent, type CompositionEvent } from "react";

type TextField = HTMLInputElement | HTMLTextAreaElement;

export function capTextEdit(previous: string, next: string, caret: number, limit: number) {
  const old = Array.from(previous);
  const left = Array.from(next.slice(0, caret));
  const right = Array.from(next.slice(caret));
  // Existing saved copy can be longer than the current editor limit.
  const capacity = Math.max(limit, old.length);
  if (left.length + right.length <= capacity) return { value: next, caret };

  // Match the text outside the edit so a long insertion never eats the
  // existing suffix. The caret bounds the inserted text from the right.
  let prefix = 0;
  while (prefix < left.length && prefix < old.length && left[prefix] === old[prefix]) prefix++;
  let suffix = 0;
  while (suffix < right.length && suffix < old.length - prefix
    && right[right.length - 1 - suffix] === old[old.length - 1 - suffix]) suffix++;

  const inserted = left.slice(prefix).concat(right.slice(0, right.length - suffix));
  const accepted = old.slice(0, prefix).concat(inserted.slice(0, capacity - prefix - suffix)).join("");
  return { value: accepted + old.slice(old.length - suffix).join(""), caret: accepted.length };
}

export function useCappedText(value: string, limit: number, onValue: (value: string) => void) {
  const composing = useRef(false);
  const [composition, setComposition] = useState<string | null>(null);

  function commit(field: TextField) {
    const proposed = field.value;
    const result = capTextEdit(value, proposed, field.selectionStart ?? proposed.length, limit);
    if (result.value !== proposed) {
      field.value = result.value;
      field.setSelectionRange(result.caret, result.caret);
    }
    if (result.value !== value) onValue(result.value);
  }

  return {
    value: composition ?? value,
    onChange(event: ChangeEvent<TextField>) {
      if (composing.current) setComposition(event.currentTarget.value);
      else commit(event.currentTarget);
    },
    onCompositionStart(event: CompositionEvent<TextField>) {
      composing.current = true;
      setComposition(event.currentTarget.value);
    },
    onCompositionEnd(event: CompositionEvent<TextField>) {
      composing.current = false;
      setComposition(null);
      commit(event.currentTarget);
    },
  };
}
