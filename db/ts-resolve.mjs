// Node 原生跑 TS 時補上 src/lib 內 extensionless 相對 import 的 .ts 副檔名。
// Next.js 用 bundler 解析不需要副檔名，Node ESM 需要；這個 hook 只補這個差異，不改業務檔。
// 另外把 `server-only` 指向 Next 內建的空實作，讓測試能載入標了 server-only 的模組。
import { register } from "node:module";

register("./testing/server-only-shim.mjs", import.meta.url);
register("./ts-resolve-hooks.mjs", import.meta.url);
