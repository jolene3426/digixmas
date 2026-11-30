# DigiXmas handoff checklist / 交接進度清單

Branch / 分支：`handoff/engineer-20261201`  
Repo：https://github.com/jolene3426/digixmas

## Workflow / 工作方式

1. One feature or fix = one small pull request targeting `handoff/engineer-20261201`.  
   一個功能或修正 = 一個小 PR，目標分支一律是 `handoff/engineer-20261201`。
2. Never self-merge, never push to `main`, and never commit secrets, `.env`, or OAuth files.  
   不要自己合併，不要推送到 `main`，不要提交密碼、`.env` 或 OAuth 檔。
3. Before opening a PR, check off the item below and add a 2-line summary: what changed, and what tests passed.  
   開 PR 前請勾選對應項目，並補兩行說明：改了什麼、通過了哪些測試。
4. Jolene reviews and merges. Melody / Codex only opens the PR.  
   由 Jolene 審核並合併。Melody / Codex 只負責開 PR。

## 1. Completed / 已完成

- [x] Handoff branch pushed / 交接分支已推上 GitHub（`handoff/engineer-20261201`）
- [x] Merge `af35e39` receiver localization + raise language button z-index to 70 (above legal modal)  
      已合併收件頁多語系修正，並把語言鈕層級調到 70（高過條款彈窗 60）

## 2. Code PRs / 程式 PR

- [ ] PR 1: Fix unsubscribe link millisecond/microsecond bug + unify reminder send time to Taiwan time (`Asia/Taipei`) 18:30  
      修正取消訂閱連結（同意時間毫秒／微秒對不上）並把提醒信改為台灣時間 18:30 起寄
- [ ] PR 2: Update in-app Privacy Policy text to include Feb 1, 2027 deletion of all data except email (kept until the user requests deletion)  
      更新站內隱私權政策：2027 年 2 月 1 日刪除 email 以外所有資料；email 保留到使用者要求刪除
- [ ] PR 3+: Frontend visual updates & Studio Chinese translations (Arrange / December 2026 / Shuffle / Preview / Step artwork / Who's there? — after the frontend layout settles)  
      前端視覺更新，以及工作台中文翻譯（Arrange、December 2026、Shuffle、Preview、Step artwork、Who's there？——等版面穩定後再做）

## 3. Infra & pre-launch QA before 12/11 / 上線前（12/11 前）

- [ ] Cloudflare Workers Free Cron Trigger (`*/10 * * * *` → `GET /api/cron/reminders/scheduled`) + set `REMINDER_SCHEDULE_SECRET` in Cloudflare and Vercel Production (enter the value in each service’s settings UI; never paste it into chat)  
      設定 Cloudflare 免費 Cron，每 10 分鐘呼叫排程接口；同一把密鑰分別在 Cloudflare 與 Vercel Production 的設定頁輸入，不要貼到聊天
- [ ] Plan/schedule Feb 1, 2027 `media-retention` and `media-cleanup` endpoints  
      規劃 2027 年 2 月 1 日觸發媒體保留與清理接口
- [ ] Read-only check of production Neon migration history + isolated real Google / Neon / Blob / Resend test send (after Jolene approves)  
      只讀核對正式 Neon 遷移紀錄，並在 Jolene 同意後用隔離環境做真 Google／Neon／Blob／Resend 試寄
- [ ] Real iPhone & Android device QA  
      iPhone 與 Android 真機驗收
