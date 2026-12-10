import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {wav,soundUpload} from './sound-support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Buehnen Sounds 2026!';
for(const [name,engine,device] of [['desktop',chromium,{viewport:{width:1440,height:900}}],['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guests=[];for(const person of ['Vortragender','Fragender','Zweiter']){const c=app.client();await c.call();await c.call('register',{name:person,password,registrationPin:'0427'});guests.push(c);}
  const [p,a,b]=guests;app.fixture({action:'election-complete'});await admin.call('present',{targetId:p.state.me.id});const runId=admin.state.livePresentation.runId;
  const ctx=await browser.newContext(device);const [key,value]=admin.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);
  await ctx.addInitScript(()=>{
   window.soundStarts=[];
   window.audioAvailable=!!window.AudioContext;
   if(!window.AudioBufferSourceNode)return;
   const start=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){window.soundStarts.push({duration:this.buffer.duration,time:performance.now()});return start.apply(this,args);};
  });
  const ui=await ctx.newPage(),errors=[];ui.on('pageerror',e=>errors.push(e.message));await ui.goto(app.url);
  const chooser=ui.waitForEvent('filechooser');await ui.locator('[data-sound-upload="1"]').click();await (await chooser).setFiles({name:'Klingel.wav',mimeType:'audio/wav',buffer:wav()});
  await ui.locator('.sound-slot').filter({hasText:'Klingel.wav'}).waitFor();
  await ui.locator('[data-sound-preview="1"]').click();
  if(!await ui.evaluate(()=>audioAvailable)){
   await ui.locator('#toast').filter({hasText:'Dieser Browser unterstützt die Soundwiedergabe nicht.'}).waitFor();
   assert.deepEqual(errors,[]);console.log(name+': upload UI and graceful unsupported-audio message passed; bundled WebKit has no Web Audio (no real iOS playback test)');continue;
  }
  try{await ui.waitForFunction(()=>soundStarts.length===1);}catch(error){console.log(name,await ui.locator('#toast').innerText(),errors);throw error;}
  await admin.call();assert.equal((await soundUpload(app,admin,{slot:'2',data:wav(0.4)})).status,200);
  const ask=async(c=a)=>{app.fixture({action:'age-question-requests',userId:c.state.me.id});await c.call('question-request',{runId});return c.state.livePresentation.questions.queue.find(q=>q.askerId===c.state.me.id).id;};
  const cancel=async(id,c=a)=>c.call('question-cancel',{runId,questionId:id});
  const existing=await ask();
  const tv=await ctx.newPage();tv.on('pageerror',e=>errors.push(e.message));await tv.goto(app.url+'/#buehne');await tv.locator('[data-audio-enable]').waitFor();
  assert.equal(await tv.evaluate(()=>soundStarts.length),0);
  await tv.locator('[data-audio-enable]').click();await tv.locator('[data-audio-state]').filter({hasText:'Aktiv'}).waitFor();
  await cancel(existing);
  const first=await ask();await cancel(first); // request and cancellation can precede the same poll
  await tv.waitForFunction(()=>soundStarts.length===1);
  const second=await ask(b);await tv.waitForFunction(()=>soundStarts.length===2);
  const durations=await tv.evaluate(()=>soundStarts.map(x=>x.duration));assert.notEqual(durations[0],durations[1]);
  await p.call('question-accept',{runId,questionId:second});await b.call('question-finish',{runId,questionId:second,result:'satisfied'});
  // A later state must not replay accepted/completed requests.
  await tv.waitForFunction(()=>document.querySelector('[data-question-clock]')?.hidden!==false);
  await tv.locator('[data-audio-mute]').click();const silent=await ask();await tv.waitForResponse(r=>r.url().includes('action=state'));assert.equal(await tv.evaluate(()=>soundStarts.length),2);
  await tv.locator('[data-audio-mute]').click();await cancel(silent);
  const third=await ask();await tv.waitForFunction(()=>soundStarts.length===3);await cancel(third);
  const queuedA=await ask(),queuedB=await ask(b);await tv.waitForFunction(()=>soundStarts.length===5);
  const queued=await tv.evaluate(()=>soundStarts.slice(-2));assert.ok(queued[1].time-queued[0].time>=queued[0].duration*1000-60,'queued clips must not overlap');await cancel(queuedA);await cancel(queuedB,b);
  await tv.reload();await tv.locator('[data-audio-enable]').waitFor();assert.equal(await tv.locator('[data-audio-state]').innerText(),'Aus');
  await tv.locator('[data-audio-enable]').click();await tv.locator('[data-audio-state]').filter({hasText:'Aktiv'}).waitFor();assert.equal(await tv.evaluate(()=>soundStarts.length),0);
  await tv.locator('[data-audio-volume]').fill('30');assert.equal(await tv.locator('[data-audio-volume]').inputValue(),'30');
  await tv.locator('[data-audio-test]').click();await tv.waitForFunction(()=>soundStarts.length===1);
  await tv.locator('[data-audio-enable]').click();const disabled=await ask();await tv.waitForResponse(r=>r.url().includes('action=state'));assert.equal(await tv.evaluate(()=>soundStarts.length),1);await cancel(disabled);
  await ui.reload();await ui.locator('[data-sound-delete="1"]').click();await ui.locator('#delete-question-sound').click();await ui.locator('[data-sound-upload="1"]').filter({hasText:'Hochladen'}).waitFor();
  await tv.screenshot({path:'.runtime/sounds-'+name+'.png'});
  assert.deepEqual(errors,[]);console.log(name+': real audio decoding/playback, upload/preview/delete, random sounds, no duplicate/reload replay, mute/disable/volume passed');
 }finally{await browser.close();await app.close();}
}
