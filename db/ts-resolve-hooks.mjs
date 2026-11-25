// resolve hook：
// 1. 相對路徑且沒有副檔名時，依序試 .ts / .tsx。
// 2. Next 的 `@/*` alias 在 Node 執行時不存在，這裡對應到 <repo>/src/*。
//    （測試要直接 import route handler 與 lib，用同一份原始碼驗證，不能靠 bundler。）
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve as resolvePath } from "node:path";

// 這個檔案在 <repo>/db/ 底下，repo 根目錄是上一層。
const repoRoot = resolvePath(dirname(fileURLToPath(import.meta.url)), "..");

const withExt = (base) => {
  if (existsSync(base) && /\.[a-z]+$/i.test(base)) return base;
  for (const ext of [".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"]) {
    if (existsSync(base + ext)) return base + ext;
  }
  return null;
};

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    const found = withExt(resolvePath(repoRoot, "src", specifier.slice(2)));
    if (found) return nextResolve(pathToFileURL(found).href, context);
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
