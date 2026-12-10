import assert from 'node:assert/strict';
import {server,request} from './support.mjs';
import {wav} from './sound-support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Audio Verwaltung 2026!';
for(const[name,engine,device]of[['desktop',chromium,{viewport:{width:1440,height:950}}],['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server({seedRecordings:false}),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guests=[];for(const name of['Alex','Mira']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});guests.push(c);}
  const guest=guests[0],audio=wav(1,24000);await guest.call('recording-phrase',{phraseId:guest.state.recordingPhrases.items[0].id,expectedId:'',generation:guest.state.event.generation});
  const uploaded=await request(app.url+'/upload.php',{method:'POST',headers:{Cookie:guest.cookie,'Content-Type':'application/octet-stream','Content-Length':String(audio.length),'X-CSRF-Token':guest.state.csrf,'X-Upload-Kind':'player-recording','X-Event-Generation':String(guest.state.event.generation),'X-Sound-Version':'','X-Phrase-Id':guest.state.recordingPhrases.choice.id},body:audio});assert.equal(uploaded.status,200);await guest.call();
  const ctx=await browser.newContext(device),[key,value]=admin.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);
  await ctx.addInitScript(()=>{window.starts=[];if(window.AudioBufferSourceNode){const start=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...args){window.starts.push(this.buffer.duration);return start.apply(this,args);};}});
  const ui=await ctx.newPage(),errors=[];ui.on('pageerror',e=>errors.push(e.message));await ui.goto(app.url);
  const library=ui.locator('.recording-library');await library.getByText('1 von 2 haben aufgenommen · 1 fehlen noch').waitFor();
  const missing=library.locator('.sound-slot').filter({hasText:'Mira'});await missing.getByText('Aufnahme fehlt').waitFor();assert.equal(await missing.locator('[data-recording-remind]').count(),1);
  const recorded=library.locator('.sound-slot').filter({hasText:'Alex'});await recorded.getByText('1 Sekunden · Aktiv',{exact:true}).waitFor();
  await recorded.locator('[data-recording-preview]').click();
  if(engine===chromium)await ui.waitForFunction(()=>starts.length===1);else await ui.locator('#toast').filter({hasText:'Dieser Browser unterstützt die Soundwiedergabe nicht.'}).waitFor();
  await recorded.locator('[data-recording-enabled]').click();await recorded.getByText('1 Sekunden · Deaktiviert',{exact:true}).waitFor();await admin.call();assert.equal(admin.state.questionAudio.recordings[0].enabled,false);
  await recorded.locator('[data-recording-enabled]').click();await recorded.getByText('1 Sekunden · Aktiv',{exact:true}).waitFor();
  if(engine===chromium){
   // Enable the real stage player and verify an uploaded player recording is selected.
   app.fixture({action:'player-recording',id:guests[1].state.me.id});app.fixture({action:'presentation-ready',id:guest.state.me.id});app.fixture({action:'election-complete'});await admin.call('present',{targetId:guest.state.me.id});
   const tv=await ctx.newPage();await tv.goto(app.url+'/#buehne');await tv.locator('[data-audio-enable]').click();await tv.locator('[data-audio-state]').filter({hasText:'Aktiv'}).waitFor();
   await guests[1].call();await guests[1].call('question-request',{runId:admin.state.livePresentation.runId});await tv.waitForFunction(()=>starts.length===1);assert.deepEqual(await tv.evaluate(()=>starts),[1]);await tv.close();
  }
  await recorded.locator('[data-recording-delete]').click();await ui.locator('#delete-player-recording').click();await library.locator('.sound-slot').filter({hasText:'Alex'}).getByText('Aufnahme fehlt').waitFor();await guest.call();assert.equal(guest.state.me.recordingRequired,true);
  assert.deepEqual(errors,[]);console.log(name+': admin roster, missing/ready, duration, preview, activation and deletion passed'+(engine===chromium?', stage event plays player recording':''));
 }finally{await browser.close();await app.close();}
}
