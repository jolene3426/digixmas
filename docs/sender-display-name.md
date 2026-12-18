# 寄件者姓名顯示規則

## 本次查核

基準：`main` 的 `2c7de8a`。

- 資料庫已有 `account_profiles.email`、`account_profiles.name` 和 `gifts.sender_name`，無須新增欄位或執行 migration。
- Google 登入原本僅建立 session，未將 Google 姓名保存至 profile。
- 正式 finalize 流程原本沒有寫入 `gifts.sender_name`。工作坊及領取頁依賴 profile 補名字。
- 工作坊及領取頁原本優先使用舊 `sender_name`，沒有排除 email；若沒有任何姓名，領取頁使用 `someone special`。
- 既有領取頁文案已是 `Special delivery from {name}!`。此次沿用；中英文樣式及版面不變。主設計依據為根目錄設計系統 v3.0。

## 固定資料規則

1. email 僅識別登入帳號；公開寄件者姓名不得使用 email。
2. 有效姓名須去除首尾空白，長度為 1–80 個 Unicode 字元，且不是 email 格式。
3. 使用者填寫的有效 profile 姓名優先；Google 登入、profile GET 及 finalize 會以目前已驗證 session 的 Google 姓名補齊缺失或誤存 email 的 profile，不從送禮 payload 讀取姓名。
4. 新禮物 finalize 前必須有有效 profile 姓名；否則回 422 `sender-name-required`，不寫入禮物。使用者可回工作坊儲存姓名後，以原提交代碼重試。已成功的提交仍可重試取得原結果。
5. 成功寄出時，將 profile 姓名存為 `gifts.sender_name` 快照，與 email 分開保存。之後更改 profile 不改動已寄出的姓名。
6. 工作坊收到的禮物、未領取的公開領取頁，以及 recipient API 都先用有效的禮物姓名快照，再用寄件者 profile 姓名。email、空白及無效快照不遮蔽有效 profile。
7. 舊禮物若沒有任何有效姓名，仍保留既有無姓名顯示；系統不能從 email 推測真實姓名。寄件者再次登入後可補齊 profile，原連結無須更換。

## 驗證邊界

自動化以本機 PGlite、假帳號及假 session 驗證；不查詢或修改正式資料。實際 Google OAuth、正式 Neon 及真機 Safari 未在本機測試中驗證。此 PR 不授權合併或正式部署。
