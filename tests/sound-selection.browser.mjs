import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {wav,soundUpload} from './sound-support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Sound Auswahl Test 2026!';
for(const [name,engine,device] of [['desktop',chromium,{viewport:{width:1440,height:1000}}],['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const p=app.client(),asker=app.client();for(const [c,n] of [[p,'Vortragender'],[asker,'Fragender']]){await c.call();await c.call('register',{name:n,password,registrationPin:'0427'});}
  app.fixture({action:'election-complete'});await admin.call('present',{targetId:p.state.me.id});const runId=admin.state.livePresentation.runId;
  for(let slot=1;slot<=10;slot++)assert.equal((await soundUpload(app,admin,{slot,data:wav(0.12+slot*0.01)})).status,200);
  const ctx=await browser.newContext(device);const [key,value]=admin.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);
  await ctx.addInitScript(()=>{window.played=[];if(!window.AudioBufferSourceNode)return;const start=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...args){played.push(this.buffer.duration);return start.apply(this,args);};});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(app.url);
  async function toggle(slot,enabled){await page.locator(`[data-sound-enabled="${slot}"]`).click();await page.waitForFunction(({slot,enabled})=>document.querySelector(`[data-sound-enabled="${slot}"]`)?.checked===enabled,{slot,enabled});}
  for(let slot=4;slot<=10;slot++)await toggle(slot,false);
  assert.ok((await page.locator('.sound-library').innerText()).includes('3 von 10 hochgeladenen Sounds aktiv'));
  await page.reload();for(let slot=1;slot<=10;slot++)assert.equal(await page.locator(`[data-sound-enabled="${slot}"]`).isChecked(),slot<=3);
  if(engine===webkit){assert.deepEqual(errors,[]);console.log(name+': checkbox selection and persisted 3-of-10 library passed; runtime has no Web Audio');continue;}
  const tv=await ctx.newPage();tv.on('pageerror',e=>errors.push(e.message));await tv.goto(app.url+'/#buehne');await tv.locator('[data-audio-enable]').click();await tv.locator('[data-audio-feedback]').filter({hasText:'3 von 12 Sounds aktiv'}).waitFor();
  async function ask(){app.fixture({action:'age-question-requests',userId:asker.state.me.id});await asker.call('question-request',{runId});return asker.state.livePresentation.questions.queue.find(q=>q.askerId===asker.state.me.id).id;}
  const cancel=id=>asker.call('question-cancel',{runId,questionId:id});
  for(let count=1;count<=3;count++){const id=await ask();await tv.waitForFunction(count=>played.length===count,count);await cancel(id);}
  const played=await tv.evaluate(()=>played);for(const duration of played)assert.ok([0.13,0.14,0.15].some(d=>Math.abs(d-duration)<0.001));
  for(let slot=1;slot<=3;slot++)await toggle(slot,false);
  await tv.locator('[data-audio-feedback]').filter({hasText:'Kein Sound für die Zufallsauswahl aktiv'}).waitFor();const silent=await ask();await tv.waitForResponse(r=>r.url().includes('action=state'));await cancel(silent);assert.equal(await tv.evaluate(()=>played.length),3);
  await toggle(9,true);await tv.locator('[data-audio-feedback]').filter({hasText:'1 von 12 Sounds aktiv'}).waitFor();const id=await ask();await tv.waitForFunction(()=>played.length===4);await cancel(id);assert.ok(Math.abs((await tv.evaluate(()=>played.at(-1)))-0.21)<0.001);
  assert.deepEqual(errors,[]);console.log(name+': only selected 3-of-10 play, all-off stays silent, reactivation updates stage live');
 }finally{await browser.close();await app.close();}
}
