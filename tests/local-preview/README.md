# 隔離本機 API 預覽

僅供假資料及前端接線；不是雲端預覽、真 Google 登入或真 Vercel Blob。啟動 `node scripts/local-preview.mjs 4391 2026-12-20T04:00:00Z`，指令從目前 **已提交的 HEAD** 複製到新臨時資料夾，使用該副本的空白 PGlite 及本機假媒體。只監聽 `127.0.0.1`，啟動程序使用環境變數白名單和假密鑰，不讀 `.env.local` 或連接雲端。Ctrl-C 停止後暫存副本保留供檢查；再次啟動建立另一份空資料。

`POST /api/test/login` 的 JSON `{ "user": "alice" }`、`bob` 或 `mallory` 建立假 session cookie。不得在此環境輸入真實資料。後端業務資料 API 使用實際工作樹的端點及資料庫邏輯，日期在複本中固定為啟動參數；資料庫到期判斷仍使用本機實際伺服器時鐘。假媒體代替 Vercel Blob：`POST /api/gift/media/upload` 是本機專用 multipart，欄位 `code,id,kind,sha256,file`，供測試接線而非正式上傳合約；`GET /api/gift/media/access` 回本機 `/api/test/blob`，仍檢查帳號及解鎖，但不是正式簽名連結。其他端點依 `docs/unified-submission-api-20261124.md`。

啟動後在另一個終端執行 `node tests/local-preview/smoke.mjs 4391` 與 `node tests/local-preview/media-smoke.mjs 4391`，分別檢查假帳號送收及合成照片／錄音。本機測試只保證程式在這種模擬條件下的結果，正式 Google、Neon、Blob、真瀏覽器、真手機及真網路中斷仍須另行驗證。因目前分支未有正式 `/gift/{code}` 頁面，完整畫面流程須由前端工作樹接入；舊分享連結與舊 schema 尚未證實相容。

跨日測試請啟動專用的隔離服務，使用啟動輸出中的 `Test clock file` 路徑執行 `node tests/local-preview/day-transition.mjs 4391 <時鐘檔路徑>`。測試會短暫改動該服務的模擬時鐘並恢復，因此不要與其他測試共用同一個服務；它不改電腦時鐘或正式程式。資料庫自身的時間仍採用實際本機時間。
