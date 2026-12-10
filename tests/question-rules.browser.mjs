import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Fragen Regeln Browser 2026!';
for(const [name,engine,device] of [['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']],['desktop',chromium,{viewport:{width:1280,height:900}}]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const p=app.client(),a=app.client();for(const [c,n]of[[p,'Vortragender'],[a,'Fragender']]){await c.call();await c.call('register',{name:n,password,registrationPin:'0427'});}
  app.fixture({action:'election-complete'});await admin.call('present',{targetId:p.state.me.id});const runId=admin.state.livePresentation.runId;
  const errors=[];async function pageFor(client){const ctx=await browser.newContext(device);const[key,value]=client.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));return page;}
  const control=await pageFor(admin),asker=await pageFor(a);await control.goto(app.url);await asker.goto(app.url);await asker.locator('#view-phone').click();
  const form=control.locator('#question-rules-form');assert.equal(await form.locator('[name=limit]').inputValue(),'3');
  async function rules(limit,request,rejection){
   await form.locator('[name=limit]').fill(String(limit));await form.locator('[name=requestCooldownSeconds]').fill(String(request));await form.locator('[name=rejectionCooldownSeconds]').fill(String(rejection));
   const saved=control.waitForResponse(r=>r.url().includes('action=question-rules')&&r.request().method()==='POST');await form.locator('button').click();assert.equal((await saved).status(),200);
  }
  async function remaining(n,max,scope='#app'){
   await asker.waitForFunction(({n,max,scope})=>document.querySelector(scope+' .question-allowance')?.textContent.includes(`Noch ${n} von ${max} Fragen`),{n,max,scope},{timeout:15000});
  }
  const request=asker.locator('#app [data-question-action=question-request]');await remaining(3,3);
  await request.click();await asker.locator('#app [data-question-action=question-cancel]').click();await remaining(3,3);assert.equal(await request.isDisabled(),true);
  await rules(2,120,60);await remaining(2,2);await asker.waitForFunction(()=>/Neue Frage in 1\d\d Sekunden/.test(document.querySelector('#app [data-question-action=question-request]')?.textContent),{},{timeout:15000});
  await rules(2,0,60);await asker.waitForFunction(()=>!document.querySelector('#app [data-question-action=question-request]')?.disabled,{},{timeout:15000});await request.click();
  await a.call();let questionId=a.state.livePresentation.questions.queue[0].id;await p.call('question-reject',{runId,questionId});await asker.locator('[data-question-rejected]').waitFor({state:'visible',timeout:15000});await remaining(2,2);
  await rules(2,0,120);await asker.waitForFunction(()=>/Neue Frage in 1\d\d Sekunden/.test(document.querySelector('#app [data-question-action=question-request]')?.textContent),{},{timeout:15000});
  await rules(2,0,0);await asker.waitForFunction(()=>!document.querySelector('#app [data-question-action=question-request]')?.disabled,{},{timeout:15000});await request.click();await a.call();questionId=a.state.livePresentation.questions.queue[0].id;
  await p.call('question-accept',{runId,questionId});await remaining(1,2);await asker.locator('#app [data-question-action=question-finish]').first().click();await request.waitFor({state:'visible'});
  await asker.locator('[data-action=landscape-open]').click();await remaining(1,2,'#landscape-view');await rules(1,0,0);await remaining(0,1,'#landscape-view');assert.equal(await asker.locator('#landscape-view [data-question-action=question-request]').isDisabled(),true);
  await rules(3,0,0);await remaining(2,3,'#landscape-view');assert.equal(await asker.locator('#landscape-view [data-question-action=question-request]').isDisabled(),false);
  await control.screenshot({path:'.runtime/question-rules-'+name+'.png',fullPage:true});
  for(const page of [control,asker])assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);console.log(name+': admin form, live allowance/cooldown changes, cancel/reject free, acceptance debit, landscape updates and no overflow passed');
 }finally{await browser.close();await app.close();}
}
