import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Bingo Schalter 2026!';
for(const[name,engine,device]of[['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']],['desktop',chromium,{viewport:{width:1280,height:950}}]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client(),guest=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  await guest.call();await guest.call('register',{name:'Gast',password,registrationPin:'0427'});
  const errors=[];
  async function pageFor(client){const ctx=await browser.newContext(device);const[key,value]=client.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(app.url);return page;}
  const panel=await pageFor(admin);await panel.locator('[data-action=toggle-bingo]').click();await panel.locator('[data-bingo-settings]').getByRole('button',{name:'Bingo erlauben'}).waitFor();await admin.call();assert.equal(admin.state.event.bingoOpen,false);await panel.close();
  const page=await pageFor(guest),nav=page.locator('nav [data-tab=bingo]');await page.locator('nav').waitFor();
  assert.equal(await page.locator('[data-tab=bingo]').count(),0);assert.equal(await page.getByText('Bingo-Felder',{exact:true}).count(),0);
  assert.equal(await page.locator('nav button').count(),3);
  await admin.call('bingo-settings',{open:true});await nav.waitFor({timeout:12000});await nav.click();
  await page.locator('[data-bingo="0"]').click();await page.locator('[data-bingo="0"][aria-pressed=true]').waitFor();
  await admin.call('bingo-settings',{open:false});await nav.waitFor({state:'detached',timeout:12000});
  assert.equal(await page.locator('.bingo-board').count(),0);assert.equal(await page.locator('[data-tab=bingo]').count(),0);
  await page.getByText('Die Lage ist verdächtig.',{exact:true}).waitFor();
  await admin.call('bingo-settings',{open:true});await nav.waitFor({timeout:12000});await nav.click();assert.equal(await page.locator('[data-bingo="0"]').getAttribute('aria-pressed'),'true');
  await page.locator('nav [data-tab=profile]').click();await page.locator('[name=title]').fill('Ungespeicherter Entwurf');
  await admin.call('bingo-settings',{open:false});await nav.waitFor({state:'detached',timeout:12000});assert.equal(await page.locator('[name=title]').inputValue(),'Ungespeicherter Entwurf');
  await admin.call('bingo-settings',{open:true});await nav.waitFor({timeout:12000});assert.equal(await page.locator('[name=title]').inputValue(),'Ungespeicherter Entwurf');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  console.log(name+': admin switch, navigation/home hidden, active bingo closes on poll, re-enable preserves card, unsaved profile remains intact');
 }finally{await browser.close();await app.close();}
}
