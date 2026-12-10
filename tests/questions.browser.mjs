import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Zwischenfrage Browser Test 2026!';
for(const [name,engine,device]of [['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server();let browser;const errors=[];
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guests=[];for(const name of ['Vortragender','Fragender','Wartender']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});c.id=c.state.me.id;guests.push(c);}
  const [p,a,b]=guests;app.fixture({action:'election-complete'});
  browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
  async function pageFor(c,options=device){const ctx=await browser.newContext(options);const [key,value]=c.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));return page;}
  const phone=await pageFor(a),remote=await pageFor(p),tv=await pageFor(admin,{viewport:{width:1440,height:900}});
  await phone.goto(app.url);
  const jpg=await phone.evaluate(()=>{const c=document.createElement('canvas');c.width=1600;c.height=900;const x=c.getContext('2d');x.fillStyle='#faf7ef';x.fillRect(0,0,1600,900);x.fillStyle='#991f30';x.font='64px Georgia';x.fillText('Die große Zwischenfrage.',100,250);return c.toDataURL('image/jpeg').split(',')[1];});
  for(const slide of [1,2])await writeFile(`${app.storage}/presentations/${p.state.me.presentation.upload.id}/${slide}.jpg`,Buffer.from(jpg,'base64'));
  await admin.call('present',{targetId:p.id});const runId=admin.state.livePresentation.runId;
  await phone.locator('#view-phone').waitFor({timeout:15000});await phone.locator('#view-phone').click();
  await remote.goto(app.url);await remote.locator('.bottom-nav [data-tab=talks]').click();await tv.goto(app.url+'/#buehne');
  await remote.locator('[data-action=timer-start]').click();
  await phone.locator('[data-question-action=question-request]').click();
  await remote.locator('.question-waiting').filter({hasText:'Fragender'}).waitFor({timeout:15000});
  await b.call('question-request',{runId});await remote.locator('.question-waiting').filter({hasText:'Wartender'}).waitFor({timeout:15000});
  await remote.locator('.question-waiting').filter({hasText:'Fragender'}).locator('[data-question-action=question-accept]').click();
  await phone.locator('[data-question-action=question-finish]').first().waitFor({timeout:15000});
  assert.equal(await phone.locator('.question-ink.can-draw').count(),0,'No drawing in regular portrait view');
  assert.equal(await remote.locator('[data-action=timer-start]').isDisabled(),true);
  await phone.locator('[data-action=landscape-open]').click();
  const dialog=phone.locator('#landscape-view');await dialog.locator('.drawing-colors').waitFor();
  assert.equal(await dialog.locator('[data-drawing-color]').count(),6);
  await dialog.locator('[data-drawing-color=blue]').click();
  await phone.waitForFunction(()=>document.querySelector('#landscape-view img')?.naturalWidth===1600);
  const svg=dialog.locator('.question-ink.can-draw');
  const coordinates=await svg.evaluate(s=>{const m=s.getScreenCTM();return [[300,300],[500,500],[600,300]].map(([x,y])=>{const p=new DOMPoint(x,y).matrixTransform(m);return{x:p.x,y:p.y};});});
  await phone.mouse.move(coordinates[0].x,coordinates[0].y);await phone.mouse.down();await phone.mouse.move(coordinates[1].x,coordinates[1].y,{steps:8});await phone.mouse.move(coordinates[2].x,coordinates[2].y,{steps:8});await phone.mouse.up();
  await tv.locator('[data-saved-ink] polyline[stroke=blue]').waitFor({timeout:15000});
  await dialog.locator('[data-saved-ink] polyline[stroke=blue]').waitFor();
  await phone.screenshot({path:`output/fragen-${name}.png`});await tv.screenshot({path:`output/fragen-buehne-${name}.png`});
  for(const [width,height]of [[320,568],[390,844],[844,390]]){await phone.setViewportSize({width,height});const box=await dialog.locator('[data-landscape-close]').boundingBox();assert.ok(box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=height+1,JSON.stringify(box));}
  await phone.setViewportSize(device.viewport);
  await remote.locator('[data-action=slide-next]').click();await dialog.locator('[data-landscape-page]').filter({hasText:'Folie 2 / 2'}).waitFor({timeout:15000});assert.equal(await dialog.locator('[data-saved-ink] polyline').count(),0);
  await remote.locator('[data-action=slide-prev]').click();await dialog.locator('[data-saved-ink] polyline[stroke=blue]').waitFor({timeout:15000});
  await dialog.locator('[data-result=satisfied]').click();await dialog.locator('.drawing-colors').waitFor({state:'detached'});assert.equal(await dialog.locator('[data-saved-ink] polyline').count(),0);
  await remote.locator('[data-countdown-state]').filter({hasText:'Läuft'}).waitFor({timeout:15000});
  await remote.locator('.question-waiting').filter({hasText:'Wartender'}).locator('[data-question-action=question-accept]').click();await b.call();const q=b.state.livePresentation.questions.active;
  await admin.call('question-abort',{runId,questionId:q.id});await remote.locator('[data-countdown-state]').filter({hasText:'Läuft'}).waitFor({timeout:15000});
  const adminPage=await pageFor(admin);await adminPage.goto(app.url);
  await adminPage.locator('[data-action=toggle-questions]').click();
  await phone.waitForFunction(()=>!document.querySelector('#landscape-view [data-question-action]'),{},{timeout:15000});
  await adminPage.locator('[data-action=toggle-questions]').click();
  await dialog.locator('[data-question-action=question-request]').waitFor({timeout:15000});
  await dialog.locator('[data-landscape-close]').click();
  assert.deepEqual(errors,[]);console.log(name+': queue, acceptance, two clocks, landscape-only six-color drawing, TV sync, page persistence, finish and admin abort passed');
 }finally{await browser?.close();await app.close();}
}
