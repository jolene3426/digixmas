# 統一資料庫送出 API：開發中合約（2026-11-24）

## 2026-11-30：活動通知同意（僅本機，尚未部署）

- `GET /api/event-consent`：回 `{consent:boolean}`，未有紀錄為 `false`。
- `PUT /api/event-consent`：僅接受 `{consent:true|false}`，回 `{consent:boolean}`；獨立於單份禮物的提醒同意，不會寄信。以登入帳號為唯一操作對象，不接受 email 欄位。
- 未登入 401 `unauthenticated`；資料庫未設定 503 `database-unavailable`；不合法欄位或格式 400 `invalid-consent`。回應不快取。
- 使用新增 migration `017_event_consents.sql`；既有 001–016 不改。本機假資料驗證，尚未在雲端套用；使用者介面、說明文案與活動通知發送尚未實作或核定。

送出成功會先提交日曆與確認信佇列，再於正式寄信條件完整且啟用時嘗試寄出確認信；寄信結果不改變已提交的送出結果。供應商呼叫逾時上限 15 秒，回應遺失時仍以同一代碼／內容重試或查詢狀態；Preview 不寄真信。此功能僅本機假供應商測試，排程與實際寄送尚未驗證。

`GET /api/cron/reminders/scheduled` 是新增的受保護排程介面，需 `Authorization: Bearer <REMINDER_SCHEDULE_SECRET>`；此密鑰與其他維護端點使用的 `CRON_SECRET` 分開。未授權 401，資料庫未設定或寄信未就緒 503，執行錯誤 503。成功回 `{status:"complete"|"continuation-required"|"busy",processed,sent?,unknown?}`。此介面以 018 保存掃描進度，無需外部持有 cursor；`continuation-required` 需要排程之後再觸發，`busy` 表示已有其他執行中。原 `/api/cron/reminders?cursor=...` 保留。尚未設定觸發器或部署；此介面本身不保證準時送達。

此文件描述本分支已實作的介面，供前後端對齊，不代表可以上線或已通過真實登入／雲端驗收。資料庫採用 `db/migrations/` 的 `digixmas` schema；`004`–`016` 僅在本機假資料測試。前端已在獨立工作樹接線並通過部分本機假資料測試，真雲端與整合部署尚未完成。

舊的 `POST /api/gift` 直接建立介面已停用，固定回 410 `{error:"endpoint-retired"}`，不得繞過登記及 finalize；此變更不刪除既有禮物，該路徑的 GET 保留。另一套日曆分支的草稿接口尚未切換。

所有下列端點使用目前登入的 Google 帳號 email 作擁有者，不以持有代碼作為權限。回應不快取；未登入為 401 `unauthenticated`，資料庫未設定為 503 `database-unavailable`。代碼為 12 個字元，限 `abcdefghijkmnpqrstuvwxyz23456789`，應以瀏覽器密碼學安全亂數生成；代碼同時是登記、送出及最終日曆的識別。不得將使用者姓名或禮物內容存入代碼或登記紀錄。

## 工作台介面

- `GET /api/profile` 回 `{name: string|null}`，以目前登入帳號讀取姓名；Google 登入及此端點會以 Google 姓名補齊缺失或誤存為 email 的 profile，保留使用者自行填寫的有效姓名。`POST /api/profile` 傳 `{name}`，以目前登入帳號儲存或更新姓名並回 `{name}`；去除首尾空白後必填、最多 80 個 Unicode 字元，不接受 email 格式，否則回 400 `invalid-name`。未登入 401、資料庫未設定 503。寄件者姓名來源及舊資料處理見 [姓名顯示規則](sender-display-name.md)。
- `GET /api/dashboard?timezone=Asia%2FTaipei` 回 `{sent,received}`：sent 每筆 `{id,status:"shared",recipientName,shareKey}`，僅列此帳號已送出日曆；received 每筆 `{id,recipientName,senderName,todayUnopened}`，僅列已永久綁定此帳號的日曆。`todayUnopened` 以伺服器時間及合法 IANA 時區計算當天是否在 12/19–25 且尚未開啟；時區無效為 400 `invalid-timezone`。清單不含未開禮物內容、他人帳號或可續編草稿。送出結果不明仍須另外查詢 submissions，不可憑工作台沒有該日曆就判定失敗。

收件介面：`POST /api/gift/recipient` 傳 `{giftCode,timezone}`，寄件人回 `action:"preview"` 且不綁定，首位其他帳號回 `"bound"`，既有收件人回 `"enter"`，已被其他帳號綁定回 403；`days` 每格提供 `day,date,unlocked,opened,openedAt,hung,hangingAt,mediaAvailable`。新開格與掛樹記錄伺服器時間，回傳 `openedAt` 與 `hangingAt`；歷史資料若只有日期，會回傳日期值，不能假設精確時分。到期格才返回 type/style/text/details。`POST /api/gift/open` 傳 `{giftCode,day,timezone,action?,fromEmail?}`；`action:"hang"` 需先開啟，否則為開格；成功回 `{ok:true}` 後可重讀 recipient。媒體用 `GET /api/gift/media/access?code=...&day=...`，不得把舊公開 URL 當私人媒體。

**寄件者與收件者隱私：** `GET /api/gift/sent` 已停用，固定回 410 `{error:"endpoint-retired"}`；寄件者無法讀取收件者的開禮／掛樹狀態、內容或私人媒體。寄件者預覽不綁定且遮蔽內容、開啟時間及掛樹狀態；媒體 access 僅授權已綁定且已到期的收件者，未授權或未到期回 404。工作台仍列出自己送出的禮物與分享連結。

**連結解析與領取：** `POST /api/invites` 傳 `{linkToken,timezone}`，以登入帳號查已送出的 12 碼分享碼或已遷移的舊連結對照，回 `{calendarId,timezone,action,accountEmail}`；accountEmail 是目前登入者自己的信箱，供確認領取帳號。`action` 為 `preview`（寄件人）、`claim`（尚未綁定的收件者）或 `enter`（已綁定的收件者）。解析只回識別與權限狀態，不綁定、不回傳禮物內容。收件頁對 `claim` 顯示「領取禮物」確認；只有使用者按下後才呼叫 `POST /api/gift/recipient`，由伺服器原子綁定第一位非寄件者。寄件人頁提供切換 Google 帳號入口；登入提示要求選擇帳號。未登入 401、空 token 400、找不到 404、已綁定其他帳號 409 `not-bound`。舊連結需要原始 HMAC 金鑰及經核對匯入的對照資料，單獨新增空的對照表不會搬遷日曆、媒體或自動恢復任何既有連結，舊資料尚未確認前不得宣稱相容。

**舊資料顯示提案，僅合成資料演練：** 舊格依原 `gift_date` 對應新版 `day` 與 `date`，內容及原格開啟／掛樹紀錄隨該日期一起搬移。若舊標題及標籤經驗證保存，可放在 `details.legacyTitle`、`details.legacyLabel`，均為字串，原值為空時是空字串；非遷移資料或尚未搬入時不保證存在。現有 recipient view 僅在該日解鎖後返回 `details`，未解鎖為 null；sender view 還要求收件人已打開。此為本機演練對齊方向，尚無正式搬移工具、真實資料或前端顯示驗收，不能視為已上線合約。

## 登記與查詢

- `POST /api/gift/submissions`：`{ "idempotencyKey": "abcdefghijk2" }`。200 回 `{idempotencyKey,status,createdAt,updatedAt,expiresAt}`，成功狀態另有 `calendarId`。同帳號重送相同代碼可取回相同登記；已被其他帳號或舊日曆使用為 404 `not-found`；格式錯誤為 400 `invalid-body`。**只有確認登記成功後才開始送出**；登記回應遺失時用同一代碼重新登記，或查同帳號清單。
- `GET /api/gift/submissions?limit=20&cursor=...`：回 `{submissions:[...],nextCursor}`。以帳號過濾未確認的紀錄，最新在前，分頁上限 50，游標不合法為 400 `invalid-cursor`。翻完所有頁面才能確認清單；新增紀錄後重新從首頁開始。
- `GET /api/gift/submissions/{code}`：回同登記狀態欄位，無權限或不存在均為 404 `not-found`。
- `PATCH /api/gift/submissions/{code}`：`{"action":"expire"}` 只會在 24 小時期限已過且尚未成功時關閉登記，回 `{idempotencyKey,status}`；未到期保持 `preparing`。`{"action":"acknowledge"}` 僅接受 `succeeded`、`failed`，回 `{acknowledged:true}`，使其從待確認清單隱藏，不刪記錄；準備中回 409 `not-terminal`，不存在或非本人回 404。

### 處理無法使用的媒體

`PATCH /api/gift/submissions/{code}` 的 `{"action":"close"}` 由帳號本人請求永久封閉本次登記，與同 ID 的最終送出以資料庫鎖決定先後。回應 `failed` 且 `error:"submission-closed"` 時保證該 ID 今後不會建立日曆；只有此終態確定後可建立新 ID 修正媒體。若送出先成功則回 `succeeded`，不得重建；呼叫逾時仍屬未知，須用原 ID 查詢。不能因單次上傳錯誤或查無媒體自行更換提交 ID。

狀態 `preparing` 表示已登記但結果尚未確定，也可能正有送出請求，不能解讀成「未送出」；`succeeded` 代表資料庫已完整提交；`failed` 是伺服器確認已過期或已由本人封閉、此代碼不可再提交的終態，`error` 為 `submission-expired` 或 `submission-closed`。查詢失敗或查無紀錄不等於失敗，傳輸中的登記可能尚未抵達。登記資料與終態目前不自動刪除，以免清理後遲到請求被當成新嘗試；保留期限與清理政策尚待決定。

## 最終送出

`POST /api/gift/finalize` 傳 `{idempotencyKey,timezone,recipientName,gifts}`。`timezone` 必須是有效 IANA 時區；`gifts` 恰好七格，`id` 為 1–7、日期依序為 `2026-12-19` 至 `2026-12-25`。每格 `{id,date,content}`：

- 信：`{kind:"letter",note,signature?,paper?,theme?}`，note 必填、最多 250 字元；`paper` 可省略或為整數 0–3，省略時畫面使用 0。已儲存的舊資料可能沒有 `details.paper`，讀取時亦應使用 0。
- 照片：`{kind:"photo",image,caption?,frame?,theme?}`，`frame` 可省略或為整數 0–3，省略或舊資料沒有欄位時畫面使用 0；錄音熊：`{kind:"bear",audio,theme?}`。媒體識別碼為 16–128 個英數、底線或連字號；同一筆送出的媒體必須先標為 ready，否則回 503 `media-not-ready`。此路徑僅完成本機測試，不能接入真實內容。

信紙 `paper` 與照片 `frame` 儲存於禮物的 `details`，僅依既有權限與日期規則由 recipient 回傳。送出重試須使用相同欄位及值：省略 `paper` 與明確傳 `paper:0` 在重試識別上屬不同請求，避免改變既有已提交請求的指紋。
- 雪花：`{kind:"snow",theme?}`；薑餅：`{kind:"ginger",dough,theme?}`，dough 為 `原味` 或 `巧克力豆`。

成功回 201 `{calendarId,publicKey,shareUrl}`；同一代碼及相同正規化內容重試仍回 201，不重複建立。已成功後內容不同回 409 `idempotency-conflict`；未登記或非本人回 404；確定過期回 422 `submission-expired`，本人已封閉的登記回 422 `submission-closed`。格式錯誤回 400 `invalid-body` 與 `issues: [{giftId,field,code}]`，**此回應不封閉代碼，不能單憑它認定之前在途的請求不會成功**。未知結果時保留原代碼，先查詢、或在同一頁以相同內容重試；只有確認 failed 終態才能另行建立代碼。伺服器錯誤和斷線均是結果未知。

`shareUrl` 根據伺服器 `APP_ORIGIN` 組成 `/gift/{code}`；目前本分支尚無該正式頁，不能對使用者宣稱連結可用。需先合併對應前端並驗證舊分享連結相容。`AUTH_SECRET` 也用於內容指紋：若在重試期限內更換，成功後相同內容的重試可能回 409，查詢成功狀態仍可辨認；正式金鑰輪替方案待補。

## 媒體直傳：開發中介面

伺服器可使用明確指定的 `DIGIXMAS_PRIVATE_BLOB_TOKEN` 或 Vercel 自動配置的 `BLOB_READ_WRITE_TOKEN`；同時設定時優先使用前者。無論使用哪個，仍必須設定私人媒體主機識別及驗證該私人 store 的標記，不能因自動配置就將公開 store 視為可用。

確認登記後，在目前頁面以安全亂數建立媒體識別碼，計算檔案 SHA-256（64 位小寫十六進位），瀏覽器使用 Vercel Blob client 的 `upload`，`pathname` 為 `digixmas/{code}/{mediaId}`，`access` 為 `private`，`handleUploadUrl` 為 `/api/gift/media/upload`；`clientPayload` 為 JSON 字串 `{code,id,kind,contentType,sha256}`。`kind` 只能是 `photo` 或 `audio`，照片接受 JPEG／PNG／WebP，錄音接受 WebM／MP4／Ogg／WAV；照片最多 10 MiB；錄音暫定最多 1 MiB，伺服器解析後須有音訊且長度不超過五秒；為容許編碼填充，解析長度上限為 5.05 秒。缺失長度或格式不符會拒絕。本機已測合成 WAV 和 ffmpeg 產生的 WebM／MP4／Ogg，真機錄音與惡意格式仍待驗證。同一媒體識別碼的檔案指紋不可更改，服務端讀回私人物件並核對實際位元組及媒體類型後才標記 ready；照片須能解碼且格式與聲稱類型一致，限制 8000 萬像素與單張圖片。照片 EXIF 清理、雲端解碼效能及真機相容仍待驗證。上傳憑證只在登入帳號擁有未到期登記且私人 store 標記檢查通過時核發，限制用途、路徑、類型、大小、五分鐘期限且不可覆寫。401 表示未登入，400 資料格式錯誤，409 媒體登記不可用，503 儲存狀態不明或未設定。上傳完成通知由 SDK 驗證簽章後確認物件；未驗證的通知不可將媒體設為 ready。

`GET /api/gift/media?code=...&id=...` 以登入帳號查詢同一次送出的媒體，回 `{mediaId,status,contentType,size}`。`pending` 不代表沒有物件，可能是通知延遲或回應遺失；在頁面內保留相同媒體識別碼及原始檔案，查詢或重試同一上傳。已儲存物件在查詢時也會再次核對私人 store 和中繼資料。`ready` 才能供送出使用；404 表示此帳號目前不能查詢該媒體，**不是**在途上傳已不存在的證明。503 為狀態未知，不能自行換代碼送出。已送出或過期後，上傳狀態查詢不再提供編輯能力。

## 仍不可交付使用的項目

媒體登記、直傳、最終送出及暫存清理程式已接線，但清理排程、錄音格式真機驗證及雲端和前端驗收尚未完成，不能用於真實內容。暫存清理處理已失敗的登記及成功送出後未使用的上傳，等待至少 10 分鐘並保留識別紀錄以重掃遲到物件，期間保護已引用媒體。台灣時間 2027/2/1 00:00 起停止已送出照片及錄音的存取，另一個保留期限清理入口刪除本系統管理的已引用與暫存媒體並保留文字；實體刪除依賴後續排程及儲存服務，晚到的在途上傳需重掃。實際自動排程及舊儲存格式尚未驗證。本機只用假刪除測試，尚未啟用排程或操作 Blob。已開放的日子會顯示 `mediaAvailable`；`GET /api/gift/media/access?code=...&day=...` 只對已綁定收件人或該格已被開啟後的寄件人，且伺服器判定已解鎖的日期發放 60 秒單檔私有讀取連結；該連結在有效期內可被持有者使用，應避免記錄或轉傳。未綁定、非本人、未到期或無媒體均回 404。連結採 [Vercel 單一物件短效簽名](https://vercel.com/changelog/signed-urls-are-now-available-for-vercel-blob)，實際 10 MiB 下載尚未驗證。

必須先獨立確認 Blob store 確實是 private 且與正式資料隔離，不能只憑環境變數名稱判斷；只有完成隔離核實後才能測試 10 MiB 上傳和下載。簽發上傳憑證前會核對專用測試標記在預期的 private store，但此檢查不證明與正式資料隔離。Vercel 預設 Function 請求和回應上限為 4.5 MB；20 MiB 請求上限是有條件、可能產生額外費用的公測選項，不能假設已啟用。依 [官方限制](https://vercel.com/docs/functions/limitations) 與 [官方大請求說明](https://vercel.com/changelog/vercel-functions-now-support-request-bodies-up-to-20mib)，完整私有下載也需單獨驗證。

真實 Google 登入與兩帳號權限；資料庫多連線併發、期限競爭和隔離雲端；舊送出端點停用與前端改接；真正有效的分享頁與歷史連結；寄信同意、去重及真實寄信；手機真機驗收。舊 `/api/gift` 目前仍可非冪等送出，不應部署或當成新流程使用。不得對未確認隔離的 Neon dev 寫入。

## 提醒與取消

收件人可使用既有 `PATCH /api/gift/recipient` 提交 `{giftCode,emailConsent,timezone?,name?}`；僅已綁定收件帳號可修改。信中 `GET /api/gift/unsubscribe?token=...` 只顯示確認表單、不更動資料；使用表單 `POST /api/gift/unsubscribe`（表單欄位 `token`）才取消。簽章無效、已使用或不再對應目前同意版本回 400，服務未設定回 503；成功回 200。寄件人連結只關閉該份日曆的寄件人提醒；收件人連結只撤銷該份日曆的目前收件同意。此介面與樣式仍待前端和真實環境驗收。

排程入口 `GET /api/cron/reminders?cursor=...` 僅供攜帶排程密鑰的內部呼叫，未設定完整核定文案或未明確啟用時回 503；未登入排程密鑰回 401，游標格式錯誤回 400。成功回 `{queued,sent,unknown,nextCursor}`；排程呼叫者須追蹤分頁至 `nextCursor:null`。此功能只經本機 PGlite 與假寄信服務測試，不代表信件已寄出。沒有建立排程，也未測真實取消連結或收信。
