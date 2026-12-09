// Mock responses exercise the page, not an actual migration or backend permission check.
async page => {
 await page.setViewportSize({width:390,height:844});
 const days=Array.from({length:7},(_,i)=>({day:i+1,date:`2026-12-${19+i}`,type:i===0?'letter':null,unlocked:i===0,text:i===0?'日期重排後的假信件':null,details:i===0?{legacyTitle:'舊標題七',legacyLabel:'舊標籤七',signature:'假簽名'}:null,mediaAvailable:false,openedAt:i===0?'2026-12-19':null,hangingAt:null}));
 await page.route('**/api/profile',route=>route.fulfill({json:{name:'假收件人'}}));
 await page.route('**/api/gift/recipient',route=>route.fulfill({json:{action:'enter',recipientName:'假收件人',days,settings:{email_consent:false}}}));
 await page.goto('http://127.0.0.1:4388/received/abcdefghijk2');
 await page.getByRole('button',{name:'2026-12-20 尚未解鎖'}).waitFor();
 if(await page.getByText('舊標題七').count())throw Error('title appears before opening');
 await page.getByRole('button',{name:'2026-12-19 已打開'}).click();
 await page.getByRole('heading',{name:'2026-12-19 的禮物'}).waitFor();
 await page.screenshot({path:'/tmp/digixmas-legacy-after.png'});
 await page.getByText('舊標題七',{exact:true}).waitFor();
 await page.getByText('舊標籤七',{exact:true}).waitFor();
 await page.getByText('日期重排後的假信件',{exact:true}).waitFor();
 await page.getByRole('button',{name:'返回日曆'}).click();
 await page.getByRole('button',{name:'2026-12-20 尚未解鎖'}).click();
 await page.getByText('還沒到開禮物的日期。').waitFor();
 await page.evaluate(()=>{document.body.dataset.dxLegacyResult='passed';});
 return 'PASS legacy title and label on matching date, locked day remains closed';
}
