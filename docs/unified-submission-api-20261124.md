# 統一資料庫送出 API：開發中合約（2026-11-24）

此文件描述本分支已實作的介面，供前後端對齊，不代表可以上線或已通過真實登入／雲端驗收。資料庫採用 `db/migrations/` 的 `digixmas` schema；`004`、`005` 僅在本機假資料測試。現有前端尚未接線，照片、錄音和可用的分享頁面仍未完成。

所有下列端點使用目前登入的 Google 帳號 email 作擁有者，不以持有代碼作為權限。回應不快取；未登入為 401 `unauthenticated`，資料庫未設定為 503 `database-unavailable`。代碼為 12 個字元，限 `abcdefghijkmnpqrstuvwxyz23456789`，應以瀏覽器密碼學安全亂數生成；代碼同時是登記、送出及最終日曆的識別。不得將使用者姓名或禮物內容存入代碼或登記紀錄。

## 登記與查詢

- `POST /api/gift/submissions`：`{ "idempotencyKey": "abcdefghijk2" }`。200 回 `{idempotencyKey,status,createdAt,updatedAt,expiresAt}`，成功狀態另有 `calendarId`。同帳號重送相同代碼可取回相同登記；已被其他帳號或舊日曆使用為 404 `not-found`；格式錯誤為 400 `invalid-body`。**只有確認登記成功後才開始送出**；登記回應遺失時用同一代碼重新登記，或查同帳號清單。
- `GET /api/gift/submissions?limit=20&cursor=...`：回 `{submissions:[...],nextCursor}`。以帳號過濾未確認的紀錄，最新在前，分頁上限 50，游標不合法為 400 `invalid-cursor`。翻完所有頁面才能確認清單；新增紀錄後重新從首頁開始。
- `GET /api/gift/submissions/{code}`：回同登記狀態欄位，無權限或不存在均為 404 `not-found`。
- `PATCH /api/gift/submissions/{code}`：`{"action":"expire"}` 只會在 24 小時期限已過且尚未成功時關閉登記，回 `{idempotencyKey,status}`；未到期保持 `preparing`。`{"action":"acknowledge"}` 僅接受 `succeeded`、`failed`，回 `{acknowledged:true}`，使其從待確認清單隱藏，不刪記錄；準備中回 409 `not-terminal`，不存在或非本人回 404。

狀態 `preparing` 表示已登記但結果尚未確定，也可能正有送出請求，不能解讀成「未送出」；`succeeded` 代表資料庫已完整提交；`failed` 是經伺服器確認期限已過、此代碼不可再提交的終態。查詢失敗或查無紀錄不等於失敗，傳輸中的登記可能尚未抵達。登記資料與終態目前不自動刪除，以免清理後遲到請求被當成新嘗試；保留期限與清理政策尚待決定。

## 最終送出

`POST /api/gift/finalize` 傳 `{idempotencyKey,timezone,recipientName,gifts}`。`timezone` 必須是有效 IANA 時區；`gifts` 恰好七格，`id` 為 1–7、日期依序為 `2026-12-19` 至 `2026-12-25`。每格 `{id,date,content}`：

- 信：`{kind:"letter",note,signature?,theme?}`，note 必填、最多 250 字元。
- 照片：`{kind:"photo",image,caption?,frame?,theme?}`；錄音熊：`{kind:"bear",audio,theme?}`。媒體識別碼為 16–128 個英數、底線或連字號；同一筆送出的媒體必須先標為 ready，否則回 503 `media-not-ready`。此路徑僅完成本機測試，不能接入真實內容。
- 雪花：`{kind:"snow",theme?}`；薑餅：`{kind:"ginger",dough,theme?}`，dough 為 `原味` 或 `巧克力豆`。

成功回 201 `{calendarId,publicKey,shareUrl}`；同一代碼及相同正規化內容重試仍回 201，不重複建立。已成功後內容不同回 409 `idempotency-conflict`；未登記或非本人回 404；確定過期回 422 `submission-expired`。格式錯誤回 400 `invalid-body` 與 `issues: [{giftId,field,code}]`，**此回應不封閉代碼，不能單憑它認定之前在途的請求不會成功**。未知結果時保留原代碼，先查詢、或在同一頁以相同內容重試；只有確認 failed 終態才能另行建立代碼。伺服器錯誤和斷線均是結果未知。

`shareUrl` 根據伺服器 `APP_ORIGIN` 組成 `/gift/{code}`；目前本分支尚無該正式頁，不能對使用者宣稱連結可用。需先合併對應前端並驗證舊分享連結相容。`AUTH_SECRET` 也用於內容指紋：若在重試期限內更換，成功後相同內容的重試可能回 409，查詢成功狀態仍可辨認；正式金鑰輪替方案待補。

## 仍不可交付使用的項目

媒體登記、直傳、最終送出及暫存清理程式已接線，但清理排程、錄音長度驗證及雲端和前端驗收尚未完成，不能用於真實內容。清理只處理已失敗、過期超過 10 分鐘的登記，並保留識別紀錄以便重複清查遲到物件；不處理成功送出的媒體。本機只用假刪除測試，尚未啟用排程或操作 Blob。已開放的日子會顯示 `mediaAvailable`；`GET /api/gift/media/access?code=...&day=...` 只對已綁定的收件人及伺服器判定已解鎖的日期發放 60 秒單檔私有讀取連結；該連結在有效期內可被持有者使用，應避免記錄或轉傳。未綁定、非本人、未到期或無媒體均回 404。連結採 [Vercel 單一物件短效簽名](https://vercel.com/changelog/signed-urls-are-now-available-for-vercel-blob)，實際 10 MiB 下載尚未驗證。

必須先獨立確認 Blob store 確實是 private 且與正式資料隔離，不能只憑環境變數名稱判斷；只有完成隔離核實後才能測試 10 MiB 上傳和下載。簽發上傳憑證前會核對專用測試標記在預期的 private store，但此檢查不證明與正式資料隔離。Vercel 預設 Function 請求和回應上限為 4.5 MB；20 MiB 請求上限是有條件、可能產生額外費用的公測選項，不能假設已啟用。依 [官方限制](https://vercel.com/docs/functions/limitations) 與 [官方大請求說明](https://vercel.com/changelog/vercel-functions-now-support-request-bodies-up-to-20mib)，完整私有下載也需單獨驗證。

真實 Google 登入與兩帳號權限；資料庫多連線併發、期限競爭和隔離雲端；舊送出端點停用與前端改接；真正有效的分享頁與歷史連結；寄信同意、去重及真實寄信；手機真機驗收。舊 `/api/gift` 目前仍可非冪等送出，不應部署或當成新流程使用。不得對未確認隔離的 Neon dev 寫入。
