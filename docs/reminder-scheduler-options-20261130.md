# 提醒排程選項與限制（2026-11-30）

## 2026-12-06 更新

開始、補開、最後及寄件人未綁定提醒改依台灣時間 18:30 起判斷；開禮日期仍依收件人當地時區，提早到達的確認信仍立即處理。`vercel.json` 改為 UTC 10:30，但現有 cron 接口仍只掃第一批最多 100 份，不能保證大量資料稍後都會掃到；需另外建立經測試的續跑方式才可上線。不同時區的收件人可能收到提醒時，當地開禮日期尚未到達。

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

## Vercel Schedules Hobby 候選的核對（2026-11-30）

- Vercel Schedules 的路徑目標帶 `CRON_SECRET`，不會帶目前接口要求的 `REMINDER_SCHEDULE_SECRET`；不能直接接上現有接口，也不能只信任可偽造的排程標頭。路徑及私人函式目標都不自動重試，只有 Queue 目標有重試。來源：[執行方式](https://vercel.com/docs/schedules/handle-runs)。
- 建議候選是每 15 分鐘一個 Schedule 對 Queue topic，由 Queue consumer 呼叫既有游標掃描。`src/app/api/queues/reminder-scan/route.ts` 已接官方 Queue SDK，另需 `REMINDER_QUEUE_ENABLED=true` 才能運作，寄信仍受既有 production 限制。候選設定在 `docs/reminder-queue-vercel-candidate.json`，並未加到實際 `vercel.json`。`consumeReminderSchedule` 規定未完成或忙碌要求重試；資料庫失敗輸出固定事件並重試；寄送結果不明輸出固定事件供人工查核，不自動重寄該封。
- 以 15 分鐘週期及 15 分鐘 jitter 推算，若沒有失敗及積壓，某時刻恰好錯過一次掃描可能約等 30 分鐘才啟動下一次；執行、續跑、故障或額度耗盡還會更久，這不是服務保證。Hobby 每計費期整個團隊共 5,000 次 schedule runs，超過時會跳過執行；每 15 分鐘每 31 天約 2,976 次，需把其他專案、手動執行及用量一同算入。[官方限制](https://vercel.com/docs/schedules/limits)。
- 啟用前要在隔離環境實測 Vercel Queue 的私人觸發器、驗證與重送、長掃描分批、過期與配額，並配置能主動通知負責人的告警（失敗、結果不明、排程未執行／額度耗盡）；目前固定事件只有可監看紀錄，不是已啟用的通知。部署前必須讓 candidate 中的 trigger 隨 route 同時加入 `vercel.json`，以確保該 consumer 在 Vercel 不對外公開；未加入 schedule 前不得啟用 queue flag。未設定官方排程，也未在 `vercel.json` 宣告新 schedule，以免部署時自動建立。
- 官方 [本機排程說明](https://vercel.com/docs/schedules/local-development) 指出本機不套用 Hobby jitter 與團隊額度。此機目前未找到 `vercel` 命令，尚未跑官方本機 scheduler；不能以模擬測試證明平台可用性或延遲。
