// 把 Next 內建的 server-only 標記模組指向它的空實作，讓 node --test 能直接載入。
// 只影響本機 Node 測試；Next 打包時仍用 Next 自己的別名機制。
//
// 另外補一個純 Node 才有的落差：next-auth 內部 import `next/server`（沒有副檔名），
// 那是 Next bundler 的解析規則，Node ESM 會直接 ERR_MODULE_NOT_FOUND。這裡把它
// 對到實際檔案 `next/server.js`。
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const shim = new URL("../../node_modules/next/dist/compiled/server-only/empty.js", import.meta.url);
const nextServer = new URL("../../node_modules/next/server.js", import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "server-only" && existsSync(shim)) {
    return nextResolve(pathToFileURL(shim.pathname).href, context);
  }
  // next-auth 內部用 `next/server`、`next/headers` 這種無副檔名子路徑，
  // 那是 Next bundler 才有的解析規則。純 Node 測試要把 `.js` 補上。
  const nextSubpath = /^next\/(server|headers|navigation|cache)$/.exec(specifier);
  if (nextSubpath) {
    const target = new URL(`../../node_modules/${specifier}.js`, import.meta.url);
    if (existsSync(target)) return nextResolve(pathToFileURL(target.pathname).href, context);
  }
  return nextResolve(specifier, context);
}
