# 部署說明：`REMINDER_COPY_JSON` 文案設定

提醒信的內文不寫死在程式裡，而是由環境變數 `REMINDER_COPY_JSON` 提供。程式只負責把文案套進信件版型、填變數、組出 HTML 與純文字。

## 基本形狀

```json
{
  "sender_unbound": { "subject": "...", "heading": "...", "body": "...", "openLabel": "...", "unsubscribeLabel": "..." },
  "start":   { "zh": { ... }, "en": { ... } },
  "catchup": { "zh": { ... }, "en": { ... } },
  "final":   { "zh": { ... }, "en": { ... } }
}
```

每一封（`sender_unbound`、`start`、`catchup`、`final`）可以寫成兩種形式：

1. **單一模板**：直接放 `subject`／`heading`／`body`／`openLabel`／`unsubscribeLabel` 五個欄位，中英文共用同一份。
2. **分語言**：寫成 `{ "zh": {五個欄位}, "en": {五個欄位} }`，收件人就會收到自己語言的版本。

收件人確認信（`recipient_confirm`）不走這個 JSON，文案寫在程式碼裡。

## 可用變數

`body`、`subject`、`heading`、`openLabel` 都可以用這些變數，送出前會被代換成真實內容：

| 變數 | 會變成 |
|---|---|
| `{recipient}` | 收件人名字 |
| `{sender}` | 寄件人名字 |
| `{N}` | 這次宣布的日曆第幾天 |
| `{X}` | 之前還有幾份沒拆 |

**變數絕對不能留在信裡。** 只要送出前發現任何一個沒被填掉的 `{...}`，程式會直接丟錯、不寄出這封信（寧可不寄，也不要寄出寫著 `{recipient}` 的信）。

`{N}` 有一個自動改寫規則：如果同時漏開好幾份（`{X}` 大於 1），`第 {N} 天` 會自動改成 `有 {X} 份`（英文是 `Day {N}` → `{X}`），避免信裡寫「第 3 天」但其實漏了兩天。撰寫文案時照寫 `第 {N} 天`／`Day {N}` 即可。

## ⚠️ `{cta}` 版位標記（重要）

`body` 裡可以放一個 `{cta}`，它**不是變數，是版位標記**，用來指定「按鈕要插在正文的哪一句之後」。

- 寫在段落中間 → 按鈕就出現在那兩段之間（第 02 封「開始提醒」的按鈕就必須插在文中，不能全部塞在最後）。
- **不寫 → 按鈕自動掉到正文最後面。** 不會報錯，但版面就不是設計稿的樣子。
- 只能放一個，也只能單獨佔一行。
- 純文字版本共用同一個順序，不需要另外處理。

撰寫時機：每一封想要按鈕在特定位置的，都要在 `body` 對應的行加 `{cta}`。

## 寫文案的格式規則

- 正文用換行分段。以 `- ` 開頭的行會被當成項目列。
- 長句在逗號處斷行、**不留句尾標點**。
- 短句（例如 `subject` 主旨）**保留標點**（！。都可）。
- 署名固定由程式加上 `Digi Xmas Team`，不要寫在 JSON 裡。

## 換文案的步驟

1. 改 `REMINDER_COPY_JSON`（本機放在 `.env.local`，正式站放在部署平台的環境變數）。
2. 本機驗證：`node --experimental-strip-types --import ./db/ts-resolve.mjs --test tests/reminder-copy.test.mjs`
3. 想先看長相：跑 `docs/reminder-copy-sample.json` 的預覽腳本，確認版面與變數都對。
4. 任何一個 `{...}` 沒被填掉，部署後那封信會被整個擋下不寄（log 會有 `Unknown reminder kind` 或 leftover placeholder 錯誤），所以上線前務必先跑測試。

## 範例

完整範例見 `docs/reminder-copy-sample.json`，那份是目前可直接使用的四封信（中英各一）。
