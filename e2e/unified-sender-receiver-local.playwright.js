// Local-only: 4388 is an isolated frontend copy with the fake uploader, 4393 is the fake backend.
async page => {
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{const ctx=new AudioContext();await ctx.resume();const source=ctx.createOscillator(),dest=ctx.createMediaStreamDestination();source.connect(dest);source.start();window.__dxTestAudio={ctx,source};return dest.stream;}}});
 });
 await page.request.post('http://127.0.0.1:4393/api/test/login',{data:{user:'alice'}});
 await page.request.post('http://127.0.0.1:4393/api/profile',{data:{name:'Alice 測試'}});
 let dropped=false;const payloads=[];
 await page.route('**/api/**',async route=>{const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/api/profile'||url.pathname==='/api/dashboard'||url.pathname==='/api/invites'||url.pathname.startsWith('/api/gift/')||url.pathname.startsWith('/api/test/')){
   const response=await route.fetch({url:`http://127.0.0.1:4393${url.pathname}${url.search}`,headers:{...req.headers(),host:'127.0.0.1:4393'}});
   if(url.pathname==='/api/gift/finalize'){payloads.push(JSON.parse(req.postData()||'{}'));if(!dropped&&response.status()===201){dropped=true;return route.abort('failed');}}
   return route.fulfill({response});
  }return route.continue();
 });
 await page.request.post('http://127.0.0.1:4388/api/test/login',{data:{user:'alice'}});
 await page.goto('http://127.0.0.1:4388/');
 await page.getByRole('button',{name:'新增日曆'}).click();
 await page.getByRole('button',{name:'＋ 照片'}).click();
 await page.locator('input[type=file]').setInputFiles({name:'fake.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGP8z4AATEhsPBwAM9EBBzDn4UwAAAAASUVORK5CYII=','base64')});
 await page.getByRole('heading',{name:'裁切照片（3:4）'}).waitFor();
 await page.getByRole('button',{name:'完成',exact:true}).click();
 await page.getByRole('button',{name:'完成',exact:true}).click();
 await page.getByRole('button',{name:'＋ 小東西'}).click(); await page.getByRole('button',{name:'泰迪熊',exact:true}).click();
 await page.getByRole('button',{name:'REC'}).click();
 await page.getByRole('button',{name:'播放錄音'}).waitFor({timeout:15000});
 await page.getByRole('button',{name:'完成',exact:true}).click();
 for(let i=0;i<5;i++){await page.getByRole('button',{name:'＋ 信件'}).click();await page.getByLabel('信件內容（最多 250 字元）').fill(`假信件 ${i+1}`);await page.getByRole('button',{name:'預覽信件'}).click();await page.getByRole('button',{name:'完成',exact:true}).click();}
 await page.getByText('7 / 7').waitFor();
 await page.getByRole('button',{name:'下一步：調整送禮順序'}).click();await page.getByRole('button',{name:'預覽日曆與聖誕樹'}).click();await page.getByLabel('收件人名字（必填）').fill('Bob 假資料');
 page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'確認送出'}).click();
 await page.getByText('送出結果尚未確認。請重試，或在工作台查看送出狀態。').waitFor();
 await page.getByRole('button',{name:'重試這次送出'}).click();
 await page.getByRole('heading',{name:'你的驚喜準備好了'}).waitFor();
 if(payloads.length!==2||JSON.stringify(payloads[0])!==JSON.stringify(payloads[1]))throw Error('retry payload changed');
 const code=payloads[0].idempotencyKey;
 await page.goto(`http://127.0.0.1:4388/gift/${code}`);
 await page.getByText('這是寄件者帳號。請切換到收件者的 Google 帳號，再領取禮物。').waitFor();
 await page.getByRole('button',{name:'切換到收件者帳號領取'}).waitFor();
 await page.request.post('http://127.0.0.1:4393/api/test/login',{data:{user:'bob'}});
 await page.request.post('http://127.0.0.1:4393/api/profile',{data:{name:'Bob 測試'}});
 const invite=await page.request.post('http://127.0.0.1:4393/api/invites',{data:{linkToken:code,timezone:'Asia/Taipei'}});
 if((await invite.json()).action!=='claim')throw Error('unbound recipient should see claim before binding');
 await page.goto(`http://127.0.0.1:4388/gift/${code}`);
 await page.getByRole('button',{name:'領取禮物'}).click();
 await page.getByRole('button',{name:'2026-12-19 可開啟'}).click();
 await page.waitForFunction(()=>{const e=document.querySelector('img.photo-image');return e&&e.complete&&e.naturalWidth>0});
 await page.getByRole('button',{name:'前往聖誕樹'}).click();await page.getByRole('button',{name:'將禮物掛到對應日期'}).click();
 await page.getByText('這份禮物已掛上聖誕樹。').waitFor();await page.reload();await page.getByRole('button',{name:'進入禮物日曆'}).click();await page.getByRole('button',{name:'2026-12-19 已掛上'}).waitFor();
 await page.getByRole('button',{name:'2026-12-20 可開啟'}).click();await page.waitForFunction(()=>{const a=document.querySelector('audio');return a&&a.readyState>=2&&a.loop});
 await page.evaluate(()=>{document.body.dataset.dxTestResult='passed';});
 return 'PASS fake microphone, photo, seven gifts, lost response retry, sharing, recipient photo/audio, hang and reload';
}
