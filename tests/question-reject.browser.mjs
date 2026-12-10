import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Frage Ablehnen Browser 2026!';
for(const [name,engine,device] of [['desktop',chromium,{viewport:{width:1280,height:900}}],['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const p=app.client(),a=app.client();for(const [c,n]of[[p,'Vortragender'],[a,'Fragender']]){await c.call();await c.call('register',{name:n,password,registrationPin:'0427'});}
  app.fixture({action:'election-complete'});await admin.call('present',{targetId:p.state.me.id});const runId=admin.state.livePresentation.runId;
  const errors=[];async function pageFor(client){const ctx=await browser.newContext(device);const[key,value]=client.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));return page;}
  const speaker=await pageFor(p),asker=await pageFor(a);await speaker.goto(app.url);await speaker.locator('[data-tab=talks]').click();await asker.goto(app.url);await asker.locator('#view-phone').click();
  await asker.locator('#app [data-question-action=question-request]').click();
  const reject=speaker.locator('[data-question-action=question-reject]');await reject.waitFor({timeout:15000});assert.equal(await speaker.locator('[data-question-action=question-accept]').isVisible(),true);
  assert.equal(await speaker.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await speaker.screenshot({path:'.runtime/question-reject-'+name+'.png'});await reject.click();
  await asker.locator('#app [data-question-rejected]').waitFor({state:'visible',timeout:15000});
  const request=asker.locator('#app [data-question-action=question-request]');assert.equal(await request.isDisabled(),true);assert.match(await request.innerText(),/Neue Frage in (5\d|60) Sekunden/);
  await a.call();const availableAt=a.state.livePresentation.questions.requestAvailableAtMs;await a.call('question-request',{runId},429);
  await asker.reload();await asker.locator('#view-phone').click();assert.equal(await request.isDisabled(),true);await asker.locator('[data-action=landscape-open]').click();await asker.locator('#landscape-view [data-question-rejected]').waitFor({state:'visible'});
  if(name==='desktop'){
   await asker.waitForFunction(()=>!document.querySelector('#landscape-view [data-question-action=question-request]')?.disabled,{}, {timeout:65000});assert.ok(Date.now()>=availableAt-1000);
  }else{
   app.fixture({action:'age-question-requests',userId:a.state.me.id});app.fixture({action:'age-question-rejections',userId:a.state.me.id});
   await asker.waitForFunction(()=>!document.querySelector('#landscape-view [data-question-action=question-request]')?.disabled,{}, {timeout:15000});
  }
  await asker.locator('#landscape-view [data-question-action=question-request]').click();await asker.locator('#landscape-view [data-question-action=question-cancel]').waitFor();
  await speaker.locator('[data-question-action=question-accept]').waitFor({timeout:15000});await speaker.locator('[data-question-action=question-accept]').click();await asker.locator('#landscape-view [data-question-action=question-finish]').first().waitFor({timeout:15000});
  assert.deepEqual(errors,[]);console.log(name+': accept/reject controls, rejection notice, reload/landscape countdown and next request passed'+(name==='desktop'?' after real 60-second wait':''));
 }finally{await browser.close();await app.close();}
}
