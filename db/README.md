# 資料庫

Neon Postgres，schema 名稱 `digixmas`（與同專案其他資料隔離）。照片與錄音走 Vercel Blob。

## 環境變數

本機 `.env.local`（已 gitignore，不提交）只放 **Neon dev 分支**的兩條連線字串：

```
DATABASE_URL            # pooler，應用程式執行期查詢用
DATABASE_URL_UNPOOLED   # 直連（未過 pooler），migration 用
```

正式連線字串**只存在 Vercel 專案的 Production 環境變數**，本機不落地、不讀取。
變數名稱清單見 `.env.example`（只有名稱與註解，沒有值）。

## 指令

```
npm run db:migrate    # 對 dev 分支套用 db/migrations/ 下還沒跑的 SQL
npm run db:smoke      # 對 dev 分支跑假資料流程測試
```

`db/migrate.mjs` 優先讀 `DATABASE_URL_UNPOOLED`（migration 需要未過 pooler 的直連），
沒有才退回 `DATABASE_URL`；兩者都缺就報錯結束。已套用的檔名記在 `digixmas.migrations`，
重跑不會重複執行。每個檔案的 SQL 與追蹤記錄在同一個交易中提交；SQL 目前按分號分句，不適用包含字串或函式主體內分號的 migration，新增此類 migration 前須改善解析器。

執行未套用 SQL 前會檢查同編號不同檔名的歷史，以及 017／018 對應資料表是否已存在但未記錄；發現衝突立即停止，須先唯讀核對來源和內容。這只檢查已知衝突，不能證明資料庫隔離或歷史資料已相容。

## migration 規則

- 編號 SQL 放 `db/migrations/`，依檔名排序執行。
- 只往後加：新增欄位或表從 `004_` 起編號，不修改已經跑過的 `001`、`002`、`003`。
- 目標 schema 固定 `digixmas`，追蹤表固定 `digixmas.migrations`。
- 正式環境**不自動跑** migration。Preview 建置需要 `DATABASE_URL_UNPOOLED` 與已核實為獨立測試端點的 `DIGIXMAS_PREVIEW_DB_HOST` 一致，否則中止建置；光是變數相同並不能證明隔離，必須先由管理者核對該端點並確認不同於正式資料庫。正式環境只打印「正式環境不自動跑 migration」。
  若使用 Vercel Neon 整合，也可固定已核對的 `DIGIXMAS_PREVIEW_NEON_PROJECT_ID`，要求它與整合提供的 `NEON_PROJECT_ID` 一致，且 `DATABASE_URL_UNPOOLED` 主機與該整合提供的 `PGHOST_UNPOOLED` 一致。明確設定 `DIGIXMAS_PREVIEW_DB_HOST` 時仍優先按該主機檢查；缺值或不符均中止。這依賴上述變數確實來自同一個已驗證的獨立整合，必須先核對資源與環境連接，不能僅憑變數自行證明隔離。
  對正式跑 migration 一律手動。

## 資料表

| 表 | 記什麼 |
| --- | --- |
| `gifts` | 一份禮物一列：寄件人、收件人、綁定日、完成時間、國家 |
| `gift_days` | 七天各放什麼類型與素材，加 `hung_date`（第一次掛樹） |
| `gift_content` | 每天的信件文字與媒體位置，不進營運進度表 |
| `opens` | 每天第一次打開的日期、是否從提醒信進來 |
| `recipient_settings` | 時區、收信同意與同意／取消時間、收件人填的名字 |
| `email_log` | 每寄一封信一列，用來算提醒不重複 |

另有 view `digixmas.progress`，把上面幾張表攤平成 7 × (type / style / opened / from_email / hung)，在 Neon Tables 頁面直接看就是 Excel 的樣子。

## 與 Excel 的差異

- `sender_city` / `recipient_city` 不存：只記國家，避免存 IP 衍生的位置。
- `recipient_settings.notify_email` 改成 `email_consent` + `consent_at` / `revoked_at`：提醒信寄到登入的 Google 帳號，不另外填信箱，但同意與取消的狀態要看得到。
- 新增 `gift_content`、`email_log` 兩張表；`hung_date` 由獨立表併回 `gift_days`。

## 正式與測試分開

- `dev` 曾執行假資料 smoke，但 Neon 分支可能由父分支複製資料；不能僅憑名稱認定空白或隔離。寫入、清理和 migration 前須核實目標、帳號權限與資料隔離。
- 不修改或輸出 `.env.local` 及任何憑證；正式連線字串只在 Vercel Production。
- 唯一的資料庫設計在 `db/migrations/`；不要用其他分支的 `postgres-schema.sql` 那套重複設計。
