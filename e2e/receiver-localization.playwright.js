async page => {
 let scenario='claim',requests=0;
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/invites',r=>scenario==='invalid'?r.fulfill({status:404,json:{error:'not-found'}}):scenario==='login'?r.fulfill({status:401,json:{error:'unauthenticated'}}):r.fulfill({json:{action:scenario,calendarId:'abcdefghijk2',accountEmail:'bob@example.test'}}));
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'Bob'}}));
 await page.route('**/api/gift/recipient',r=>{requests++;return r.fulfill({json:{action:'enter',recipientName:'Bob',days:[{day:1,date:'2026-12-19',type:'letter',unlocked:true,text:'Sample letter',details:{signature:'Alex'},mediaAvailable:false,openedAt:'2026-12-19',hangingAt:null},{day:2,date:'2026-12-20',type:null,unlocked:false,text:null,details:null,mediaAvailable:false,openedAt:null,hangingAt:null}],settings:{email_consent:false}}});});
 await page.goto('http://127.0.0.1:4520/gift/abcdefghijk2');
 await page.getByRole('button',{name:'領取禮物'}).waitFor();
 if(requests)throw Error('recipient was accessed before claim');
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 await page.getByText('Local test · Use sample data only').waitFor();
 await page.getByRole('button',{name:'Claim gift'}).waitFor();
 await page.getByText(/Claiming it permanently links/).waitFor();
 await page.getByRole('button',{name:'Claim gift'}).click();
 await page.getByRole('heading',{name:'A gift for Bob'}).waitFor();
 if(requests!==1)throw Error('claim did not call recipient exactly once');
 await page.getByRole('button',{name:'2026-12-20 Locked'}).click();
 await page.getByText('It is not time to open this gift yet.').waitFor();
 await page.getByRole('button',{name:'2026-12-19 Opened'}).click();
 await page.getByRole('heading',{name:'Gift for 2026-12-19'}).waitFor();
 await page.getByRole('button',{name:'Share',exact:true}).click();
 await page.getByText('Download the image to share it. It does not include the gift contents.').waitFor();
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'Go to the tree'}).click();
 await page.getByRole('heading',{name:'Hang your gift on the tree'}).waitFor();
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 await page.getByRole('heading',{name:'把禮物掛到樹上'}).waitFor();
 scenario='invalid';await page.goto('http://127.0.0.1:4520/gift/abcdefghijk2');
 await page.getByText('這個連結無法使用。').waitFor();await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 await page.getByText('This link cannot be used.').waitFor();
 scenario='login';await page.goto('http://127.0.0.1:4520/gift/abcdefghijk2');
 // English chosen on the previous page persists across navigation.
 await page.getByText('Sign in with Google. Your account is permanently linked only when you claim the gift.').waitFor();
 await page.reload();await page.getByText('Sign in with Google. Your account is permanently linked only when you claim the gift.').waitFor();
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 await page.getByText('請先使用 Google 登入。按下領取禮物後才會永久綁定帳號。').waitFor();
 return 'PASS local: claim gating, zh/en switching, persisted language, locked day, share, tree, invalid link and sign-in';
}
