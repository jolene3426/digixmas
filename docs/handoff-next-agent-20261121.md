# DigiXmas 接力文件（2026-11-21）

這是進行中的交接文件。請先以 `git status` 查證最新狀態，保留所有未提交與未追蹤檔案；不要直接覆蓋其他工作區。不要修改 `.env.local`、公開密鑰、推送、合併 main 或正式上線。

## 從哪裡接手

- 主要工作樹：`/Users/liu/dev/digixmas-handoff`，分支 `fix/calendar-handoff`，HEAD `2377014`。有大量未提交與未追蹤修改，這些修改就是需要保留的成果；尚未提交、push 或建立 PR。
- Hermes 工作樹：`/Users/liu/dev/digixmas-calendar-persistence`，分支 `feat/calendar-persistence`，同為 `2377014`，有自己的未提交檔案；不要覆蓋。
- 原主要工作樹：`/Users/liu/dev/digixmas`，分支 `feat/database`，HEAD `9457351`，有未追蹤資料；不要覆蓋。這是另一套 Neon 實作，不能假設和本工作樹可直接合併。
- 上一份交接：`/Users/liu/dev/digixmas/docs/handoff-calendar-persistence-20261121.md`。先讀此文件、專案 AGENTS.md、`/Users/liu/.codex/skills/ponytail/SKILL.md`、`/Users/liu/Documents/ChatGPT/Digi Xmas/專案文件/07_測試補充.md`，以及最新 PRD；本文件的較新決定優先於舊交接草案。
- 原型：以已確認的最新本機原型與 Figma 為基準；先查專案紀錄確認位置與啟動方式。Figma `https://www.figma.com/design/8qNvWltnocKAlryRIMn0Qw/DigiXmas?node-id=0-1` 本次無法透過網頁工具讀取，尚未核對其 Claim 畫面。

## 目前有什麼

- 後端在本機隔離測試已可保存七份禮物、日期、收件者名字、圖片及錄音資料，鎖定後不可再改；寄件者可重新取得同一分享連結。收件者以第一個非寄件者帳號永久綁定，寄件者預覽不佔名額，無重設／解除綁定。用目前時區及伺服器時間控制解鎖，未到期內容、可辨識標籤與媒體不回傳。開禮與掛樹是兩個動作。
- 分享連結頁 `src/app/gift/[token]/` 是早期連通畫面：會要求登入、綁定，顯示到期禮物與掛樹按鈕；另一帳號會看到 Oh no 和切換帳號入口。版面尚未對照 Figma，也不是完整原型；語言切換、樹、動畫、提醒、回訪工作台等仍待接好。
- `src/app/studio/` 已合併另一工作樹的 S03 返回、S04 提示與照片文案、錄音外觀及錯誤處理；建立測試連結現在透過 `src/app/studio/publish-test.ts` 接本機日曆與媒體 API，需登入；尚未接隔離雲端、編輯中自動保存或回訪工作台。失敗重試可能留下草稿，需處理恢復及清理；照片和語音不得當成已有正式永久保存。
- `src/lib/reminder-rules.mjs` 只負責時間與數量判斷，並未寄信或排程；未到期測試頁現在可勾選顯示 12/19 的 Apple／Google 行事曆選項；`src/app/demo-gift/[id]/calendar-reminder.tsx` 只產生邀請，提醒使用者自行確認並避免重複。以隔離測試時間檢查過勾選後可顯示兩個入口；Apple 匯出對相同日曆採用相同事件識別碼，但尚未驗證實際行事曆是否去重；Google 入口也無法保證不重複。尚未驗證真機或第一次開禮後每日提醒。
- 本機 SQLite 僅用於隔離測試，不能當作 Vercel serverless 持久資料庫。schema 目前版本 3，舊版直接拒絕而沒有自動遷移；規劃相容遷移前不得碰現有資料。分享連結由 `AUTH_SECRET` 與日曆 ID 衍生；更換此密鑰會使已產生的連結無法恢復，須設計金鑰輪替及既有資料遷移。
- 重大警告：另一工作樹 `feat/database` 的 `src/app/api/gift/recipient/route.ts` 曾檢查到會對已綁帳號回傳未到期禮物的 `text`／`mediaUrl`。重新檢查並修正與測試前不可部署或沿用該 API。
- 上次檢查時 Vercel 正式與預覽環境變數指向相同 Neon 儲存及同一公開 Blob；Neon 新增 dev 分支看似從 main 複製，不能因此斷言沒有正式資料。尚未確認真正隔離的雲端測試 DB、私有媒體、寄信環境；不要寫入不確定的資源。

## 暫時的區域網路預覽

本機暫時執行 `http://192.168.1.59:4338/studio`；僅供同一 Wi-Fi 的裝置查看假資料，服務可能在電腦休眠、程序結束或 IP 改變後失效。這不是雲端測試站；HTTP 手機瀏覽器可能不允許麥克風，真 Google 登入未驗證，沒有可靠的對外分享能力。不要輸入真實私人禮物。

## 已驗證、未驗證

- 在 `/tmp/digixmas-handoff-validation` 使用獨立相依套件與暫存資料庫，build、lint、46 項自動測試通過。`e2e/calendar-connectivity.mjs` 使用模擬帳號及假資料，通過 API 分享解析、寄件人預覽、首位綁定、其他帳號拒絕、到期限制、媒體保護、掛樹、伺服器重啟後讀回；測試照片與音訊位元組在重啟後仍可由寄件帳號讀回。
- 390 × 844 瀏覽器視窗已檢查工作台返回、七格提示、照片文案與錄音外觀；拒絕麥克風可見提示。另用瀏覽器的模擬麥克風測得五秒倒數、出現播放按鈕及啟動重錄；未確認實體麥克風或實際聽見聲音。另用假帳號在 390 × 844 畫面建立七份雪球與測試連結，切換另一個假帳號可讀到同一份；另外用假照片與模擬麥克風錄音，透過畫面裁切、上傳並建立連結，切換假收件帳號後讀到照片，音訊可開始播放且 loop 屬性為 true；尚未用實機確認聽到聲音。收件者以假帳號測過到期開禮、手動掛樹、重新整理保留、另一帳號看到 Oh no。這不是實體手機、真實 Google 登入、真實麥克風或完整逐頁驗收。
- 未完成：正式儲存和剩餘前端接線、真 Google 登入、首次姓名與回訪工作台、手機真實錄音和重錄播放、照片及錄音永久私有儲存、收件者完整畫面／樹／動畫／分享、寄信和取消訂閱、行事曆實機、部署隔離及可供手機使用的測試網址。尚未寄測試信。隱私政策只有入口，須待 PM 和 Jolene 確認。

## 最新產品決定

1. 第一個非寄件者 Google 帳號永久綁定，**不提供重設／解除綁定**；寄件人預覽不綁定；錯誤帳號看到 Claim / Oh no。回訪帳號可讀回，未到期內容不能出現在回應或媒體中。
2. 工作台上方自己製作、下方收到；只有「當天有禮物且尚未拆」的收到入口發光。首次名字與 Google 登入，回訪讀回名字。保留 250 字信件。
3. Too early 的電子郵件選項先顯示說明「我們會在可以開禮物的當天，以及忘記開禮物時的隔天用郵件提醒」，確認才保存同意及勾選，取消不勾選；可撤回，寄至登入 Google email。開始提醒為 12/19 當地 18:30；一般漏開提醒為前一天沒開、隔天當地 18:30，最多兩封；12/25 尚未開的最終提醒預留第三封，重疊不重複；開始提醒另計，最多四封。信件用語未確認的部分列草稿，不要宣稱已寄送。
4. 行事曆：開始前邀請設 12/19 當地 18:30；第一次開禮後再次邀請設定後續每天 **當地 18:30**，即使先前已加入開始提醒也要邀請；Apple／Android 真機驗證與避免重複事件。外部行事曆需要使用者確認，不可說自動加入。
5. 禮物親手掛上才佔樹上的位置，手機須有替代拖曳方式；R06 → R07 禮物平滑縮小並移動至螢幕底部 1/6。畫面盡量中軸對齊，上下各約 1/6 留白，手機放不下可縮小留白，盡量整頁顯示。

## 請下一個 Agent 直接使用的 prompt

請接手 DigiXmas，先完整閱讀本文件和其中連結的規範、最新 PRD、測試清單，再核對所有工作樹、分支及未提交修改。保留現有成果，不修改 `.env.local`，不輸出密鑰，不 push、合併 main、正式部署或使用可能包含真實資料的 DB／媒體。先確認隔離環境和費用；沒有隔離證據就只使用本機暫存假資料。

請優先：(1) 審查 `fix/calendar-handoff` 的未提交變更並修正明確問題；比對舊 SQLite 與 Neon 實作，建立真正隔離、可持久儲存的測試資料庫及私有媒體，設計可恢復的遷移和分享密鑰輪替；不可沿用有未到期資料洩漏的 API。(2) 將寄件者七份禮物、圖片、五秒錄音、排序與分享接到真正儲存，保留 Google 登入；完成收件者日曆、到期與補開、手動掛樹、工作台和 Claim / Oh no，逐頁與最新原型／Figma 比對。(3) 按本文件最新決定實作可撤回的郵件同意、寄信排程及 Apple／Google 行事曆，使用假資料並在確認寄信環境後寄測試信到 Jolene 指定的信箱。(4) 每段測試並執行 build、lint、自動測試、跨帳號資料隔離、時間邊界、重啟與手機實測；清楚區分模擬、實際測過、尚未完成。只建立明確標示測試、與正式資源隔離的手機可開啟網址，不正式上線。最後用繁體中文白話報告網址、平台與隔離、驗證證據、分支與未提交狀態、未完成事項和需 Jolene 操作的步驟。沒有必要權限、可能產生費用或產品決策未定時才詢問；不要因單一阻礙停止其他工作。

## 停止時的 Git 狀態

使用者設定的每週額度停損線 3% 已到，已停止開發。分支 `fix/calendar-handoff`，HEAD `2377014`；沒有提交、push 或 PR。下列檔案均未提交，不可丟棄：

已修改：

```text
e2e/calendar-connectivity.mjs
src/app/api/calendars/[id]/gifts/route.ts
src/app/api/calendars/[id]/publish/route.ts
src/app/api/calendars/[id]/reset-binding/route.ts
src/app/api/invites/route.ts
src/app/api/media/route.ts
src/app/demo-gift/[id]/calendar-reminder.tsx
src/app/studio/gifts.tsx
src/app/studio/studio.css
src/app/studio/studio.tsx
src/app/studio/voice-recorder.tsx
src/lib/api/route-kit.ts
src/lib/calendar-reminder.ts
src/lib/test-auth.ts
src/lib/test-overrides.ts
src/storage/calendar-service.ts
src/storage/index.ts
src/storage/sqlite-store.ts
src/storage/store.ts
src/storage/types.ts
tests/calendar-binding.test.mjs
tests/calendar-persistence.test.mjs
tests/calendar-reminder.test.mjs
tests/calendar-reset.test.mjs
tests/calendar-store.test.mjs
tests/calendar-unlock.test.mjs
tests/support/calendar-fixture.mjs
tests/support/calendar-test-store.mjs
```

未追蹤：

```text
docs/handoff-next-agent-20261121.md
src/app/api/calendars/[id]/binding/
src/app/gift/
src/app/studio/publish-test.ts
src/app/studio/voice-recorder-error.mjs
src/lib/isolated-test.ts
src/lib/reminder-rules.mjs
tests/isolated-test.test.mjs
tests/reminder-rules.test.mjs
tests/voice-recorder-error.test.mjs
```

最後一次 build、lint、46 項自動測試通過；之後只擴充了連通測試，該測試含重啟後媒體位元組檢查亦通過。請接手前再次核對最新狀態，因為其他工作樹可能由別的 Agent 同時更新。
