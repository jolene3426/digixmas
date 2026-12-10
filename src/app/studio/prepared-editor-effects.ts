"use client";

import { useEffect, useRef } from "react";
import { stopEditorEffect } from "./editor-audio";

const snow = ["sfx-snowglobe-shake"];
const dough = ["sfx-clay-1", "sfx-clay-2", "sfx-clay-3", "sfx-oven-ding"];
const reopenedDough = ["sfx-clay-1"];

export function usePreparedEditorEffects(kind: string, reopened = false) {
  const effects = useRef(new Map<string, HTMLAudioElement>());

  useEffect(() => {
    const files = kind === "snow" ? snow : kind === "ginger" ? (reopened ? reopenedDough : dough) : [];
    if (!files.length) return;

    const prepared = effects.current;
    const request = new AbortController();
    function warmEffects() {
      for (const file of files) {
        void fetch(`/audio/${file}.m4a`, { signal: request.signal, priority: "high" })
          .then(response => {
            if (!response.ok) throw new Error("Effect unavailable");
            return response.blob();
          })
          .then(blob => {
            if (request.signal.aborted) return;
            const audio = new Audio();
            audio.preload = "auto";
            audio.src = URL.createObjectURL(blob);
            audio.load();
            prepared.set(file, audio);
          })
          .catch(() => {});
      }
    }

    // Preparation is scoped to this mounted editor or reveal.
    warmEffects();
    return () => {
      request.abort();
      for (const audio of prepared.values()) {
        stopEditorEffect(audio);
        URL.revokeObjectURL(audio.src);
      }
      prepared.clear();
    };
  }, [kind, reopened]);

  return effects;
}
