async page => {
 await page.setViewportSize({width:390,height:844});
 await page.request.post('http://127.0.0.1:4530/api/test/login',{data:{user:'alice'}});
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'Test'}}));
 await page.route('**/api/dashboard?**',r=>r.fulfill({json:{sent:[],received:[]}}));
 await page.route('**/api/gift/submissions?**',r=>r.fulfill({json:{submissions:[],nextCursor:null}}));
 await page.goto('http://127.0.0.1:4530/studio');await page.getByRole('button',{name:'新增日曆'}).click();
 await page.getByRole('button',{name:'＋ 照片'}).click();
 await page.getByText('照片與語音預計於 2027 年 2 月 1 日刪除（台灣時間）。').waitFor();
 await page.getByRole('button',{name:'取消',exact:true}).click();
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();
 await page.getByRole('button',{name:'＋ Photo'}).click();
 await page.getByText('Photos and recordings are scheduled for deletion on February 1, 2027 (Taiwan time).').waitFor();
 await page.getByRole('button',{name:'Cancel',exact:true}).click(); await page.getByRole('button',{name:'＋ Trinket'}).click(); await page.getByRole('button',{name:'Teddy bear',exact:true}).click();
 await page.getByText('Photos and recordings are scheduled for deletion on February 1, 2027 (Taiwan time).').waitFor();
 await page.getByRole('button',{name:'Cancel',exact:true}).click(); await page.getByRole('button',{name:'＋ Letter'}).click();
 if(await page.getByText(/scheduled for deletion/).count())throw Error('notice displayed for letter');
 return 'PASS bilingual deletion notice for photo and bear';
}
