# 提醒排程選項與限制（2026-11-30）

目標：依每個收件人的 IANA 時區，在當地 17:30 之後處理合乎同意和開禮條件的提醒；寄件人未綁定提醒及行事曆提醒維持當地 18:30。送出確認另在送出成功後嘗試。未經核准的文案、現有正式金鑰、真實郵件和正式資料都不應拿來做測試。

## 共同做法與未完成

- 本機新增 `GET /api/cron/reminders/scheduled` 和 018；需獨立 `REMINDER_SCHEDULE_SECRET`，不能用能呼叫其他維護端點的 `CRON_SECRET`。此接口未部署，現有 `vercel.json` 未改，也沒有建立觸發器。實際寄信只在正式環境明確啟用且所有設定完整時才可用；Preview 不建立真寄信 provider。
- 每次執行持久保存進度，回 `continuation-required` 時應於同一輪或下次觸發再呼叫，`busy` 表示等待另一執行，`complete` 表示掃描完畢。單筆過程出錯時保持上一個游標；執行中斷後 90 秒租約到期可重新接手。每封信的資料庫認領與固定 idempotency key 防止重複；結果不明保留 `unknown`，不自動重寄。
- 目前不保證呼叫在 17:30 整、掃描在當地當日結束，或排程和資料庫中斷時不漏寄。對多份日曆的真實吞吐、併發、逾期與 24 小時外結果不明的人工核對，需要真實隔離環境與獨立複查。不得把假 provider/PGlite 結果視為雲端已驗證。
- 不要把完整邀請連結、郵件、內容或密鑰放入排程日誌。排程器只保存獨立密鑰，向服務送授權標頭；錯誤須有不含私人資料的告警與可恢復紀錄。

## 候選方案

| 選項 | 觸發與費用 | 實際取捨及需要的操作 |
| --- | --- | --- |
| Cloudflare Workers Free Cron | 每 5 或 15 分鐘一次可作候選；官方目前列免費帳號 5 個 Cron Trigger、100,000 requests/day、每次 10 ms CPU。網址及流量需以帳號實際配置確認。[Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)／[Cron 文件](https://developers.cloudflare.com/workers/configuration/cron-triggers/) | 外部 Worker 安全存放獨立密鑰，處理 `continuation-required` 並有失敗監看；需要 Cloudflare 帳號、建立 Worker 和授權設定。免費配額不等於精確時刻或可用性保證；需實測延遲、批次及恢復，也要確認測試端點的 Vercel 保護如何授權，不建立公開繞過連結。 |
| Vercel Schedules + Queues Hobby | 官方目前列最多 5,000 次執行／計費期，Hobby 最短每 15 分鐘且有 15 分鐘 jitter；每 15 分鐘約每月 2,880–2,976 次，重跑和團隊其他工作也計數。[Schedules 限制](https://vercel.com/docs/schedules/limits) | 與 Vercel 同一平台，需新增 Queue 消費者及安全續跑；限制超過後排程會跳過。15 分鐘 jitter 不保證 17:30，須核實帳號可用性、隊列和用量及可接受延遲；不得擅自建立。 |
| Vercel Pro Cron | 官方目前 Pro 起價 US$20/月，Cron 最短每分鐘且為分鐘精度；使用量及稅費另依實際情況。[Cron 限制](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing)／[價格](https://vercel.com/pricing) | 可提高觸發頻率，仍須解決 018 續跑、供應商或資料庫失敗、排程重疊與容量；分鐘精度不表示收件匣即刻到達。需要 Jolene 確認費用並自行升級，不應自動購買。 |
| GitHub Actions 排程 | 官方最短 5 分鐘，但忙碌時可能延遲或丟棄觸發；私人 repo 免費額度與權限依帳號方案。[排程語法](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onschedule)／[延遲](https://docs.github.com/en/actions/how-tos/troubleshoot-workflows) | 可作開發期備援，不宜單獨承諾準時；需 repository 的 GitHub Secrets、預設分支工作流及實際配額，且使用者目前禁止 push，不能自行設定。 |

建議先以隔離假服務比較 Cloudflare Worker 與 Vercel Schedules，量測連續觸發、續跑、重試、故障警報和容量；確認實際帳號權限、成本與可接受送達延遲後由 PM 提供具體方案。現階段不能宣稱任何方案已部署、可準時寄出或可用於正式個資。
