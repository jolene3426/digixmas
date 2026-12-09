async page => {
 await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>{
  const NativeRecorder=window.MediaRecorder;
  window.MediaRecorder=class extends NativeRecorder {
   start(...args){window.dxCurrent={startWall:performance.now(),startAudio:window.dxContext.currentTime};this.addEventListener('dataavailable',e=>{window.dxCurrent.blob=e.data});return super.start(...args)}
   stop(){window.dxCurrent.stopWall=performance.now();window.dxCurrent.stopAudio=window.dxContext.currentTime;return super.stop()}
  };
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{const ctx=new AudioContext();await ctx.resume();const source=ctx.createOscillator(),dest=ctx.createMediaStreamDestination();source.connect(dest);source.start();window.dxContext=ctx;window.dxSource=source;return dest.stream;}}});
 });
 await page.request.post('http://127.0.0.1:4495/api/test/login',{data:{user:'alice'}});
 await page.request.post('http://127.0.0.1:4495/api/profile',{data:{name:'Timing Test'}});
 await page.goto('http://127.0.0.1:4495/studio');
 await page.getByRole('button',{name:'新增日曆'}).click();
 await page.getByRole('button',{name:'＋ 小東西'}).click(); await page.getByRole('button',{name:'泰迪熊',exact:true}).click();
 const results=[];
 for(let i=0;i<3;i++){
  await page.getByRole('button',{name:i===0?'REC':'重新錄音'}).click();
  await page.getByRole('button',{name:'播放錄音'}).waitFor({timeout:15000});
  results.push(await page.evaluate(async()=>{
   const r=window.dxCurrent, blob=r.blob;
   const ctx=new AudioContext();const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());await ctx.close();
   return {wallSeconds:(r.stopWall-r.startWall)/1000, audioClockSeconds:r.stopAudio-r.startAudio,decodedSeconds:decoded.duration,size:blob.size,mime:blob.type};
  }));
 }
 if(results.some(r=>r.wallSeconds < 4.9 || r.wallSeconds > 5.5 || r.decodedSeconds < 4.5 || r.decodedSeconds > 5.1))throw Error('Recording timing outside expected range: '+JSON.stringify(results));
 await page.evaluate(r=>{document.body.dataset.dxTiming=JSON.stringify(r)},results);
 return results;
}
