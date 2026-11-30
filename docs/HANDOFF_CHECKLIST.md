# DigiXmas handoff checklist / 交接進度清單

Branch / 分支：`handoff/engineer-20261201`  
Repo：https://github.com/jolene3426/digixmas

## Workflow / 工作方式

1. One small task = one small pull request targeting `handoff/engineer-20261201`.  
   一件小事 = 一個小 PR，目標分支一律是 `handoff/engineer-20261201`。
2. Melody does **not** edit this checklist. In the PR description, write a 2–3 line summary: what changed, and what tests passed. Jolene checks items off in this file after she reviews and merges.  
   Melody **不要**改這份清單。請在 PR 說明寫兩到三行：改了什麼、通過了哪些測試。Jolene 審核並合併後，才會在這裡打勾。
3. Never self-merge, never push to `main`, and never commit secrets, `.env`, or OAuth files.  
   不要自己合併，不要推送到 `main`，不要提交密碼、`.env` 或 OAuth 檔。
4. Tests must run with `REMINDER_EMAIL_ENABLED=false`. Never send real emails.  
   測試時務必設定 `REMINDER_EMAIL_ENABLED=false`，不要寄出真的信。

## 1. Completed / 已完成

- [x] Handoff branch pushed / 交接分支已推上 GitHub（`handoff/engineer-20261201`）
- [x] Merge `af35e39` receiver localization (language button stays at z-index 50, below the legal modal)  
      已合併收件頁多語系修正（語言鈕維持層級 50，低於條款／隱私彈窗 60；語言在首頁先選好，彈窗會顯示對應語言版本）
- [x] Cloudflare Workers Free Cron Trigger configured (test scheduled 12/6)  
      已設定 Cloudflare 免費 Cron Trigger（12/6 再實測）

## 2. Melody PRs / Melody 要開的 PR

- [ ] PR 1: Fix unsubscribe link millisecond/microsecond bug + unify reminder send time to Taiwan time (`Asia/Taipei`) 18:30  
      修正取消訂閱連結（同意時間的毫秒／微秒對不上，點了會顯示連結無效），並把提醒信改為台灣時間 18:30 起寄
- [ ] PR 2: Share image QR rule — Chinese UI keeps the QR code at the bottom; English UI removes the QR code and shows the website URL at the bottom  
      分享圖規則：中文介面底部保留 QR code；英文介面不放 QR，改在底部顯示網站網址
- [ ] PR 3: HEIC photo support (auto-convert iPhone `.heic` photos to `.jpg`)  
      支援 iPhone 原圖：上傳 `.heic` 時自動轉成 `.jpg`
- [ ] PR 4: Pre-launch countdown on the receiver page (“X days left” before Dec 19)  
      收件頁倒數：12/19 開始拆禮物前，顯示「還剩 X 天」
- [ ] PR 5: Hook Melody’s finalized receiver copy and layout (including the drawer interaction) into Next.js  
      把 Melody 定稿的收件頁文案、版面（含抽屜互動）接到 Next.js

## 3. Jolene tasks / Jolene 要做的事

- [ ] Finalize the sender frontend prototype (S01–S04, Chinese studio copy, 7-gift incomplete prompt, Dec 25 Christmas label, snowglobe shake, BGM + 3 SFX) and hook it into Next.js  
      完成寄件端原型並接回 Next.js（S01–S04、工作台中文文案、七格未完成提示、12/25 聖誕節標示、雪球搖一搖、背景音樂與三個音效）
- [ ] Review and merge each PR, then check the item off in this file  
      審核並合併每一個 PR，通過後再在本檔打勾
- [ ] Dec 6: Test the Cloudflare Cron Trigger, decide when to enable `EMAIL_MODE=live`, and plan the Feb 1, 2027 `media-retention` / `media-cleanup` schedule  
      12/6：實測 Cloudflare Cron，決定何時開啟 `EMAIL_MODE=live`，並規劃 2027 年 2 月 1 日的媒體保留／清理排程
- [ ] Real-device QA: iPhone and Android, plus IG / LINE in-app browser detection and “Open in browser”  
      真機驗收：iPhone、Android，以及 IG／LINE 內建瀏覽器偵測與「用瀏覽器開啟」
- [ ] Pre-launch (by Dec 11): merge `handoff/engineer-20261201` into `main` for the production deploy  
      上線前（12/11 前）：把 `handoff/engineer-20261201` 合併進 `main`，再正式上線

## 4. Optional / Dropped / 可選與已取消

Optional / 可選：

- `/workshop` → `/studio` redirect（舊路徑導向真正的工作台）
- Melody read-only dashboard / Melody 唯讀後台

Dropped / 已取消：

- Sender viewing recipient progress / 寄件者查看收件人進度
- In-app Privacy Policy edit for the Feb 1, 2027 deletion date / 站內隱私權政策補上 2/1 刪除說明（改在首頁先選語言，彈窗顯示對應語言版本；2/1 文案之後另處理）
- Dec 25 “open all” button / 12/25 一鍵全開按鈕
