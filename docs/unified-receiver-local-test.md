> 此文件保留前端分支歷史測試方式；本整合分支的服務與步驟請依 [前後端整合測試](integrated-preview-local-20261128.md)。

# 統一收件介面：隔離本機驗證

前端 `feat/frontend-unified`，後端測試基準 `feat/unified-db-safety` `e086360`。測試只使用 `127.0.0.1` 的空白 PGlite、假帳號和假私人媒體；不可連接 Neon、正式 Blob 或真實帳號。正式 Google、真實媒體、手機真機及舊連結資料遷移不在本測試範圍。

1. 在後端工作樹依 `tests/local-preview/README.md` 啟動 `node scripts/local-preview.mjs 4393 2026-12-20T04:00:00Z`，確認版本與隔離條件。若後端服務已由他人啟動，保留其資料與程序，不重建或清除。
2. 在沒有 `.env.local` 且沒有正式憑證的前端工作樹，用開發伺服器只監聽 `127.0.0.1:4386`。測試不需真 Google 登入。
3. 執行 `node e2e/local-unified-proxy.mjs`。代理只監聽 `127.0.0.1:4387`，將業務 API 轉向測試後端；它不是正式程式或部署設定。
4. 在前端工作樹執行 `/Users/liu/.codex/skills/playwright/scripts/playwright_cli.sh --session dx-receiver open about:blank`，再執行同一工具 `--session dx-receiver run-code --filename e2e/unified-receiver.playwright.js`，最後關閉瀏覽器。

測試先在假服務以 alice 建立假照片、合成 WAV 與七格，確認寄件者預覽不佔收件位置；以 bob 開啟、掛樹、重整與檢查音訊解碼；檢查未到期文字遮蔽、郵件同意取消／確認／撤回；最後以 mallory 確認遭拒。該測試以 API 建立日曆，**不代表寄件頁已串接送出**；也不代表真的寄信或實際聽音。

## 寄件至收件的本機替身測試

固定版本準備後，後端同樣啟動隔離 `4393`。前端先安裝專案依賴，再執行 `./e2e/start-local-unified-ui.sh`：此命令建立新的暫存副本，不複製 `.env*`，並只在副本中把 Vercel Blob 上傳替換成後端的本機 multipart 替身。正式前端程式仍使用 `@vercel/blob/client`。接著以 Playwright CLI 開啟全新的瀏覽器 session，執行 `e2e/unified-sender-receiver-local.playwright.js`。另可執行 `node --experimental-strip-types e2e/unified-sender-media.test.mjs` 測試上傳及送出成功回應遺失後的重試。

瀏覽器測試使用合成照片、模擬麥克風與兩個假帳號。它不驗證正式 Blob 上傳握手、真實 Google、實體麥克風或舊連結遷移；測試後可停止自己啟動的服務，暫存資料保留供檢查。

## 送出狀態與舊欄位畫面

- `node --experimental-strip-types e2e/unified-legacy-display.test.mjs` 檢查欄位在指定日期的映射，以及未解鎖或未提供欄位時不顯示。
- 使用上述隔離前端服務與 Playwright CLI，執行 `e2e/unified-legacy-display.playwright.js`。此腳本攔截 API 並回傳合成資料，檢查已開啟禮物顯示舊標題與標籤、未到期格無法開啟；並非後端授權或真實遷移測試。
- 隔離後端 4393 可用時，執行 `e2e/unified-status-return.playwright.js`。模擬送出已成功但回應遺失，檢查取消返回後仍在原頁、確認返回後可在工作台看到該次狀態，且沒有重複建立或恢復草稿。Playwright CLI 可能在原生確認視窗後先回傳；以 `document.body.dataset.dxTestResult` 為 `passed` 確認腳本完成。

舊欄位和日期依後端 `7e89da1` 的本機演練提案。上線前仍須以實際來源驗證完整遷移、舊連結、媒體和帳號權限。
