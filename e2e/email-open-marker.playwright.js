// Local mock only; verifies the request marker, not delivery or attribution.
async page => {
 await page.emulateMedia({reducedMotion:'reduce'});
 let opened=false, hung=false, loggedIn=true, inviteAction='enter', calls=[], callback='', signoutCallback='';
 await page.route('**/api/invites',r=>loggedIn?r.fulfill({json:{action:inviteAction,calendarId:'abcdefghijk2'}}):r.fulfill({status:401,json:{error:'unauthenticated'}}));
 await page.route('**/api/profile',r=>r.fulfill({json:{name:'Bob'}}));
 await page.route('**/api/gift/recipient',r=>r.fulfill({json:{action:'enter',recipientName:'Bob',days:[{day:1,date:'2026-12-19',type:'letter',unlocked:true,text:'Sample',details:{},mediaAvailable:false,openedAt:opened?'2026-12-19':null,hangingAt:hung?'2026-12-19':null}],settings:{email_consent:false}}}));
 await page.route('**/api/gift/open',r=>{const body=r.request().postDataJSON();calls.push(body);if(body.action==='open')opened=true;if(body.action==='hang')hung=true;return r.fulfill({json:{ok:true}})});
 await page.route('**/api/auth/providers',r=>r.fulfill({json:{google:{id:'google',type:'oauth',signinUrl:'http://127.0.0.1:4531/api/auth/signin/google',callbackUrl:'http://127.0.0.1:4531/api/auth/callback/google'}}}));
 await page.route('**/api/auth/csrf',r=>r.fulfill({json:{csrfToken:'fake'}}));
 await page.route('**/api/auth/signout',r=>{signoutCallback=new URLSearchParams(r.request().postData()).get('callbackUrl');return r.fulfill({json:{url:signoutCallback}})});
 await page.route('**/api/auth/signin/google?**',r=>{callback=new URLSearchParams(r.request().postData()).get('callbackUrl');return r.fulfill({json:{url:callback}})});
 const cases=[['/gift/abcdefghijk2?from=email',true],['/gift/abcdefghijk2?from=other',false],['/gift/abcdefghijk2',false],['/received/abcdefghijk2?from=email',false]];
 for(const [path,expected] of cases){
  opened=false;hung=false;calls=[];await page.goto(`http://127.0.0.1:4531${path}`);
  if(path.startsWith('/gift/')) await page.getByRole('button',{name:'進入禮物日曆'}).click();
  await page.getByRole('button',{name:'2026-12-19 可開啟'}).click();
  await page.getByRole('heading',{name:'2026-12-19 的禮物'}).waitFor();
  if(calls.length!==1 || (calls[0].fromEmail===true)!==expected)throw Error('wrong marker for '+path+': '+JSON.stringify(calls));
  await page.getByRole('button',{name:'前往聖誕樹'}).click();
  await page.getByRole('button',{name:'將禮物掛到對應日期'}).click();
  await page.getByText('這份禮物已掛上聖誕樹。').waitFor();
  if(calls.length!==2 || calls[1].action!=='hang' || 'fromEmail' in calls[1])throw Error('hang should not include marker');
 }
 inviteAction='preview';await page.goto('http://127.0.0.1:4531/gift/abcdefghijk2?from=email');
 await page.getByRole('button',{name:'切換到收件者帳號領取'}).click();
 await page.waitForTimeout(500);
 if(!signoutCallback || !signoutCallback.endsWith('/gift/abcdefghijk2?from=email'))throw Error('Account switch lost the query: '+signoutCallback);
 loggedIn=false;await page.goto('http://127.0.0.1:4531/gift/abcdefghijk2?from=email');
 await page.getByLabel('你的名字（必填）').fill('Bob');
 await page.getByRole('button',{name:'登入 Google 以領取'}).click();
 await page.waitForTimeout(500);
 if(!callback || !callback.endsWith('/gift/abcdefghijk2?from=email'))throw Error('Google callback lost the query: '+callback);
 return 'PASS marked open, other URLs, hang, Google callback and account switch';
}
