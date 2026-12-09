async page => {
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 await page.route('**/api/invites',r=>r.fulfill({json:{action:'enter',calendarId:'abcdefghijk2',accountEmail:'bob@example.test'}}));
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'Bob'}}));
 await page.route('**/api/gift/recipient',r=>r.fulfill({json:{action:'enter',recipientName:'Bob',days:[{day:1,date:'2026-12-19',type:'letter',unlocked:true,text:'Synthetic letter',details:{signature:'A'},mediaAvailable:false,openedAt:'2026-12-19',hangingAt:'2026-12-19'}],settings:{email_consent:false}}}));
 await page.goto('http://127.0.0.1:4540/gift/abcdefghijk2');await page.getByRole('button',{name:'進入禮物日曆'}).click();
 await page.getByRole('button',{name:'2026-12-19 已掛上'}).click();
 await page.getByRole('button',{name:'分享',exact:true}).click();await page.getByAltText('分享圖片預覽').waitFor();
 const dims=await page.getByAltText('分享圖片預覽').evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight}));
 if(dims.width!==1080||dims.height!==1920)throw Error('Expected portrait: '+JSON.stringify(dims));
 let pending=page.waitForEvent('download');await page.getByRole('button',{name:'下載分享圖'}).click();let download=await pending;if(download.suggestedFilename()!=='digixmas-share.png')throw Error('unexpected gift download');
 await page.getByRole('button',{name:'關閉',exact:true}).click();await page.getByRole('button',{name:'前往聖誕樹'}).click();await page.getByRole('heading',{name:'把禮物掛到樹上'}).waitFor();
 await page.getByRole('button',{name:'分享',exact:true}).click();await page.getByAltText('分享圖片預覽').waitFor();
 const treeDims=await page.getByAltText('分享圖片預覽').evaluate(img=>({width:img.naturalWidth,height:img.naturalHeight}));
 if(treeDims.width!==1080||treeDims.height!==1920)throw Error('Expected portrait tree');
 pending=page.waitForEvent('download');await page.getByRole('button',{name:'下載分享圖'}).click();download=await pending;if(download.suggestedFilename()!=='digixmas-share.png')throw Error('unexpected tree download');
 return 'PASS portrait gift and tree downloads';
}
