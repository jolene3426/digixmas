async page => {
 let mode='preview',calls=0;
 await page.route('**/api/invites',r=>mode==='blocked'?r.fulfill({status:409,json:{error:'not-bound'}}):r.fulfill({json:{calendarId:'abcdefghijk2',...(mode==='missing'?{}:{action:mode})}}));
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'Bob'}}));
 await page.route('**/api/gift/recipient',r=>{calls++;return r.fulfill({json:{action:'enter',recipientName:'Bob',days:[{day:1,date:'2026-12-19',type:null,unlocked:false,text:null,details:null,mediaAvailable:false,openedAt:null,hangingAt:null}],settings:{email_consent:false}}})});
 await page.goto('http://127.0.0.1:4520/gift/abcdefghijk2');
 await page.getByText('這是寄件者帳號。請切換到收件者的 Google 帳號，再領取禮物。').waitFor();
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 await page.getByText('This is the sender’s account. Switch to the recipient’s Google account to claim the gift.').waitFor();
 // English persists across the following navigations.
 mode='blocked';await page.goto('http://127.0.0.1:4520/gift/abcdefghijk2');
 await page.getByText('Oh no! This gift is linked to another account. Sign in with the original Google account.').waitFor();
 mode='missing';await page.goto('http://127.0.0.1:4520/gift/abcdefghijk2');
 await page.getByText('We cannot confirm the account status right now. Please try again later.').waitFor();
 if(calls)throw Error('preview, blocked or unknown action called recipient');
 mode='enter';await page.goto('http://127.0.0.1:4520/gift/abcdefghijk2');
 await page.getByRole('button',{name:'Open gift calendar'}).click();
 await page.getByText('Email reminders',{exact:true}).waitFor();await page.getByRole('button',{name:'切換語言 / Change language'}).click();await page.getByText('電子郵件提醒',{exact:true}).waitFor();await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 await page.getByRole('checkbox',{name:'Email reminders'}).click();
 await page.getByRole('heading',{name:'Email reminders'}).waitFor();
 await page.getByText('Your choice is saved, but no email will be sent yet.').waitFor();
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await page.getByRole('checkbox',{name:'Show calendar reminder options'}).click();
 await page.getByRole('heading',{name:'Calendar reminders'}).waitFor();
 await page.getByRole('button',{name:'Add to Apple Calendar'}).waitFor();
 return 'PASS preview, blocked, unknown action, consent and calendar translations';
}
