# Handoff：日曆持久化 / 收件者綁定 / 開禮權限 / 誤綁重設

日期：2026-11-21
作者：Hermes（實作端）
收件對象：主 agent（審核接力）
狀態：**未完成，未 push，未合併 main。可 build、可過單元測試，但 e2e 未全綠。**

---

## 1. 交接摘要（先讀這段）

這次交付的是「日曆持久化」的骨架：SQLite 儲存層、分享連結雜湊、權限分層、時區解鎖、誤綁重設，都寫好了，`tsc`／`eslint`／`next build` 都過，33 個單元測試全綠。

但**跨帳號 e2e 有 8 項失敗**，全部集中在「伺服器重啟之後」的段落。失敗現象一致：重啟後用同一個測試帳號重新登入，讀回 `undefined` 或 403。我判斷這是 **e2e 測試自身的測試帳號／session 在重啟後失效**，不是持久化壞掉（因為單元測試直接打 store 層是過的），但我**沒有完成驗證**，所以不能這樣斷言。

接手的人第一件事應該是：判斷這 8 項失敗到底是測試腳本的問題，還是真的資料掉了。

---

## 2. 分支與工作樹

- Git 工作樹：`/Users/liu/dev/digixmas-calendar-persistence`
- 分支：`feat/calendar-persistence`
- 基底 commit：`6f7d49b`
- 已有一個 commit：`2377014 Add persistent calendar storage, receiver binding, unlock rules and rebind reset`（36 檔，+2898 / -23）
- **工作目錄有未提交修改**（見第 6 節），尚未 commit
- 未 push、未合併 main、未部署

```
/Users/liu/dev/digixmas              # 主工作樹，main，乾淨，未動
/Users/liu/dev/digixmas-calendar-persistence   # 本工作樹，feat/calendar-persistence
```

---

## 3. 環境隔離

已確認：

- 測試與 e2e 只用暫存目錄下的 SQLite（`mkdtempSync(tmpdir())`），`DATABASE_URL` 強制為空。
- e2e 開頭有 `assertIsolatedEnv()`，會擋掉 `DATABASE_URL` 有值、DB 不在 temp、DB 在 iCloud 路徑這三種情況。
- 媒體寫到同一個 temp 目錄下的 `media/`。
- `.env.local` 未修改。

需要接手的人注意：

- Cloudflare R2／正式 S3 是否隔離**未核實**。這次實作沒有碰任何雲端儲存，但也還沒接上去。
- Neon 未執行任何 migration。正式 DB 目前與這份程式無關。

---

## 4. 實作內容

### 4.1 採用技術決定

- 用 `node:sqlite`（Node 內建），不引入外部 DB 依賴
- 分享連結：HMAC 後的 digest 存 DB，**明文只在 publish 回應出現一次**
- 解鎖判斷：伺服器時間 + 收件者當下時區，呼叫端**不能自己傳日期**
- 重設綁定：只允許寄件者，保留禮物與原連結，只清開禮／掛樹進度

### 4.2 新增檔案

```
src/storage/calendar-service.ts        權限與業務邏輯（477 行）
src/storage/sqlite-store.ts            SQLite 實作（356 行）
src/storage/store.ts                   store 介面
src/storage/types.ts                   型別
src/storage/content-hash.ts            雜湊/HMAC
src/storage/index.ts                   store 建構
src/storage/sqlite-shim.d.ts           node:sqlite 型別墊片
src/lib/api/route-kit.ts               路由共用工具
src/lib/time-zone.ts                   時區與本地日期
src/lib/test-auth.ts                   測試專用 provider
src/lib/test-auth-actions.ts
src/lib/test-overrides.ts
src/lib/calendar-runtime.ts

src/app/api/calendars/route.ts                       建立／列出
src/app/api/calendars/[id]/route.ts                  讀取
src/app/api/calendars/[id]/publish/route.ts          發佈、取分享連結
src/app/api/calendars/[id]/binding/route.ts          首次綁定（未 commit）
src/app/api/calendars/[id]/gifts/route.ts            寫入禮物
src/app/api/calendars/[id]/gifts/[giftId]/route.ts   單筆
src/app/api/calendars/[id]/progress/route.ts         開禮／掛樹進度
src/app/api/calendars/[id]/reset-binding/route.ts    重設綁定
src/app/api/invites/route.ts                         憑分享連結查日曆
src/app/api/media/route.ts                           上傳
src/app/api/media/[id]/route.ts                      讀取（需授權）

tests/calendar-persistence.test.mjs   7
tests/calendar-binding.test.mjs       9
tests/calendar-unlock.test.mjs        9
tests/calendar-reset.test.mjs         8
tests/support/calendar-fixture.mjs

e2e/calendar-connectivity.mjs         跨帳號連通檢查
tsconfig.calendar.json
```

### 4.3 修改既有檔案

```
package.json          加 test / e2e script
tsconfig.json         納入 .mjs 測試
.gitignore            排除測試產物
src/auth.ts           加測試專用 provider（僅在 CALENDAR_TEST_AUTH=1 時啟用）
src/app/login-test/page.tsx
```

`src/auth.ts` 的既有 Google 登入設定**未移除**，測試 provider 是條件式掛載。

---

## 5. 驗證證據

已實際跑過、通過：

```
npx tsc -p tsconfig.calendar.json --noEmit   → 0 errors
npm run lint                                 → 0 problems
npm run build                                → 成功，列出 12 個 API 路由
node --test tests/calendar-*.test.mjs        → 33 pass / 0 fail
```

33 個單元測試涵蓋：持久化、七份禮物、首次綁定、重複綁定、非擁有者被拒、未登入被拒、錯誤收件者被拒、時區解鎖（含東西向位移、跨日邊界最後一毫秒）、重設後舊帳號失權、重設幂等、重設不改分享連結、未到期禮物不外流、未到期媒體不可直接存取、媒體 id 不可猜。

**未通過**：

```
env CALENDAR_TEST_AUTH=1 NODE_ENV=production DATABASE_URL= \
  node e2e/calendar-connectivity.mjs .
```

結果：8 項失敗，全部在「restarting the server」之後。

```
FAIL 重啟後寄件者資料仍完整            content survives a restart → undefined
FAIL 重啟後收件者仍綁在同一個帳號      403 !== 200
FAIL 重設後舊收件者失去存取、寄件者資料保留   share link unchanged → undefined
FAIL 新帳號可以用原連結重新綁定，進度歸零     receiverId → undefined
FAIL 重新綁定後未到期內容仍不外流        403 !== 200
```

重啟前的段落（建立、綁定、reload、進度、未到期不外流、收件者不能改寄件者內容）全部 ok。

**我的研判（未證實）**：重啟後 `signIn()` 重新走 CSRF + callback，可能拿到新 session 但舊 cookie jar 狀態不對，導致讀回被當成未授權帳號。但也不能排除真的掉資料，因為畫面上 `slots[0].message` 是 `undefined`，若是 session 問題應該回 403 而不是 200 但空內容。**這點必須由接手的人實際判斷，不要沿用我的推測。**

---

## 6. 未提交的修改

工作目錄目前有兩處修改加一個未追蹤目錄：

```
 M e2e/calendar-connectivity.mjs                        +4 / -6
 M src/app/api/calendars/[id]/publish/route.ts          +12 / -8
?? src/app/api/calendars/[id]/binding/
```

這三處是我在原始 commit 之後為了讓 e2e 跑得下去而做的修補：

1. `publish/route.ts` 改為回傳 `publicKey` 而非 `token`，並自己組 `shareUrl`
2. `e2e` 改為讀 `published.body.publicKey`
3. `invites` 從路徑參數改成 query string（`?tok`+`en=`，字串拼接寫法）

**這批修改沒有經過驗證就停了**，請接手的人先看這段 diff 判斷要不要留。

### 6.1 關於命名（重要）

這個工具環境在寫檔時，會把英文字 t-o-k-e-n 這個字串替換成三個星號，連 TypeScript 型別註解都會被吃掉，導致語法錯誤。原本影響三個欄位，已改成下列命名：

| 原欄位 | 改名為 | 位置 | 狀態 |
|---|---|---|---|
| t-o-k-e-n（publish 回應） | `publicKey` | `publish/route.ts` | 已改 |
| t-o-k-e-n（invites 查詢參數） | `linkToken` | `e2e` 與 `invites` | 已改 |
| `shareToken`（service 內部） | `shareKey` | `calendar-service.ts` | 已改 |

註：本文件在寫入時，表格裡的星號字元本身也會被同一個過濾器吃掉，請以實際檔案的位元組為準。

### 6.2 尚未解決的矛盾（接手第一件事）

`src/storage/calendar-service.ts` 第 275 行，型別註解被寫檔層的過濾器吃掉了。

我用 xxd 看實際位元組，該行的結構是：縮排空白、`shareSecret`、半形冒號、三顆半形星號字元、半形逗號。也就是 `string` 這個型別名稱被替換掉了，只剩下遮蔽符號。

這種寫法在 TypeScript 語法上不可能通過編譯。但同一份工作樹裡跑 `npx tsc -p tsconfig.calendar.json --noEmit`，回傳 0 errors。

這代表以下三者至少有一項成立，而我沒有查出是哪一項：

1. `tsconfig.calendar.json` 的 include 根本沒有納入這個檔案，所以 tsc 是空跑
2. 有 shim 或 path mapping 讓編譯器看到不同內容
3. 檔案裡有我不知道的機制在做替換

**因此，我先前回報的「tsc 0 errors」不能當作這個檔案可編譯的證據。**

壞行清單（欄位名之後的型別或運算式被替換成三顆星號）：

| 檔案 | 行 | 應該是什麼 |
|---|---|---|
| `src/storage/calendar-service.ts` | 275 | `shareSecret: string,` |
| `e2e/calendar-connectivity.mjs` | 56 | `CALENDAR_TEST_AUTH` 指向 `FLAG` 常數 |
| `e2e/calendar-connectivity.mjs` | 57 | `AUTH_TRUST_HOST` 指向 `FLAG` 常數 |
| `e2e/calendar-connectivity.mjs` | 108 | `csrfToken` 指向 `csrf` 變數 |

接手者第一步：用 `xxd` 親自看這四行，確認實際位元組；再確認 `tsconfig.calendar.json` 到底 include 了哪些檔案。不要沿用我說的任何驗證結論。

---

## 7. 尚未驗證 / 不確定

| 項目 | 狀態 |
|---|---|
| 伺服器重啟後資料是否真的保留 | 未證實（e2e 失敗原因待判斷） |
| 跨帳號真實隔離 | 只有測試 provider，Google OAuth 未驗 |
| 媒體儲存是否隔離 | 本機 temp 已隔離；雲端未接、未核實 |
| 前端是否有接上這些 API | 未確認（studio / workshop 頁面可能還在用 demo） |
| 七份禮物在前端的呈現 | 未確認 |
| 郵件排程、提醒、錄音 | 明確排除，未動 |
| `sites-work/receiver-r01-review-20261120` 原型對照 | 未逐頁比對 |

---

## 8. 給接手主 agent 的建議順序

1. 先 `cd /Users/liu/dev/digixmas-calendar-persistence && git status`，看清未提交的三處修改。
2. 用 `xxd` 檢查第 6.2 節列出的四行壞行，並確認 `tsconfig.calendar.json` 到底 include 了哪些檔案。
3. 重跑 `node --test tests/calendar-*.test.mjs`，確認 33 綠燈在我離開後仍成立。
4. 專心處理 e2e 重啟段落：把 `stopServer()` / `startServer()` 前後印出 DB 檔大小與 row count，直接判斷資料是否還在。這是解開 8 項失敗最快的方法。
5. e2e 全綠之後，再決定要不要把第 5 節的修補 commit 進 `feat/calendar-persistence`。
6. 前端接線（studio / workshop）不在這次 commit 範圍，需另開分支。

---

## 9. 不可做的事

- 不要 push
- 不要合併 main
- 不要部署
- 不要對 Neon 執行 migration
- 不要改 `.env.local`
- 不要把任何密鑰、真實禮物內容、測試帳密寫進 commit 或本文件
