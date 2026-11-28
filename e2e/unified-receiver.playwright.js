// Local-only: requires isolated test backend, front-end dev server, and e2e/local-unified-proxy.mjs.
async page => {
 await page.setViewportSize({width:390,height:844});
 await page.goto("http://127.0.0.1:4387/");
 const code=await page.evaluate(async()=>{
  const post=async(path,body)=>{const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw Error(`${path} ${r.status} ${JSON.stringify(j)}`);return j;};
  await post('/api/test/login',{user:'alice'});
  const alphabet='abcdefghijkmnpqrstuvwxyz23456789', random=crypto.getRandomValues(new Uint8Array(12));
  const code=Array.from(random,x=>alphabet[x%alphabet.length]).join('');
  await post('/api/gift/submissions',{idempotencyKey:code});
  const cv=document.createElement('canvas');cv.width=4;cv.height=4;cv.getContext('2d').fillRect(0,0,4,4);
  const photo=await new Promise(resolve=>cv.toBlob(resolve,'image/png'));
  const audio=new Uint8Array(8044),v=new DataView(audio.buffer), put=(offset,text)=>[...text].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)));
  put(0,'RIFF');v.setUint32(4,8036,true);put(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,8000,true);v.setUint16(32,1,true);v.setUint16(34,8,true);put(36,'data');v.setUint32(40,8000,true);
  async function upload(kind,blob){const id=crypto.randomUUID().replaceAll('-',''),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');const form=new FormData();form.set('code',code);form.set('id',id);form.set('kind',kind);form.set('sha256',hash);form.set('file',blob,kind);const r=await fetch('/api/gift/media/upload',{method:'POST',body:form});if(!r.ok)throw Error(`upload ${kind} ${r.status} ${await r.text()}`);return id;}
  const photoId=await upload('photo',photo), audioId=await upload('audio',new Blob([audio],{type:'audio/wav'}));
  const gifts=Array.from({length:7},(_,i)=>({id:i+1,date:`2026-12-${19+i}`,content:i===0?{kind:'photo',image:photoId}:i===1?{kind:'bear',audio:audioId}:i===2?{kind:'letter',note:'未到期的假信件'}:{kind:'snow'}}));
  await post('/api/gift/finalize',{idempotencyKey:code,timezone:'Asia/Taipei',recipientName:'Bob',gifts});
  const preview=await post('/api/gift/recipient',{giftCode:code,timezone:'Asia/Taipei'});if(preview.action!=='preview')throw Error('sender occupied receiver binding');
  await post('/api/test/login',{user:'bob'});await post('/api/profile',{name:'Bob'});return code;
 });
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.pathname==='/api/profile'||url.pathname==='/api/invites'||url.pathname.startsWith('/api/gift/')||url.pathname.startsWith('/api/test/')) {
    const headers={...req.headers(),host:'127.0.0.1:4393'};
    const response=await route.fetch({url:`http://127.0.0.1:4393${url.pathname}${url.search}`,headers});
    await route.fulfill({response});
  } else await route.continue();
 });
 await page.goto(`http://127.0.0.1:4386/gift/${code}`);
 await page.getByRole('heading',{name:'給 Bob 的禮物'}).waitFor({timeout:15000});
 const hidden=await page.evaluate(async code=>(await fetch('/api/gift/recipient',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({giftCode:code,timezone:'Asia/Taipei'})})).json(),code);
 if(hidden.days[2].unlocked || hidden.days[2].text!==null || hidden.days[2].details!==null)throw Error('future content exposed');
 await page.getByRole('button',{name:'2026-12-21 尚未解鎖'}).click();
 await page.getByText('還沒到開禮物的日期。').waitFor();
 await page.getByRole('button',{name:'2026-12-19 可開啟'}).click();
 await page.locator('img.photo-image').waitFor({state:'visible'});
 await page.waitForFunction(()=>{const e=document.querySelector('img.photo-image');return e&&e.complete&&e.naturalWidth>0});
 await page.getByRole('button',{name:'前往聖誕樹'}).click();
 await page.getByRole('button',{name:'將禮物掛到對應日期'}).click();
 await page.getByText('這份禮物已掛上聖誕樹。').waitFor();
 await page.reload();
 await page.getByRole('button',{name:'2026-12-19 已掛上'}).waitFor();
 await page.getByRole('button',{name:'2026-12-20 可開啟'}).click();
 await page.locator('audio').waitFor({state:'attached'});
 await page.waitForFunction(()=>{const a=document.querySelector('audio');return a&&a.readyState>=2&&a.loop});
 await page.getByRole('button',{name:'返回日曆'}).click();
 const consent=page.getByRole('checkbox',{name:'電子郵件提醒'});
 await consent.click();await page.getByRole('button',{name:'取消',exact:true}).click();if(await consent.isChecked())throw Error('cancel opted in');
 await consent.click();await page.getByRole('button',{name:'確認',exact:true}).click();await page.waitForFunction(()=>Boolean(document.querySelector('input[type=checkbox]:checked')));
 await page.reload();if(!await consent.isChecked())throw Error('consent not restored');
 await consent.click();await page.waitForFunction(()=>!document.querySelector('input[type=checkbox]:checked'));await page.reload();if(await consent.isChecked())throw Error('consent not revoked');
 await page.request.post('http://127.0.0.1:4393/api/test/login',{data:{user:'mallory'}});
 await page.goto(`http://127.0.0.1:4386/gift/${code}`);
 await page.getByText(/Oh no！/).waitFor();
 return 'PASS sender preview, future masking, photo, decoded audio, open, hang, reload, consent, and other-account denial';
}
