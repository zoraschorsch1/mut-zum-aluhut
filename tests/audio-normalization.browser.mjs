import assert from 'node:assert/strict';
import {server,request} from './support.mjs';
import {wav,soundUpload} from './sound-support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Pegel Wiedergabe Test 2026!';
for(const [name,engine,device] of [['desktop',chromium,{viewport:{width:1440,height:950}}],['android',chromium,devices['Pixel 7']],['iphone',webkit,devices['iPhone 13']]]){
 const app=await server({seedRecordings:false}),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client(),guest=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  await guest.call();await guest.call('register',{name:'Teststimme',password,registrationPin:'0427',isPresenter:false});
  await guest.call('recording-phrase',{phraseId:guest.state.recordingPhrases.items[0].id,expectedId:'',generation:guest.state.event.generation});
  const original=wav(4,24000);
  const upload=await request(app.url+'/upload.php',{method:'POST',headers:{Cookie:guest.cookie,'Content-Type':'application/octet-stream','Content-Length':String(original.length),'X-CSRF-Token':guest.state.csrf,'X-Upload-Kind':'player-recording','X-Event-Generation':String(guest.state.event.generation),'X-Sound-Version':'','X-Phrase-Id':guest.state.recordingPhrases.choice.id},body:original});assert.equal(upload.status,200);await guest.call();
  assert.equal((await soundUpload(app,admin,{data:wav(8,24000)})).status,200);await admin.call();
  const ctx=await browser.newContext(device),[key,value]=admin.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);
  await ctx.addInitScript(()=>{
   window.plays=[];window.audioAvailable=!!window.AudioContext;window.failAudioStart=false;
   if(!window.AudioNode||!window.AudioBufferSourceNode)return;
   const connect=AudioNode.prototype.connect,disconnect=AudioNode.prototype.disconnect,start=AudioBufferSourceNode.prototype.start;
   AudioNode.prototype.connect=function(node,...rest){this.testNext=node;return connect.call(this,node,...rest);};
   AudioNode.prototype.disconnect=function(...args){this.testDisconnected=true;return disconnect.apply(this,args);};
   AudioBufferSourceNode.prototype.start=function(...args){
    if(window.failAudioStart){window.failAudioStart=false;throw new Error('Simulierter Wiedergabefehler');}
    const clip=this.testNext,master=clip?.testNext;window.plays.push({source:this,clip,master,initialGain:clip?.gain?.value});return start.apply(this,args);
   };
  });
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(app.url);
  const toggle=page.locator('#app [data-audio-normalize]');assert.equal(await toggle.isChecked(),true);
  await toggle.uncheck();await admin.call('registration',{open:false});await page.waitForResponse(r=>r.url().includes('action=state'));assert.equal(await toggle.isChecked(),false);await toggle.check();
  await page.locator('[data-sound-preview="1"]').click();
  if(!await page.evaluate(()=>audioAvailable)){
   await page.locator('#toast').filter({hasText:'Dieser Browser unterstützt die Soundwiedergabe nicht.'}).waitFor();await page.goto(app.url+'/#buehne');assert.equal(await page.locator('.stage-audio-controls [data-audio-normalize]').isChecked(),true);assert.deepEqual(errors,[]);
   console.log(name+': normalization controls and unsupported-audio fallback pass; Windows WebKit has no Web Audio, physical iPhone playback not tested');continue;
  }
  await page.waitForFunction(()=>plays.length===1);assert.ok(await page.evaluate(()=>plays[0].initialGain>2));
  await toggle.uncheck();await page.waitForFunction(()=>Math.abs(plays[0].clip.gain.value-1)<.01);await toggle.check();await page.waitForFunction(()=>Math.abs(plays[0].clip.gain.value-plays[0].initialGain)<.01);
  const recording=guest.state.recording;await page.locator(`[data-recording-preview="${recording.id}"]`).click();await page.waitForFunction(()=>plays.length===2);assert.ok(await page.evaluate(()=>plays[0].source.testDisconnected&&plays[0].clip.testDisconnected));assert.ok(await page.evaluate(()=>plays[1].initialGain>2));
  await page.waitForFunction(()=>plays[1].source.testDisconnected,{},{timeout:10000});
  await page.evaluate(()=>window.failAudioStart=true);await page.locator('[data-sound-preview="1"]').click();await page.locator('#toast').filter({hasText:'Simulierter Wiedergabefehler'}).waitFor();await page.locator('[data-sound-preview="1"]').click();await page.waitForFunction(()=>plays.length===3);
  await page.goto(app.url+'/#buehne');const stageToggle=page.locator('.stage-audio-controls [data-audio-normalize]');assert.equal(await stageToggle.isChecked(),true);
  await page.locator('[data-audio-enable]').click();await page.locator('[data-audio-test]').click();await page.waitForFunction(()=>plays.length===1);assert.ok(await page.evaluate(()=>plays[0].initialGain>2));
  await page.locator('[data-audio-volume]').fill('30');assert.ok(await page.evaluate(()=>Math.abs(plays[0].master.gain.value-.3)<.001));
  await page.locator('[data-audio-mute]').click();assert.ok(await page.evaluate(()=>plays[0].source.testDisconnected&&plays[0].clip.testDisconnected&&plays[0].master.gain.value===0));
  await page.locator('[data-audio-mute]').click();await stageToggle.uncheck();await page.locator('[data-audio-test]').click();await page.waitForFunction(()=>plays.length===2);assert.equal(await page.evaluate(()=>plays[1].initialGain),1);
  await page.locator('[data-audio-enable]').click();assert.ok(await page.evaluate(()=>plays[1].clip.testDisconnected));
  const downloaded=await request(app.url+`/api.php?action=recording&id=${recording.id}&version=${recording.version}`,{headers:{Cookie:admin.cookie}});assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),original);
  // Actual browser DSP output, independent of graph spying: same target, bounded peak.
  const dsp=await page.evaluate(async()=>{
   const {playbackLevel}=await import(document.querySelector('meta[name=voice-recorder-src]').content),out=[];
   for(const amplitude of [.02,.5]){
    const ctx=new OfflineAudioContext(1,24000,24000),buffer=ctx.createBuffer(1,24000,24000),samples=buffer.getChannelData(0);
    for(let i=0;i<samples.length;i++)samples[i]=amplitude*Math.sin(i*2*Math.PI*180/24000);
    const source=ctx.createBufferSource(),gain=ctx.createGain();source.buffer=buffer;gain.gain.value=playbackLevel([samples],24000).gain;source.connect(gain);gain.connect(ctx.destination);source.start();
    const pcm=(await ctx.startRendering()).getChannelData(0);out.push({rms:Math.sqrt(pcm.reduce((s,v)=>s+v*v,0)/pcm.length),peak:pcm.reduce((s,v)=>Math.max(s,Math.abs(v)),0)});
   }return out;
  });assert.ok(Math.abs(dsp[0].rms-dsp[1].rms)<.00001);assert.ok(dsp.every(x=>x.peak<10**(-2/20)));
  assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  console.log(name+': real decoded player/admin audio, per-clip gain, live toggle, master volume/mute, cleanup/start-error recovery, offline rendered levels and unchanged stored WAV pass');
 }finally{await browser.close();await app.close();}
}
