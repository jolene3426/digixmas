# 資料庫

Neon Postgres，schema 名稱 `digixmas`（與同專案其他資料隔離）。照片與錄音走 Vercel Blob。

## 第一次設定

1. 建 Neon 專案，拿到兩條連線字串：正式與測試（Neon 每個 branch 都有一條自己的）。
2. 在 `.env.local` 加（不要提交）：

```
DATABASE_URL=postgresql://...        # 測試 / 開發用
DATABASE_URL_PROD=postgresql://...   # 只在你手動對正式環境跑 migration 時使用
AUTH_GOOGLE_ID=...
AUTH_GOOGLE_SECRET=...
AUTH_SECRET=...
RESEND_API_KEY=...
RESEND_FROM=DigiXmas <hello@yourdomain>
APP_URL=http://localhost:3000
CRON_SECRET=...
```

3. 跑 migration（`db/migrate.mjs` 會記錄已套用的檔名，重跑不會重複）：

```
DATABASE_URL=<測試連線字串> node db/migrate.mjs
DATABASE_URL=<正式連線字串> node db/migrate.mjs   # 確認測試通過後才對正式跑
```

4. 跑假資料驗證：

```
node --env-file=.env.local --experimental-strip-types db/smoke.ts
```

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

- 開發與測試一律用 Neon 的測試 branch 或獨立專案，不指向正式。
- `.env.local` 只放測試連線字串；正式連線字串只設在 Vercel 專案的環境變數，本機不落地。
- 對正式跑 migration 是手動動作，不在程式啟動時自動跑。
