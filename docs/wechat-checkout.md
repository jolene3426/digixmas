# DigiXmas 微信內登入與 ¥9.90 解鎖

這是中國大陸直連商戶的微信內網頁流程。兩個開關預設關閉。Google 與 Polar 照原設定運作。微信與 Google 是分開的帳號，禮物、額度與付款不會互轉。要回看原有禮物，請用原本的登入方式。

## 開通前

1. 確認營運主體與數位日曆類目能通過微信審核。需有具網頁授權權限的已認證服務號。微信支付另需已核准 JSAPI 的普通商戶號，並和該服務號 AppID 綁定。個人錢包並未取得這些權限。勿將個人靜態碼貼到網站代替商戶結帳。
2. 確認 HTTPS 網域、適用的備案要求、微信內可達性和資料處理安排。先審核中英文條款與隱私政策，包含帳號分離、OpenID、付款紀錄、資料存放、寄信差異和退款方式。此 PR 未更新或發布法律文件。
3. 取得授權後先在隔離環境套用 028，確認資料庫版本和備份。它增加微信下單及退款表，並讓原有訂單表只對指定微信商品接受 CNY 990 分。額度、打包及退款共用原有訂單與日曆綁定邏輯。不得因本文件直接變更正式庫。
4. 只有個人身分時，阿里雲的「短信认证」可供個人實名帳號申請使用預設簽名及模板。這可另做手機登入，無法替代商戶資格或取得 JSAPI 所需的 OpenID，本次不收集手機號碼。

## 伺服器設定

所有值只在受控的伺服器環境管理。請勿將值放進聊天、Git 或前端環境變數。

- 既有 APP_ORIGIN 設為網站 HTTPS origin。沿用 AUTH_SECRET、資料庫和 Google 設定。設定 WECHAT_APP_ID、WECHAT_APP_SECRET，將網站主機加入公眾號網頁授權域名。回跳路徑為 /api/wechat/callback。確認後才設定 WECHAT_LOGIN_ENABLED=true。
- 使用微信支付公鑰模式。商戶端需要 WECHAT_MCH_ID、WECHAT_MCH_SERIAL、WECHAT_MCH_PRIVATE_KEY。驗證平台簽名需要 WECHAT_PUBLIC_KEY_ID、WECHAT_PUBLIC_KEY，通知解密需要 32 位元組 WECHAT_API_V3_KEY。PEM 可使用換行或文字 `\n`。不混用平台證書模式。
- 設定涵蓋 /studio 的 JSAPI 支付授權目錄。建單時指定本站 /api/webhook/wechat。退款由商戶端核准與發起，申請退款時把 notify_url 指向同一 HTTPS 路徑。本程式只處理成功通知。不可假設商戶後台手動退款一定會通知本站，需先驗證實際投遞，未投遞的退款必須另行對帳。
- 核准後才打開 BILLING_ENABLED=true 和 WECHAT_PAY_ENABLED=true。前者也是既有 Polar 總開關。微信支付還需要微信登入開關和完整設定。停止接單時只關 WECHAT_PAY_ENABLED，保留驗簽解密所需設定和回調，讓在途支付及退款仍可入帳。
- 不記錄原始請求、授權碼、Cookie、上游 URL 或通知本文。確認平台端日誌也已遮蔽。OpenID 放在加密會話，資料庫使用按 AppID 區分的雜湊帳號。切換 AppID 會改變帳號，不能直接更換。

## 驗收與限制

- 微信內從首頁、禮物或優惠連結登入。確認授權失敗可重試，領取前仍需確認帳號，換帳號無法取走別人的禮物。微信帳號沒有信箱提醒，保留行事曆下載。對照 Google 登入及原有寄信設定。
- 免費及贈送額度用完後才顯示微信付款。取消應能重試，成功後按確認向伺服器查詢。未收到已驗簽的付款成功結果不得取得付費資格。付款或查單須核對商戶、AppID、付款人、訂單、金額、幣別及交易狀態。
- 測試重複通知、退款先到、部分退款、累積全退、再次付款及偽造通知。全退只停用綁定到該訂單的日曆。取消或超時可再次開啟付款，未完成訂單重用 15 分鐘，過期後先查單並關單。
- 上線前必須驗證微信真機、實際授權和商戶通知，尤其是退款投遞。付款可在使用者確認時主動查單，沒有背景退款補單機制，需監控通知失敗並對帳。正式站、真實帳戶或真金流測試須另行授權。

## 官方參考

- [微信 JSAPI 准入](https://pay.wechatpay.cn/doc/v3/merchant/4012062524) · [申請與綁定](https://pay.wechatpay.cn/doc/v3/merchant/4012791854) · [授權目錄](https://pay.wechatpay.cn/doc/v3/merchant/4013287088)
- [下單](https://pay.wechatpay.cn/doc/v3/merchant/4012791856) · [微信內付款](https://pay.wechatpay.cn/doc/v3/merchant/4012791857) · [查單](https://pay.wechatpay.cn/doc/v3/merchant/4012791859) · [回調](https://pay.wechatpay.cn/doc/v3/merchant/4012791861) · [退款通知](https://pay.wechatpay.cn/doc/v3/merchant/4012791865)
- [小微商戶行業限制](https://pay.wechatpay.cn/doc/v3/partner/4012165168) · [人民銀行對個人收款碼的說明](https://jrj.sh.gov.cn/jcgk-zcjd/20220922/8e044ad9973e4ec0b756380ce8e097cd.html) · [個人開發者短信認證](https://help.aliyun.com/zh/pnvs/use-cases/sms-verify-for-individual-developers)
