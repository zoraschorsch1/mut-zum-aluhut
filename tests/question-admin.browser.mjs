import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Admin Zwischenfragen 2026!';
for(const[name,engine,device]of[['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']],['desktop',chromium,{viewport:{width:1280,height:950}}]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guests=[];for(const name of ['Vortragender','Fragender','Zweiter Gast']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});guests.push(c);}
  const[p,a,b]=guests;app.fixture({action:'election-complete'});await admin.call('present',{targetId:p.state.me.id});const runId=admin.state.livePresentation.runId;
  await a.call('question-request',{runId});const first=a.state.livePresentation.questions.queue[0].id;
  await b.call('question-request',{runId});const second=b.state.livePresentation.questions.queue.find(q=>q.askerId===b.state.me.id).id;
  const context=await browser.newContext(device),[key,value]=admin.cookie.split('=');await context.addCookies([{name:key,value,url:app.url}]);
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(app.url);
  const accept=id=>page.locator(`[data-question-action=question-accept][data-question-id="${id}"]`),reject=id=>page.locator(`[data-question-action=question-reject][data-question-id="${id}"]`);
  await accept(first).waitFor();assert.equal(await accept(first).isEnabled(),true);assert.equal(await reject(first).isEnabled(),true);
  await page.getByText('DU STEUERST DEN VORTRAG',{exact:true}).waitFor();await accept(first).click();
  await page.locator('[data-question-action=question-abort]').waitFor();assert.equal(await accept(second).isDisabled(),true);assert.equal(await reject(second).isEnabled(),true);
  await reject(second).click();await reject(second).waitFor({state:'detached'});await b.call();assert.ok(b.state.livePresentation.questions.requestAvailableAtMs>Date.now()+55000);
  assert.equal(admin.state.me.id!==p.state.me.id,true);
  await page.locator('[data-question-action=question-abort]').click();await page.locator('[data-question-action=question-abort]').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  console.log(name+': admin accepts/rejects, one active question, rejection cooldown and emergency abort passed');
 }finally{await browser.close();await app.close();}
}
