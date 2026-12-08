// resolve hook：相對路徑且沒有副檔名時，依序試 .ts / .tsx。
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// `@/…` 是 tsconfig 的 path alias，指向 repo 根目錄的 src/。
const SRC_ROOT = new URL("../src/", import.meta.url);

/** `@/lib/db` → `<repo>/src/lib/db`,加上 Next.js 允許的副檔名補齊。 */
function aliasCandidates(specifier) {
  const relative = specifier.slice(2);
  const exact = new URL(relative, SRC_ROOT);
  const out = [exact];
  if (!/\.[a-z]+$/i.test(relative)) {
    out.push(new URL(relative + ".ts", SRC_ROOT), new URL(relative + ".tsx", SRC_ROOT));
    out.push(new URL(relative + "/index.ts", SRC_ROOT), new URL(relative + "/index.tsx", SRC_ROOT));
  }
  return out;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    for (const candidate of aliasCandidates(specifier)) {
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(candidate.href, context);
      }
    }
  }
  // 相對路徑的目錄 import：`./x` 可能實際是 `./x/index.ts`，Node ESM 不會自動找。
  if (specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) {
    const dirIndex = ["/index.ts", "/index.tsx"].map(suffix => new URL(specifier + suffix, context.parentURL));
    for (const candidate of dirIndex) {
      if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
    }
    for (const ext of [".ts", ".tsx"]) {
      const candidate = new URL(specifier + ext, context.parentURL);
      if (existsSync(fileURLToPath(candidate))) {
        return nextResolve(specifier + ext, context);
      }
    }
  }
  return nextResolve(specifier, context);
}
