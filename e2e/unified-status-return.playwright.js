// Local-only: run with isolated e086360 backend, frontend dev server, and fake accounts.
async page => {
 await page.setViewportSize({width:390,height:844});
 const bobName=`假收件人${Date.now().toString().slice(-6)}`;
 const payloads=[];let dropped=false;
 await page.request.post('http://127.0.0.1:4393/api/test/login',{data:{user:'alice'}});
 await page.request.post('http://127.0.0.1:4393/api/profile',{data:{name:'Alice 測試'}});
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/api/profile'||url.pathname==='/api/dashboard'||url.pathname==='/api/invites'||url.pathname.startsWith('/api/gift/')||url.pathname.startsWith('/api/test/')) {
   const headers={...req.headers(),host:'127.0.0.1:4393'};
   if(url.pathname==='/api/gift/finalize')payloads.push(JSON.parse(req.postData()||'{}'));
   const response=await route.fetch({url:`http://127.0.0.1:4393${url.pathname}${url.search}`,headers});
   if(url.pathname==='/api/gift/finalize'&&!dropped&&response.status()===201){dropped=true;await route.abort('failed');return;}
   await route.fulfill({response});
  } else await route.continue();
 });
 await page.request.post('http://127.0.0.1:4388/api/test/login',{data:{user:'alice'}});
 await page.goto('http://127.0.0.1:4388/');
 const name=page.getByLabel('你的名字');
 if(await name.isVisible()){await name.fill('Alice 測試');await page.getByRole('button',{name:'儲存名字'}).click();}
 await page.getByRole('button',{name:'新增日曆'}).click();
 for(let i=0;i<7;i++){await page.getByRole('button',{name:'＋ 信件'}).click();await page.getByLabel('信件內容（最多 250 字元）').fill(`假信件 ${i+1}`);await page.getByRole('button',{name:'預覽信件'}).click();await page.getByRole('button',{name:'完成',exact:true}).click();}
 await page.getByRole('button',{name:'下一步：調整送禮順序'}).click();
 await page.getByRole('button',{name:'預覽日曆與聖誕樹'}).click();
 await page.getByLabel('收件人名字（必填）').fill(bobName);
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'確認送出'}).click();
 await page.getByText('送出結果尚未確認。請重試，或在工作台查看送出狀態。').waitFor();
 if(!dropped||payloads.length!==1)throw Error('did not simulate lost success response');
 page.once('dialog',dialog=>dialog.dismiss());
 await page.getByRole('button',{name:'返回工作台查看狀態'}).click();
 await page.getByText('送出結果尚未確認。請重試，或在工作台查看送出狀態。').waitFor();
 page.once('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'返回工作台查看狀態'}).click();
 await page.getByText(bobName,{exact:true}).waitFor();
 const id=payloads[0].idempotencyKey;
 await page.getByText(id,{exact:false}).waitFor();
 const dashboard=await page.evaluate(async()=>await (await fetch('/api/dashboard?timezone=Asia%2FTaipei')).json());
 if(dashboard.sent.filter(item=>item.id===id).length!==1)throw Error('duplicate or missing calendar');
 await page.getByRole('button',{name:'新增日曆'}).click();
 await page.getByText('0 / 7').waitFor();
 await page.evaluate(()=>{document.body.dataset.dxTestResult='passed';});
 return 'PASS unknown result, cancel and confirm leave, status visible, one calendar, no draft';
}
