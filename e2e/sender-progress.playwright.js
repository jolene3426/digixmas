async page => {
 let mediaCalls=0, denied=false;
 await page.setViewportSize({width:390,height:844});await page.request.post('http://127.0.0.1:4550/api/test/login',{data:{user:'alice'}});
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'Alice'}}));
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:{sent:[{id:'abcdefghijk2',status:'shared',recipientName:'Bob',shareKey:'abcdefghijk2'}],received:[]}}));
 await page.route('**/api/gift/submissions?**',r=>r.fulfill({json:{submissions:[],nextCursor:null}}));
 await page.route('**/api/gift/sent?**',r=>denied?r.fulfill({status:404,json:{error:'not-found'}}):r.fulfill({json:{id:'abcdefghijk2',recipientName:'Bob',days:[{day:1,date:'2026-12-19',opened:true,unlocked:true,type:'letter',text:'Opened synthetic letter',details:{signature:'A'},mediaAvailable:false},{day:2,date:'2026-12-20',opened:false,unlocked:true,type:'letter',text:'SECRET UNOPENED',details:{},mediaAvailable:true},{day:3,date:'2026-12-21',opened:true,unlocked:false,type:'letter',text:'SECRET FUTURE',details:{},mediaAvailable:true},{day:4,date:'2026-12-22',opened:true,unlocked:true,type:'photo',text:null,details:{caption:'Sample photo'},mediaAvailable:true}]}}));
 await page.route('**/api/gift/media/access?**',r=>{mediaCalls++;return r.fulfill({json:{url:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGP8z4AATEhsPBwAM9EBBzDn4UwAAAAASUVORK5CYII='}})});
 await page.goto('http://127.0.0.1:4550/studio');await page.getByRole('button',{name:'查看開禮進度'}).click();
 await page.getByRole('heading',{name:'開禮進度'}).waitFor();
 if(await page.getByText(/SECRET/).count() || mediaCalls)throw Error('unopened content visible or media requested');
 if(!await page.getByRole('button',{name:'12/20 尚未開啟'}).isDisabled() || !await page.getByRole('button',{name:'12/21 尚未開啟'}).isDisabled())throw Error('unopened or future day enabled');
 await page.getByRole('button',{name:'12/19 已開啟'}).click();await page.getByText('Opened synthetic letter').waitFor();
 await page.getByRole('button',{name:'← 返回進度'}).click();await page.getByRole('button',{name:'12/22 已開啟'}).click();
 await page.locator('img.photo-image').waitFor();if(mediaCalls!==1)throw Error('unexpected media requests '+mediaCalls);
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();await page.getByRole('heading',{name:'Gift progress'}).waitFor();
 await page.getByRole('button',{name:'← Back to workshop'}).click();denied=true;await page.getByRole('button',{name:'View gift progress'}).click();
 await page.getByText('Could not load gift progress. Please try again later.').waitFor();
 return 'PASS sender progress, hidden unopened/future, gated media, English and errors';
}
