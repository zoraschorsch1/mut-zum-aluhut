// Isolated WebKit/iPhone and Chromium/Android emulation; no production accounts.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Querformat auf dem Handy 2026!',errors=[];
for(const [name,engine,device]of [['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server({seedPresentations:false});let browser;
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guests=[];for(const [name,isPresenter]of [['Adele',true],['Berta',true],['Carlo',false],['Dora',false]]){const c=app.client();await c.call();await c.call('register',{name,password,registrationPin:'0427',isPresenter});c.id=c.state.me.id;guests.push(c);}
  const [speaker,second,viewer,revoked]=guests;app.fixture({action:'election-complete'});
  const uploads=[speaker,second].map(c=>app.fixture({action:'presentation-ready',id:c.id}).uploadId);
  await speaker.call('profile',{isPresenter:true,title:'Tauben sind das WLAN der Regierung.',description:'Eine Theorie mit überraschend gutem Empfang.'});
  browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
  async function pageFor(c){const ctx=await browser.newContext(device);const [key,value]=c.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.addInitScript(()=>{Element.prototype.requestFullscreen=()=>{window.forbiddenFullscreen=true;return Promise.reject(Error('Unsupported'));};if(screen.orientation)Object.defineProperty(screen.orientation,'lock',{configurable:true,value:()=>{window.forbiddenOrientation=true;return Promise.reject(Error('Unsupported'));}});});return p;}
  const phone=await pageFor(viewer);await phone.goto(app.url);
  for(const uploadId of uploads)for(const slide of [1,2]){
   const image=await phone.evaluate(n=>{const c=document.createElement('canvas');c.width=1600;c.height=900;const x=c.getContext('2d');x.fillStyle='#faf7ef';x.fillRect(0,0,1600,900);x.fillStyle='#991f30';x.font='28px sans-serif';x.fillText('MUT ZUM ALUHUT / AKTE '+n,90,110);x.fillStyle='#24271f';x.font='64px Georgia';x.fillText(n===1?'Ein verdächtig gutes Netz.':'Die Beweislage verdichtet sich.',90,390);x.font='28px sans-serif';x.fillText('Geheimakte · Folie '+n,90,780);return c.toDataURL('image/jpeg').split(',')[1];},slide);
   await writeFile(`${app.storage}/presentations/${uploadId}/${slide}.jpg`,Buffer.from(image,'base64'));
  }
  await admin.call('present',{targetId:speaker.id});await phone.locator('#view-landscape').waitFor({timeout:15000});
  const viewport=await phone.evaluate(()=>[innerWidth,innerHeight]);
  await phone.locator('#view-landscape').click();
  const dialog=phone.locator('#landscape-view'),close=dialog.locator('[data-landscape-close]');
  const opened=()=>phone.waitForFunction(()=>document.querySelector('#landscape-view').open);
  const closed=()=>phone.waitForFunction(()=>!document.querySelector('#landscape-view').open&&!document.body.classList.contains('landscape-open'));
  await opened();await phone.waitForFunction(()=>document.querySelector('#landscape-view img')?.naturalWidth===1600);
  assert.deepEqual(await phone.evaluate(()=>[innerWidth,innerHeight]),viewport,'The button works without changing the device orientation');
  assert.equal(await phone.evaluate(()=>!!window.forbiddenFullscreen||!!window.forbiddenOrientation),false);
  assert.equal(await dialog.locator('[data-countdown-time]').innerText(),'05:00');
  await phone.evaluate(()=>window.savedLandscapeClose=document.querySelector('[data-landscape-close]'));
  await speaker.call();let live=speaker.state.livePresentation;
  await speaker.call('timer',{runId:live.runId,revision:live.timer.revision,command:'set',durationSeconds:180});
  await dialog.locator('[data-countdown-time]').filter({hasText:'03:00'}).waitFor({timeout:15000});
  await speaker.call('slide',{runId:live.runId,revision:live.revision,slide:2});
  await dialog.locator('[data-landscape-page]').filter({hasText:'Folie 2 / 2'}).waitFor({timeout:15000});
  await phone.waitForFunction(()=>document.querySelector('#landscape-view img')?.naturalWidth===1600);
  assert.equal(await phone.evaluate(()=>window.savedLandscapeClose===document.querySelector('[data-landscape-close]')),true);
  await phone.screenshot({path:`output/querformat-${name}.png`});
  await close.click();await closed();assert.equal(await dialog.locator('img').count(),0);
  // Unsaved ratings survive opening, live updates and closing the viewer.
  await phone.locator('.bottom-nav [data-tab=talks]').click();await phone.locator(`[data-talk="${speaker.id}"]`).click();await phone.locator('[name=guess0]').fill('Mein ungespeicherter Tipp');
  await phone.locator('[data-action=landscape-open]').click();await opened();
  await speaker.call();live=speaker.state.livePresentation;
  await speaker.call('timer',{runId:live.runId,revision:live.timer.revision,command:'start'});
  await dialog.locator('[data-countdown-state]').filter({hasText:'Läuft'}).waitFor({timeout:15000});
  await speaker.call('slide',{runId:live.runId,revision:live.revision,slide:1});
  await dialog.locator('[data-landscape-page]').filter({hasText:'Folie 1 / 2'}).waitFor({timeout:15000});
  await phone.keyboard.press('Escape');await closed();assert.equal(await phone.locator('[name=guess0]').inputValue(),'Mein ungespeicherter Tipp');
  await phone.locator('[data-action=landscape-open]').click();await opened();
  for(const [width,height]of [[320,568],[390,844],[844,390],[1280,720]]){
   await phone.setViewportSize({width,height});
   const geometry=await close.evaluate(el=>{const b=el.getBoundingClientRect(),frame=el.closest('.landscape-frame');return{left:b.left,top:b.top,right:b.right,bottom:b.bottom,width:innerWidth,height:innerHeight,matrix:getComputedStyle(frame).transform,overflow:document.documentElement.scrollWidth>innerWidth};});
   assert.ok(geometry.left>=0&&geometry.top>=0&&geometry.right<=geometry.width+1&&geometry.bottom<=geometry.height+1,JSON.stringify(geometry));assert.equal(geometry.overflow,false);
   assert.match(geometry.matrix,width<height?/matrix\(0, 1, -1, 0,/:/matrix\(1, 0, 0, 1,/);
  }
  await phone.screenshot({path:`output/querformat-desktop-${name}.png`});await phone.setViewportSize(device.viewport);
  // The independently-rendered dialog stays open and follows a new presenter.
  await admin.call('present',{targetId:second.id});await dialog.locator('[data-landscape-speaker]').filter({hasText:'Berta'}).waitFor({timeout:15000});
  assert.equal(await phone.locator('#modal').evaluate(el=>el.open),false);
  // A broken connection never removes or disables the exit button.
  await phone.route('**/api.php?*',route=>route.abort());
  await dialog.locator('[data-landscape-connection]').filter({hasText:'Verbindung unterbrochen'}).waitFor({timeout:15000});await close.click();await closed();
  assert.equal(await phone.locator('[name=guess0]').inputValue(),'Mein ungespeicherter Tipp');
  await phone.unroute('**/api.php?*');await phone.locator('[data-action=landscape-open]').click();await opened();
  await admin.call('present',{targetId:null});await closed();assert.equal(await dialog.locator('img').count(),0);
  assert.equal(await phone.locator('[name=guess0]').inputValue(),'Mein ungespeicherter Tipp');
  // Session revocation clears the full-screen slide without a manual refresh.
  await admin.call('present',{targetId:speaker.id});const revokedPhone=await pageFor(revoked);await revokedPhone.goto(app.url);await revokedPhone.locator('#view-landscape').click();
  await admin.call('reset-user-password',{targetId:revoked.id,adminPassword:password,temporaryPassword:'Neue vorlaeufige Ansicht 2026!',repeatPassword:'Neue vorlaeufige Ansicht 2026!'});
  await revokedPhone.waitForFunction(()=>!document.querySelector('#landscape-view').open&&document.querySelectorAll('#landscape-view img').length===0,{},{timeout:15000});
  await phone.locator('[data-action=landscape-open]').waitFor({timeout:15000});await phone.locator('[data-action=landscape-open]').click();await opened();
  await admin.call('reveal',{confirmation:'AUFLÖSEN'});await closed();await phone.locator('.podium').waitFor({timeout:15000});
  console.log(`${name}: button-only landscape, close/Escape, slide/timer sync, stable controls, dirty rating, portrait/landscape/desktop bounds, presenter change, offline exit, pause/reveal and revoked session passed`);
 }finally{await browser?.close();await app.close();}
}
assert.deepEqual(errors,[]);
