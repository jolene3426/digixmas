// Local fake services only; replace EXPECTED_ENV for each environment case.
async page => {
 const mode='EXPECTED_ENV';
 await page.setViewportSize({width:390,height:844});
 await page.request.post('http://127.0.0.1:4510/api/test/login',{data:{user:'alice'}});
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'假帳號'}}));
 // The recipient page resolves the link through /api/invites before loading the calendar.
 await page.route('**/api/invites',r=>r.fulfill({json:{action:'enter',calendarId:'abcdefghijk2',timezone:'Asia/Taipei'}}));
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:{sent:[{id:'abcdefghijk2',status:'shared',recipientName:'假收件人',shareKey:'abcdefghijk2'}],received:[]}}));
 await page.route('**/api/gift/submissions?**',r=>r.fulfill({json:{submissions:[],nextCursor:null}}));
 await page.route('**/api/invites',r=>r.fulfill({json:{action:'enter',calendarId:'abcdefghijk2'}}));
 await page.route('**/api/gift/recipient',r=>r.fulfill({json:{action:'enter',recipientName:'假收件人',days:[{day:1,date:'2026-12-19',type:null,unlocked:false,text:null,details:null,mediaAvailable:false,openedAt:null,hangingAt:null}],settings:{email_consent:false}}}));
 await page.goto('http://127.0.0.1:4510/studio');
 await page.getByText('假收件人',{exact:true}).waitFor();
 const expected=mode==='production'?'已送出的禮物可在這裡查看。':mode==='preview'?'隔離測試站：已送出的資料會儲存在測試雲端。':'已送出的資料會儲存在目前的測試環境。';
 await page.getByText(expected,{exact:true}).waitFor();
 if(mode==='production' && await page.getByText(/測試環境|假資料|測試雲端/).count()) throw Error('Production dashboard has test wording');
 await page.getByRole('button',{name:'查看分享連結'}).click();
 await page.getByText(mode==='production'?'將連結分享給收件人。':mode==='preview'?'這是隔離測試站的連結，已送出的資料儲存在測試雲端。請勿使用私人資料。':'這是測試環境的連結，已送出的資料儲存在目前的測試環境。請勿使用私人資料。',{exact:true}).waitFor();
 if(mode==='production' && await page.getByText(/測試|假資料/).count()) throw Error('Production share has test wording');
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 await page.getByText(mode==='production'?'Share this link with the recipient.':mode==='preview'?'This link belongs to the isolated test site; submitted data is stored in the test cloud. Do not use personal data.':'This is a test environment link; submitted data is stored in the current test environment. Do not use personal data.',{exact:true}).waitFor();
 await page.goto('http://127.0.0.1:4510/received/abcdefghijk2');
 // English was chosen on the dashboard; the choice persists across navigation.
 await page.getByRole('heading',{name:'A gift for 假收件人'}).waitFor();
 const testBanner=await page.getByText(mode==='preview'?'Isolated preview · Use sample data only':'Local test · Use sample data only').count();
 if(mode==='production' && await page.getByText(/test|sample data|測試|假資料/i).count()) throw Error('Production recipient has test wording');
 if((mode==='production' && testBanner)||(mode!=='production' && !testBanner)) throw Error('Incorrect recipient environment banner');
 return `PASS ${mode}: dashboard, share, language, recipient`;
}
