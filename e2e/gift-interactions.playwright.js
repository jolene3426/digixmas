async page => {
 let mutations=0;
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});
 await page.addInitScript(()=>{window.dxTones=0;window.AudioContext=class {currentTime=0;destination={};createGain(){return{gain:{value:0},connect(){}}}createOscillator(){return{frequency:{value:0},connect(){},start(){window.dxTones++},stop(){},set onended(value){this._onended=value}}}resume(){return Promise.resolve()}close(){return Promise.resolve()}}});
 await page.route('**/api/invites',r=>r.fulfill({json:{action:'enter',calendarId:'abcdefghijk2',accountEmail:'bob@example.test'}}));
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'Bob'}}));
 await page.route('**/api/gift/open',r=>{mutations++;return r.fulfill({json:{ok:true}})});
 await page.route('**/api/gift/recipient',r=>r.fulfill({json:{action:'enter',recipientName:'Bob',days:[{day:1,date:'2026-12-19',type:'snow',unlocked:true,text:null,details:{},mediaAvailable:false,openedAt:'2026-12-19',hangingAt:null},{day:2,date:'2026-12-20',type:'ginger',unlocked:true,text:null,details:{dough:'巧克力豆'},mediaAvailable:false,openedAt:'2026-12-20',hangingAt:null}],settings:{email_consent:false}}}));
 await page.goto('http://127.0.0.1:4560/gift/abcdefghijk2');await page.getByRole('button',{name:'進入禮物日曆'}).click();await page.getByRole('button',{name:'2026-12-19 已打開'}).click();
 await page.getByRole('button',{name:'點一下看下雪'}).click();if(await page.locator('.falling-snow span').count()!==12)throw Error('snow missing');
 if(await page.evaluate(()=>window.dxTones)!==3)throw Error('notes not triggered');
 await page.getByRole('button',{name:'返回日曆'}).click();await page.getByRole('button',{name:'2026-12-20 已打開'}).click();
 const ginger=page.getByRole('button',{name:'點一下塑形薑餅人'});await ginger.click();await page.getByText('點一下塑形（1 / 3）').waitFor();await ginger.click();await ginger.click();await page.getByText('薑餅人完成了！').waitFor();
 if(!await ginger.isDisabled())throw Error('ginger still editable');
 await page.getByRole('button',{name:'切換語言 / Change language'}).click();await page.getByText('Your gingerbread is ready!').waitFor();
 if(mutations)throw Error('interaction wrote progress');return 'PASS snow, notes, three-step gingerbread, English and no API mutation';
}
