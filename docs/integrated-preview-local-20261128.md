# 前後端整合：隔離本機測試

整合來源：後端 `b37d5af`、前端選取檔案 `5c2bdf1`，再納入後端 `e06f981`、`d0888a8` 與 `640b9e2`。以後端為基準保留正式 API、Google 認證和私人媒體，未引入舊 calendar API 或前端測試登入。首頁導向 `/studio`。整合工作樹不包含正式環境設定或密鑰。

## 可重跑測試

1. 使用 `node scripts/local-preview.mjs 4491 2026-12-20T04:00:00Z` 啟動隔離副本，記下輸出的 `Copy and synthetic data`。它只監聽本機、建立新的假資料、使用假身份及假媒體。
2. 僅對上一步產生的暫存副本執行 `node e2e/install-local-upload-substitute.mjs <副本路徑>`。此替身配合本機 multipart，不修改受版本管理的正式程式；正式上傳仍使用 Vercel Blob SDK。
3. Playwright CLI 以新 session 執行 `e2e/integrated-local.playwright.js`。腳本使用 4491、假帳號和合成照片、模擬麥克風。確認 `document.body.dataset.dxTestResult` 為 `passed`；確認對話框可能使 CLI 提早回報。
4. 在另一個全新隔離服務（例如 4492）依序執行 `node tests/local-preview/smoke.mjs 4492` 和 `node tests/local-preview/media-smoke.mjs 4492`。不要與畫面測試共用資料：假帳號名字不能任意覆寫，測試會互相干擾。
5. `node --experimental-strip-types e2e/unified-legacy-display.test.mjs` 檢查舊欄位映射。畫面模擬腳本 `e2e/unified-legacy-display.playwright.js` 的埠號可在測試副本調整。

## 預覽前提

Google OAuth 使用正式 NextAuth Google provider；需隔離預覽站實際網域的 `/api/auth/callback/google` 註冊為授權回呼，並設定測試用憑證及站點來源。禁止啟用假登入或假上傳；預覽資料庫、私人 Blob 與驗證 marker 必須先由負責人證明隔離，不能沿用正式資源。寄信保持關閉。真實 OAuth、Blob 握手與 10 MiB、Neon、行事曆、手機和舊資料遷移尚未驗證。`POST /api/gift` 以 410 停用舊建立入口；舊系統及其資料並未變動。

## 合成錄音計時

用新的隔離本機服務 `node scripts/local-preview.mjs 4495 2026-12-20T04:00:00Z`，執行 `e2e/recording-timing.playwright.js`。它連續錄製三次合成振盪器訊號，分別量測錄音開始至停止的瀏覽器計時、音訊時鐘及解碼後時長。測試將少於 4.5 秒的解碼時長視為失敗，以捕捉明顯截短；這個容差是本機回歸測試門檻，不是產品規格或真機驗收標準。

一次 Chromium 無頭測試得到停止時間約 5.00 秒，三次解碼時長分別 4.74、4.98、4.98 秒；未重現獨立測試的約 1.74 秒。差異原因尚未確認。這不證明實體麥克風、iOS／Android 瀏覽器或不同負載下均可完整錄音，需真機測試並檢查實際播放內容與長度。

## 環境提示檢查

`node --experimental-strip-types e2e/environment-selection.test.mjs` 檢查正式、預覽及本機設定的選擇。本機 UI 檢查可在不含 `.env*` 的暫存副本替換假登入，分別設定 `VERCEL_ENV=production`、`preview` 與不設定，在 127.0.0.1:4510 啟動。將 `e2e/environment-copy.playwright.js` 中 `EXPECTED_ENV` 替換成相應情境，再用 Playwright CLI 執行；API 由腳本攔截並提供合成資料。這些只是本機假設定，不代表真實環境已部署或正式站可用。三種設定的畫面截圖在 `qa-runs/20261128/environment-copy/`。

## 收件頁中英文

在固定版本的隔離本機測試服務埠 4520，使用 Playwright CLI 執行 `e2e/receiver-localization.playwright.js`。測試攔截 API 回傳合成資料，檢查領取前不呼叫收件 API、領取後切換語言、鎖定狀態、分享、掛樹、失效連結及登入提示。預覽與正式模式可在暫存副本中分別模擬環境，確認預覽與本機提示不同、正式模式不顯示測試標籤；這些不是實際雲端或登入驗收。

## 收件頁其他狀態

同一個隔離本機服務可執行 `e2e/receiver-localization-states.playwright.js`，以模擬 API 檢查寄件者預覽、他人綁定、未知狀態 fail-closed、電子郵件同意及行事曆提示的英文呈現。這不會驗證實際寄信或 Google 帳號。

## 照片與錄音保存提示

本機隔離服務埠 4530 啟動後，以 Playwright CLI 執行 `e2e/media-retention-notice.playwright.js`。測試以假登入與模擬 API 檢查照片、錄音編輯頁的中英文刪除日期提示，以及信件頁不出現該提示；不驗證後端排程、儲存服務或備份的實際刪除。

## 郵件連結開格標記

固定版本的本機隔離服務啟動於 4531 後，用 Playwright CLI 執行 `e2e/email-open-marker.playwright.js`。此測試使用模擬 API 和模擬 Google 回呼，檢查 `from=email` 在開格時送出 `fromEmail: true`、其他標記及工作台路徑不帶該欄位、掛樹不帶標記，以及登入／切換帳號的回呼保留查詢字串。真實 Google、寄信、帳號權限和實際資料庫紀錄另需獨立驗證；標記不表示使用者因郵件而開禮。

## 直式分享圖與 QR

以隔離測試服務 4540 執行 `e2e/share-qr-portrait.playwright.js`，模擬已開啟禮物，檢查禮物及樹的分享預覽與下載，輸出為 1080×1920。執行 `node --experimental-strip-types --test tests/qr-encode.test.mjs` 驗證 QR 內容及編碼。實際輸出圖另以 OpenCV QRCodeDetector 解碼為 `https://digi-xmas.com`；這不是手機相機或社群平台分享測試。QR 不含私人禮物識別碼；分享圖本身直接顯示使用者選取的已開禮物或樹，畫面提供預覽。

## 寄件人查看開禮進度

以本機隔離服務 4550 執行 `e2e/sender-progress.playwright.js`，模擬工作台與 sent API，檢查已開啟禮物可查看、未開與未解鎖內容不可進入、只為選中的已授權媒體請求短效連結，以及英文和錯誤畫面。此 UI 測試以模擬 API 回應，後端的帳號、日期及媒體授權仍須獨立驗證；真 Google、真私人媒體、過期及真機未涵蓋。

## 雪球與薑餅人互動

本機隔離服務埠 4560 啟動後，執行 `e2e/gift-interactions.playwright.js`，以模擬 API／音訊檢查點擊下雪、觸發音符、三次塑形、中英文與不寫入開格／掛樹進度。畫面素材及音效為暫時占位，測試不包含真實聽音、手機／內建瀏覽器、裝置動作或最終美術驗收。
