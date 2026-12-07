// resolve hook：相對路徑且沒有副檔名時，依序試 .ts / .tsx。
// 另外把 Next.js 的 `@/` alias 對到 src/，讓測試能直接 import 用 `@/` 的 route。
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const base = new URL(`../src/${specifier.slice(2)}`, import.meta.url);
    for (const ext of [".ts", ".tsx"]) {
      const candidate = new URL(base.href + ext);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context);
      }
    }
    if (existsSync(fileURLToPath(base))) return nextResolve(base.href, context);
    return nextResolve(specifier, context);
  }
  if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
    for (const ext of [".ts", ".tsx"]) {
      const candidate = new URL(specifier + ext, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(specifier + ext, context);
      }
    }
  }
  return nextResolve(specifier, context);
}
