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
npm run mail:preflight # 看寄信預檢：模式、變數名稱在不在、會不會對外寄出
```

`npm run mail:preflight` 實際執行 `db/mail-preflight.ts`。它只印「名稱有沒有」，
不讀也不印任何值，也不會連資料庫或寄信。本機預設應看到 `EMAIL_MODE 生效值：log`
與 `會不會對外寄出：不會（只寫紀錄）`；若不是，先檢查 `.env.local` 有沒有被填了 `EMAIL_MODE=live`。

`db/migrate.mjs` 優先讀 `DATABASE_URL_UNPOOLED`（migration 需要未過 pooler 的直連），
沒有才退回 `DATABASE_URL`；兩者都缺就報錯結束。已套用的檔名記在 `digixmas.migrations`，
重跑不會重複執行。

## migration 規則

- 編號 SQL 放 `db/migrations/`，依檔名排序執行。
- 只往後加：新增欄位或表就開 `003_xxx.sql`，不修改已經跑過的 `001`、`002`。
- 目標 schema 固定 `digixmas`，追蹤表固定 `digixmas.migrations`。
- 正式環境**不自動跑** migration。Vercel 建置時 `db/deploy-migrate.mjs` 只在非 production
  （`VERCEL_ENV !== "production"`）才執行，正式環境只打印「正式環境不自動跑 migration」。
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

- 開發與測試一律用 Neon 的 dev 分支，不指向正式。
- `.env.local` 只有 dev 分支連線字串；正式連線字串只在 Vercel Production。
- 唯一的資料庫設計在 `db/migrations/`；不要用其他分支的 `postgres-schema.sql` 那套重複設計。
