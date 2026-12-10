// Isolated multi-device UI regression; no production accounts or event data.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const app=await server({seedPresentations:false}),password='Zeitkreis Browser 2026!',errors=[];
try{
 const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 const speaker=app.client(),viewer=app.client();
 for(const [c,name,isPresenter] of [[speaker,'Vortragender',true],[viewer,'Zuschauer',false]]){await c.call();await c.call('register',{name,password,registrationPin:'0427',isPresenter});}
 app.fixture({action:'election-complete'});
 const {uploadId}=app.fixture({action:'presentation-ready',id:speaker.state.me.id});
 await speaker.call('profile',{isPresenter:true,title:'Tauben sind das WLAN der Regierung.',description:'Eine Theorie mit überraschend gutem Empfang.'});
 for(const [name,engine,device] of [['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
  const browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
  try{
   async function pageFor(c,options){const ctx=await browser.newContext(options);const [key,value]=c.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));return page;}
   const phone=await pageFor(speaker,device),tv=await pageFor(admin,{viewport:{width:1440,height:900}}),audience=await pageFor(viewer,device);
   // Deliberately wrong phone wall clock: countdown must follow server time.
   await phone.addInitScript(()=>{const original=Date.now;Date.now=()=>original()+3600000;});
   await phone.goto(app.url);
   for(const slide of [1,2]){const jpg=await phone.evaluate(n=>{const c=document.createElement('canvas');c.width=1600;c.height=900;const x=c.getContext('2d');x.fillStyle='#faf6ed';x.fillRect(0,0,1600,900);x.fillStyle='#991f30';x.font='26px sans-serif';x.fillText('AKTE 001 / DIE BEWEISLAGE',90,120);x.fillStyle='#25251f';x.font='66px Georgia';x.fillText('Ein verdächtig gutes Netz.',90,400);x.font='28px sans-serif';x.fillText('Mut zum Aluhut · Folie '+n,90,790);return c.toDataURL('image/jpeg').split(',')[1];},slide);await writeFile(`${app.storage}/presentations/${uploadId}/${slide}.jpg`,Buffer.from(jpg,'base64'));}
   await admin.call('present',{targetId:speaker.state.me.id});await phone.reload();await phone.locator('.bottom-nav [data-tab=talks]').click();await phone.locator('.presentation-remote').waitFor();
   await tv.goto(app.url+'/#buehne');await tv.locator('.stage-countdown').waitFor();
   assert.equal(await phone.locator('[data-countdown-time]').innerText(),'05:00');
   assert.deepEqual(await phone.locator('[data-timer-duration] option').evaluateAll(options=>options.map(o=>Number(o.value))),Array.from({length:15},(_,i)=>(i+1)*60));
   await phone.locator('[data-timer-duration]').selectOption('480');await tv.locator('[data-countdown-time]').filter({hasText:'08:00'}).waitFor({timeout:10000});
   await audience.goto(app.url);await audience.locator('#view-phone').click();await audience.locator('.bottom-nav [data-tab=talks]').click();await audience.locator(`[data-talk="${speaker.state.me.id}"]`).click();await audience.locator('[name=guess0]').fill('Entwurf bleibt');
   await phone.locator('[data-action=timer-start]').click();await tv.locator('[data-countdown-state]').filter({hasText:'Läuft'}).waitFor({timeout:10000});
   assert.equal(await phone.locator('[data-timer-duration]').isDisabled(),true);
   await phone.waitForFunction(()=>document.querySelector('[data-countdown-time]').textContent!=='08:00');
   await phone.locator('[data-action=timer-pause]').click();await tv.locator('[data-countdown-state]').filter({hasText:'Pausiert'}).waitFor({timeout:10000});
   assert.equal(await phone.locator('[data-countdown-time]').innerText(),await tv.locator('[data-countdown-time]').innerText());
   const paused=await phone.locator('[data-countdown-time]').innerText();await phone.reload();await phone.locator('.bottom-nav [data-tab=talks]').click();assert.equal(await phone.locator('[data-countdown-time]').innerText(),paused);
   await phone.locator('[data-action=slide-next]').click();await tv.locator('figcaption').filter({hasText:'Folie 2 / 2'}).waitFor({timeout:10000});await audience.locator('.live-panel figcaption').filter({hasText:'Folie 2 / 2'}).waitFor({timeout:10000});assert.equal(await audience.locator('[name=guess0]').inputValue(),'Entwurf bleibt');
   await phone.locator('[data-action=timer-start]').click();app.fixture({action:'timer-age',milliseconds:490000});await phone.locator('.remote-dial.timer-overtime').waitFor({timeout:10000});await tv.locator('.stage-countdown.timer-overtime').waitFor({timeout:10000});
   await phone.locator('[data-action=timer-reset]').click();await tv.locator('[data-countdown-time]').filter({hasText:'08:00'}).waitFor({timeout:10000});
   await phone.screenshot({path:`output/zeitkreis-${name}.png`});await tv.screenshot({path:'output/zeitkreis-buehne.png'});
   assert.equal(await phone.locator('[data-action=slide-next]').isDisabled(),true);
   await phone.locator('[data-action=slide-prev]').click();
   for(const width of [320,390,768,1280]){await phone.setViewportSize({width,height:844});assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
   await admin.call('present',{targetId:null});await phone.locator('.bottom-nav [data-tab=profile]').click();const title=phone.locator('[name=title]');await title.fill('Noch ungespeichert');
   await admin.call('presentation-access',{kind:'profile',open:false});await phone.waitForFunction(()=>document.querySelector('[name=title]').disabled||document.querySelector('#presentation-details').disabled,{},{timeout:10000});assert.equal(await title.inputValue(),'Noch ungespeichert');assert.equal(await title.isDisabled(),true);
   await admin.call('presentation-access',{kind:'uploads',open:false});await phone.waitForFunction(()=>document.querySelector('#upload-form')?.hidden,{},{timeout:10000});
   await admin.call('presentation-access',{kind:'profile',open:true});await phone.waitForFunction(()=>!document.querySelector('#presentation-details').disabled,{},{timeout:10000});await phone.locator('#profile-form button').click();
   await admin.call('presentation-access',{kind:'uploads',open:true});await phone.locator('#upload-form').waitFor({state:'visible',timeout:10000});
   const consolePage=await pageFor(admin,{viewport:{width:1280,height:900}});await consolePage.goto(app.url);await consolePage.locator('[data-action=toggle-uploads]').click();await consolePage.locator('[data-action=toggle-uploads]').filter({hasText:'Erlauben'}).waitFor();await consolePage.locator('[data-action=toggle-uploads]').click();await consolePage.locator('[data-action=toggle-uploads]').filter({hasText:'Sperren'}).waitFor();
   console.log(name+': Zeitkreis, timer + stage sync, clock skew, reload, overtime, slide control, dirty spectator form and live admin locks passed');
  }finally{await browser.close();}
 }
 assert.deepEqual(errors,[]);
}finally{await app.close();}
