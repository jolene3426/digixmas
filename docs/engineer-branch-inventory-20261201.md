# 分支與工作樹盤點（2026-12-01）

交接程式基準：`2c5d113`。只比較本地 refs；未 fetch，不能代表遠端最新狀態。

「待比對」不代表未整合：cherry-pick、改寫或逐檔移植不一定有相同 commit。勿整支合併；先核對功能與衝突。

| 本地分支 | HEAD | 交接基準之外的提交數（非功能差異） | 處理 |
|---|---|---:|---|
| `codex/mobile-studio-layout` | `a924192` | 1 | 待逐項比對 |
| `feat/backend-db-contract` | `6e6cae1` | 16 | 待逐項比對 |
| `feat/calendar-persistence` | `d53a1ae` | 2 | 待逐項比對 |
| `feat/database` | `583bb20` | 6 | 舊郵件實作；004/005 與現行遷移衝突，禁止整包套用 |
| `feat/frontend-unified` | `5c2bdf1` | 11 | 待逐項比對 |
| `feat/gift-interactions` | `0daaa17` | 1 | 待逐項比對 |
| `feat/sender-open-progress` | `26949e5` | 1 | 使用者已取消此功能，不要恢復 |
| `feat/share-images` | `a718d79` | 7 | 另有未追蹤分享圖實作，與現行真實畫面分享不同，勿覆蓋 |
| `feat/unified-db-safety` | `6b41092` | 6 | 待逐項比對 |
| `feat/v14-s01-s04` | `7732d93` | 1 | 待逐項比對 |
| `feature/receiver-animation` | `59239bc` | 1 | 待逐項比對 |
| `feature/s03-s04-ui` | `91d6a6c` | 1 | 待逐項比對 |
| `feature/voice-mobile` | `532819f` | 1 | 待逐項比對 |
| `fix/calendar-handoff` | `a718d79` | 7 | 待逐項比對 |
| `fix/email-open-marker` | `071af79` | 1 | 待逐項比對 |
| `fix/environment-copy` | `2fd7736` | 1 | 待逐項比對 |
| `fix/hermes-media-cleanup` | `4409dcb` | 1 | 待逐項比對 |
| `fix/media-retention-notice` | `8c322c5` | 1 | 待逐項比對 |
| `fix/receiver-localization` | `af35e39` | 2 | af35e39 收件頁修正需逐項核對及整合測試 |
| `fix/share-qr-portrait` | `8aa2c23` | 1 | 待逐項比對 |
| `handoff/engineer-20261201` | `2c5d113` | 0 | 基準 |
| `integration/frontend-backend-preview` | `2c5d113` | 0 | 基準 |
| `main` | `6f7d49b` | 0 | 基準已包含 |
| `review/calendar-reminder-audit` | `3f0944f` | 1 | 待逐項比對 |
| `test/media-upload-permissions` | `4777e64` | 0 | 基準已包含 |

## 工作樹與未提交成果

原工作樹均保持原狀；以下為盤點時狀態，檔案可能持續變化。未追蹤內容未自動納入交接提交。

### `/Users/liu/dev/digixmas`
- `.gitignore` 有未提交修改；8 個 `assets/` 素材有暫存刪除。不得將刪除自動納入整合。
- `git status --short --untracked-files=all` 共 9 筆。

### `/Users/liu/dev/digixmas-preview-integration`
- 未追蹤：3 份驗收文件、5 份測試腳本、`.playwright-cli/` 測試輸出；保留原處，先檢查是否含私人資料再分享。
- `git status --short --untracked-files=all` 共 51 筆。

### `/Users/liu/dev/digixmas-receiver-localization`
- 未追蹤測試輸出／截圖或測試結果；保留原處，不視為程式提交。
- `git status --short --untracked-files=all` 共 27 筆。

### `/Users/liu/dev/digixmas-share-images`
- 未追蹤分享圖片原型、測試、文件與截圖；設計假設和整合版不同，先人工比對。
- `git status --short --untracked-files=all` 共 23 筆。

### `/Users/liu/dev/digixmas-v14-frontend`
- 未追蹤測試輸出／截圖或測試結果；保留原處，不視為程式提交。
- `git status --short --untracked-files=all` 共 12 筆。

## 遠端參照（本地快照）

origin/main 6f7d49b；origin/feat/database 583bb20。這些是本機現有 remote-tracking refs，未連線更新；交接基準尚未 push。
