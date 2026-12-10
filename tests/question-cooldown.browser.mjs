import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Sperrzeit Browser 2026!';
for(const [name,engine,device] of [['desktop',chromium,{viewport:{width:1280,height:900}}],['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const p=app.client(),a=app.client();for(const [c,n] of [[p,'Vortragender'],[a,'Fragender']]){await c.call();await c.call('register',{name:n,password,registrationPin:'0427'});}
  app.fixture({action:'election-complete'});await admin.call('present',{targetId:p.state.me.id});const runId=admin.state.livePresentation.runId;
  const ctx=await browser.newContext(device);const [key,value]=a.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);
  // The countdown must use server time even when the device clock is wrong.
  await ctx.addInitScript(()=>{const original=Date.now;Date.now=()=>original()+3600000;});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(app.url);await page.locator('#view-phone').click();
  const requestButton=page.locator('#app [data-question-action=question-request]');await requestButton.click();
  await page.locator('#app [data-question-action=question-cancel]').click();await requestButton.waitFor();assert.equal(await requestButton.isDisabled(),true);assert.match(await requestButton.innerText(),/Neue Frage in \d+ Sekunden/);
  await a.call();const availableAt=a.state.livePresentation.questions.requestAvailableAtMs;await a.call('question-request',{runId},429);
  await page.reload();await page.locator('#view-phone').click();assert.equal(await requestButton.isDisabled(),true);
  const second=await ctx.newPage();await second.goto(app.url);await second.locator('#view-phone').click();assert.equal(await second.locator('#app [data-question-action=question-request]').isDisabled(),true);await second.close();
  await page.locator('[data-action=landscape-open]').click();const landscape=page.locator('#landscape-view [data-question-action=question-request]');await landscape.waitFor();assert.equal(await landscape.isDisabled(),true);assert.match(await landscape.innerText(),/Neue Frage in \d+ Sekunden/);
  if(name==='desktop'){
   // Real elapsed 30 seconds; no test fixture bypass on this path.
   await page.waitForFunction(()=>!document.querySelector('#landscape-view [data-question-action=question-request]')?.disabled,{}, {timeout:35000});
   assert.ok(Date.now()>=availableAt-1000);
  }else{
   app.fixture({action:'age-question-requests',userId:a.state.me.id});
   await page.waitForFunction(()=>!document.querySelector('#landscape-view [data-question-action=question-request]')?.disabled,{}, {timeout:10000});
  }
  assert.equal(await landscape.innerText(),'Zwischenfrage anmelden');await landscape.click();await page.locator('#landscape-view [data-question-action=question-cancel]').waitFor();
  await admin.call();assert.equal(admin.state.questionAudio.sequence,2);assert.deepEqual(errors,[]);
  console.log(name+': cancel/reload/second tab/landscape countdown and re-enable passed'+(name==='desktop'?' after real 30-second wait':''));
 }finally{await browser.close();await app.close();}
}
