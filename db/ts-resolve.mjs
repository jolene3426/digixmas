// Node 原生跑 TS 時補上 src/lib 內 extensionless 相對 import 的 .ts 副檔名。
// Next.js 用 bundler 解析不需要副檔名，Node ESM 需要；這個 hook 只補這個差異，不改業務檔。
import { register } from "node:module";

register("./ts-resolve-hooks.mjs", import.meta.url);
