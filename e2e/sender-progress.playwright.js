// Run against the isolated local preview with synthetic accounts only.
async page => {
 let sentCalls=0;
 await page.setViewportSize({width:390,height:844});
 await page.request.post('http://127.0.0.1:4550/api/test/login',{data:{user:'alice'}});
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'Alice'}}));
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:{sent:[{id:'abcdefghijk2',status:'shared',recipientName:'Bob',shareKey:'abcdefghijk2'}],received:[{id:'abcdefghijk3',recipientName:'Alice',todayUnopened:true}]}}));
 await page.route('**/api/gift/submissions?**',r=>r.fulfill({json:{submissions:[],nextCursor:null}}));
 await page.route('**/api/gift/sent?**',r=>{sentCalls++;return r.abort()});
 await page.goto('http://127.0.0.1:4550/studio');
 await page.getByRole('button',{name:'查看分享連結'}).waitFor();
 if(await page.getByRole('button',{name:'查看開禮進度'}).count()||sentCalls)throw Error('sender progress is accessible');
 await page.getByRole('link',{name:/今天有禮物可以打開/}).waitFor();
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 if(await page.getByRole('button',{name:'View gift progress'}).count())throw Error('English sender progress is accessible');
 await page.getByRole('button',{name:'View share link'}).click();
 if(!(await page.locator('#share-url').inputValue()).endsWith('/gift/abcdefghijk2'))throw Error('share link lost');
 return 'PASS sender progress removed; recipient dashboard and share link retained';
}
