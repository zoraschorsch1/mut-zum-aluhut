// Isolated election, TV sync and certificate workflow on WebKit and Chromium.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Moderator Browser Test 2026!',errors=[];
for(const [name,engine,device] of [['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server();let browser;
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guests=[];for(const name of ['Adele','Berta','Carlo','Dora']){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427'});c.id=c.state.me.id;guests.push(c);}
  const [a,b,c,d]=guests;
  browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
  async function pageFor(client,options){const ctx=await browser.newContext(options);const [key,value]=client.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));return p;}
  const phone=await pageFor(a,device),consolePage=await pageFor(admin,{viewport:{width:1280,height:900}}),tv=await pageFor(admin,{viewport:{width:1440,height:900}});
  await phone.goto(app.url);await consolePage.goto(app.url);await tv.goto(app.url+(name==='iphone'?'/#buehne':'/#wahl'));
  await tv.locator('.stage-wait').waitFor();assert.equal(new URL(tv.url()).hash,'#buehne');
  assert.equal(await consolePage.locator('#present-form button').isDisabled(),true);
  assert.equal(await consolePage.locator('#present-form select').isDisabled(),true);
  const documentToken=await tv.evaluate(()=>window.stageTestToken=crypto.randomUUID());
  assert.equal(await consolePage.locator('a[href="./#wahl"]').count(),0);
  // Real image bytes for slide viewing, while keeping all data in the isolated fixture.
  const jpg=await tv.evaluate(()=>{const c=document.createElement('canvas');c.width=1600;c.height=900;const x=c.getContext('2d');x.fillStyle='#faf7ef';x.fillRect(0,0,1600,900);x.fillStyle='#991f30';x.font='64px serif';x.fillText('Die gemeinsame Bühne',90,430);return c.toDataURL('image/jpeg').split(',')[1];});
  for(const guest of [a,b])for(const slide of [1,2])await writeFile(`${app.storage}/presentations/${guest.state.me.presentation.upload.id}/${slide}.jpg`,Buffer.from(jpg,'base64'));
  await consolePage.locator('[name=president2Name]').fill('Anna Präsidentin');await consolePage.locator('#certificate-settings-form button').click();await consolePage.waitForFunction(()=>!document.body.classList.contains('saving')&&!document.querySelector('dialog[open]'));
  await consolePage.locator('[data-tab=users]').click();await consolePage.locator(`[data-user="${d.id}"]`).click();
  assert.equal(await consolePage.locator('[data-moderator-eligible]').isChecked(),true);await consolePage.locator('[data-moderator-eligible]').uncheck();await consolePage.waitForFunction(()=>!document.body.classList.contains('saving'));
  await consolePage.locator('[data-tab=admin]').click();await consolePage.locator('[data-action=election-start]').click();await consolePage.locator('#start-election-confirm').click();
  await phone.locator('.election-candidates').waitFor({timeout:15000});assert.equal(await phone.locator('.bottom-nav').count(),0);assert.equal(await phone.locator(`[data-election-vote="${a.id}"]`).isDisabled(),true);
  await tv.locator('.election-stage-heading').waitFor({timeout:15000});
  assert.equal(await consolePage.locator('#present-form button').isDisabled(),true);
  await phone.locator(`[data-election-vote="${b.id}"]`).click();await phone.locator('#confirm-election-vote').click();await phone.locator('.election-wait').waitFor();
  await tv.locator('.election-progress strong').filter({hasText:'1 / 4'}).waitFor({timeout:15000});
  await admin.call();let el=admin.state.election;
  const vote=(client,target)=>client.call('election-vote',{electionId:el.id,round:el.round,candidateId:target.id});
  await vote(b,a);await vote(c,a);await vote(d,b);
  await phone.locator('.election-candidates').waitFor({timeout:15000});assert.equal(await phone.locator('[data-election-vote]').count(),2);
  await tv.locator('.eyebrow').filter({hasText:'STICHWAHL · RUNDE 2'}).waitFor({timeout:15000});
  assert.equal(await consolePage.locator('#present-form button').isDisabled(),true);
  await phone.screenshot({path:`output/wahl-${name}.png`});await tv.screenshot({path:'output/wahl-tv.png'});
  for(const width of [320,390,768,1280]){await phone.setViewportSize({width,height:844});assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
  await admin.call();el=admin.state.election;await vote(c,a);
  await consolePage.locator('[data-action=election-close]:enabled').waitFor({timeout:15000});await consolePage.locator('[data-action=election-close]').click();await consolePage.locator('#close-election-confirm').click();
  await tv.locator('.election-winner h1').filter({hasText:'Adele'}).waitFor({timeout:15000});await phone.locator('.bottom-nav').waitFor({timeout:15000});
  await consolePage.locator('#present-form button:enabled').waitFor();
  await consolePage.locator('#present-form select').selectOption(a.id);await consolePage.locator('#present-form button').click();
  await tv.locator('.stage-slides').waitFor({timeout:15000});
  await tv.waitForFunction(()=>document.querySelector('.slide-image')?.naturalWidth===1600);
  await a.call();const live=a.state.livePresentation;
  await a.call('timer',{runId:live.runId,revision:live.timer.revision,command:'set',durationSeconds:480});
  await tv.locator('[data-countdown-time]').filter({hasText:'08:00'}).waitFor({timeout:15000});
  await a.call('slide',{runId:live.runId,revision:live.revision,slide:2});
  await tv.locator('figcaption').filter({hasText:'Folie 2 / 2'}).waitFor({timeout:15000});
  await admin.call('present',{targetId:null});await tv.locator('.stage-kicker').filter({hasText:'VORTRAGSPAUSE'}).waitFor({timeout:15000});
  await admin.call('present',{targetId:b.id});await tv.locator('.stage-header').filter({hasText:'LIVE · Berta'}).waitFor({timeout:15000});
  await phone.getByRole('button',{name:'Ich schaue auf den TV'}).click({timeout:15000});
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});await tv.locator('.podium').waitFor({timeout:15000});assert.equal(await tv.locator('.stage-slides').count(),0);
  await admin.call('ceremony-step',{kind:'words',rank:3,generation:admin.state.event.generation});
  await tv.locator('h1').filter({hasText:'Die besten Spürnasen'}).waitFor({timeout:15000});
  await tv.locator('.place-3.unsealed').waitFor({timeout:15000});assert.equal(await tv.locator('.place-1.sealed').count(),1);
  for(const kind of ['presentation','words'])for(const rank of (kind==='words'?[2,1]:[3,2,1]))await admin.call('ceremony-step',{kind,rank,generation:admin.state.event.generation});
  await admin.call('ceremony-finish',{generation:admin.state.event.generation});
  await tv.locator('.ceremony-status').filter({hasText:'Applaus'}).waitFor({timeout:15000});
  assert.equal(await tv.evaluate(()=>window.stageTestToken),documentToken,'Whole evening stayed in the same loaded TV document');
  await phone.locator('a[href="/certificate"]').waitFor({timeout:15000});
  const [download]=await Promise.all([phone.waitForEvent('download'),phone.locator('a[href="/certificate"]').click()]);
  assert.equal(download.suggestedFilename(),'mut-zum-aluhut-ehrenurkunde.pdf');assert.equal(await download.failure(),null);
  // Reloads and old bookmarks resolve the current phase, never a stale election view.
  await tv.goto(app.url+'/#wahl');await tv.waitForURL('**/#buehne');await tv.locator('.podium').waitFor();
  await tv.reload();await tv.locator('.ceremony-status').filter({hasText:'Applaus'}).waitFor();
  console.log(`${name}: one TV document from waiting through vote, runoff, winner, slides/timer, pause, next talk, podium and complete results; old link alias + PDF download passed`);
 }finally{await browser?.close();await app.close();}
}
assert.deepEqual(errors,[]);
