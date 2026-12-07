// 把 Next 內建的 server-only 標記模組指向它的空實作，讓 node --test 能直接載入。
// 只影響本機 Node 測試；Next 打包時仍用 Next 自己的別名機制。
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const shim = new URL("../../node_modules/next/dist/compiled/server-only/empty.js", import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only" && existsSync(shim)) {
    return nextResolve(pathToFileURL(shim.pathname).href, context);
  }
  return nextResolve(specifier, context);
}
