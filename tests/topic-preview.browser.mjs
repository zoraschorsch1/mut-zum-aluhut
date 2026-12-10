import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {server,request} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Vorab Themen Test 2026!',pin='0427';
const version=JSON.parse(await readFile('package.json','utf8')).version;
assert.equal(version,'0.4.0');
const docs=await readFile('app/docs-content.php','utf8');assert.ok(docs.includes('Projektversion '+version));assert.ok(docs.includes('Dokumentationsstand 10.12.2026'));
for(const [name,engine,device] of [['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']],['desktop',chromium,{viewport:{width:1280,height:900}}]]){
 const app=await server({seedPresentations:false}),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:pin});await admin.call('registration',{open:true});
  const p=app.client(),a=app.client(),audience=app.client();
  for(const [client,label,isPresenter]of[[p,'Theoretiker',true],[a,'Andere Theorie',true],[audience,'Nur Publikum',false]]){await client.call();await client.call('register',{name:label,password,registrationPin:pin,isPresenter});client.id=client.state.me.id;}
  app.fixture({action:'election-complete'});
  const title='<img src=x onerror=alert(1)> '+ 'T'.repeat(100),description='<script>alert(1)</script>\n'+ 'Eine andere Theorie. '.repeat(40);
  await p.call('profile',{isPresenter:true,title,description});
  const errors=[];async function pageFor(client){const ctx=await browser.newContext(device);const[key,value]=client.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{errors.push('Unexpected script dialog');await d.dismiss();});return page;}
  const page=await pageFor(a);await page.goto(app.url);await page.locator('[data-tab=talks]').click();
  const card=page.locator(`[data-talk="${p.id}"]`);assert.equal(await card.isEnabled(),true);assert.ok((await card.innerText()).includes(title));assert.equal(await page.locator(`[data-talk="${audience.id}"]`).count(),0);
  await card.click();assert.equal(await page.locator('.talk-summary h2').innerText(),title);assert.equal(await page.locator('.talk-description').textContent(),description.trim());
  assert.equal(await page.locator('#rating-form').count(),0);assert.equal(await page.locator('.talk-summary img,.talk-summary script').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await a.call('rate',{targetId:p.id,scores:[10,10,10],guesses:['a','b','c']},409);
  const anon=app.client();await anon.call();assert.equal(anon.state.participants,undefined);await a.call();const publicP=a.state.participants.find(x=>x.id===p.id);assert.equal(publicP.words,undefined);assert.equal(publicP.upload,undefined);assert.equal(publicP.presented,false);
  await p.call('profile',{isPresenter:true,title:'Aktuelles Thema',description:'Neue Beschreibung ohne Neuladen.'});await page.waitForFunction(()=>document.querySelector('.talk-description')?.textContent==='Neue Beschreibung ohne Neuladen.',{},{timeout:20000});
  await page.screenshot({path:'.runtime/topic-preview-'+name+'.png',fullPage:true});
  await page.locator('[data-action=back-talks]').click();await page.locator(`[data-talk="${a.id}"]`).click();assert.equal(await page.locator('.talk-summary h2').innerText(),'Thema noch nicht eingetragen');assert.equal(await page.locator('#rating-form').count(),0);
  await page.locator('[data-action=back-talks]').click();await page.locator(`[data-talk="${p.id}"]`).click();
  const viewer=await pageFor(audience);await viewer.goto(app.url);await viewer.locator('[data-tab=talks]').click();await viewer.locator(`[data-talk="${p.id}"]`).click();assert.equal(await viewer.locator('.talk-description').innerText(),'Neue Beschreibung ohne Neuladen.');
  const {uploadId}=app.fixture({action:'presentation-ready',id:p.id});assert.equal((await request(app.url+`/slide.php?upload=${uploadId}&page=1`,{headers:{Cookie:a.cookie}})).status,403);
  await p.call('profile',{isPresenter:true,title:'Aktuelles Thema',description:'Neue Beschreibung ohne Neuladen.'});
  await admin.call('present',{targetId:p.id});
  await page.locator('#rating-form').waitFor({timeout:20000});if(await page.locator('#modal').evaluate(d=>d.open))await page.locator('#modal [data-close]').click();
  await page.locator('[name=score0][value="8"]').check();await page.locator('[name=score1][value="9"]').check();await page.locator('[name=score2][value="10"]').check();await page.locator('#rating-form button.primary').click();await a.call();assert.deepEqual(a.state.ratings.find(x=>x.targetId===p.id).scores,[8,9,10]);
  const own=await pageFor(p);await own.goto(app.url);await own.locator('[data-tab=talks]').click();assert.ok(await own.locator('[data-remote-connection]').count());assert.equal(await own.locator('#rating-form').count(),0);
  await admin.call('present',{targetId:null});await page.waitForFunction(()=>document.querySelector('#rating-form')!==null,{},{timeout:15000});assert.equal(await page.locator('.talk-summary h2').innerText(),'Aktuelles Thema');
  assert.deepEqual(errors,[]);console.log(name+': prestart topics without PDF, full/escaped text, live edits, empty/own/audience views, protected words/slides, start enables rating and own remote preserved');
 }finally{await browser.close();await app.close();}
}
