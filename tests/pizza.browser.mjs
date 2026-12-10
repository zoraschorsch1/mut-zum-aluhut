import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Pizza Testabend 2026!';await mkdir('output/pizza',{recursive:true});
for(const [name,engine,device] of [['desktop',chromium,{viewport:{width:1100,height:950}}],['android',chromium,devices['Pixel 7']],['iphone',webkit,devices['iPhone 13']]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client(),guest=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});await guest.call();await guest.call('register',{name:'Alex',password,registrationPin:'0427'});
  async function pageFor(client){const ctx=await browser.newContext({...device,deviceScaleFactor:1});const[k,v]=client.cookie.split('=');await ctx.addCookies([{name:k,value:v,url:app.url}]);return ctx.newPage();}
  const control=await pageFor(admin),page=await pageFor(guest),errors=[];for(const p of [control,page])p.on('pageerror',e=>errors.push(e.message));
  await control.goto(app.url);await page.goto(app.url);await page.locator('.bottom-nav').waitFor();
  await page.locator('.bottom-nav [data-tab=profile]').click();await page.locator('#profile-form [name=title]').fill('Ungespeicherter Entwurf');await page.locator('.bottom-nav [data-tab=home]').click();await page.locator('#modal[open]').waitFor();
  await control.locator('[data-pizza-enabled]').click();await page.locator('#pizza-order-form').waitFor({timeout:15000});assert.equal(await page.locator('#modal[open]').count(),0);
  assert.equal(await page.locator('.bottom-nav').count(),0);assert.equal(await control.locator('[data-pizza-enabled]').getAttribute('aria-pressed'),'true');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#toast')).opacity==='0');await page.screenshot({path:`output/pizza/spieler-${name}.png`,fullPage:true});
  // Required controls and drafts survive normal polling.
  await page.locator('#pizza-order-form button').click();assert.equal(await page.locator('#pizza-order-form').count(),1);
  await page.locator('[name=size][value=large]').check();await page.locator('[name=wish]').fill('Salami, extra Käse');
  await page.waitForResponse(r=>r.url().includes('action=state'));assert.equal(await page.locator('[name=wish]').inputValue(),'Salami, extra Käse');
  await page.locator('#pizza-order-form button').click();await page.locator('.bottom-nav').waitFor();await page.reload();await page.locator('.bottom-nav').waitFor();
  await control.locator('.pizza-order-row').filter({hasText:'Salami, extra Käse'}).waitFor({timeout:15000});
  const sam=app.client();await sam.call();await sam.call('register',{name:'Sam',password,registrationPin:'0427'});await sam.call('pizza-order',{size:'small',wish:'Margherita',generation:sam.state.event.generation,revision:0});
  const mia=app.client();await mia.call();await mia.call('register',{name:'Mia',password,registrationPin:'0427'});
  await control.locator('.pizza-admin .notice').filter({hasText:'Mia'}).waitFor({timeout:15000});await control.locator('.pizza-order-row').filter({hasText:'Margherita'}).waitFor();
  await control.setViewportSize({width:device.viewport.width,height:1400});await control.locator('.pizza-admin').screenshot({path:`output/pizza/admin-${name}.png`});
  await page.locator('.bottom-nav [data-tab=profile]').click();await page.locator('[name=size][value=small]').check();await page.locator('[name=wish]').fill('Funghi');await page.locator('#pizza-order-form button').click();await guest.call();assert.equal(guest.state.pizza.order.wish,'Funghi');
  await page.locator('.bottom-nav [data-tab=profile]').click();await page.locator('[name=size][value=none]').check();assert.equal(await page.locator('[name=wish]').isVisible(),false);assert.equal(await page.locator('[name=wish]').isDisabled(),true);
  await page.locator('[name=size][value=large]').check();assert.equal(await page.locator('[name=wish]').isVisible(),true);assert.equal(await page.locator('[name=wish]').getAttribute('required'),'');
  await page.locator('[name=size][value=none]').check();await page.locator('#pizza-order-form button').click();await page.locator('.bottom-nav').waitFor();await page.reload();await page.locator('.bottom-nav').waitFor();
  await control.locator('.pizza-order-row').filter({hasText:'Alex'}).filter({hasText:'Keine Pizza'}).waitFor({timeout:15000});assert.match(await control.locator('.pizza-totals').innerText(),/1 Pizzen.*1 möchten nichts bestellen/);assert.match(await control.locator('.pizza-admin .notice').innerText(),/Mia/);
  const waiting=await pageFor(mia);await waiting.goto(app.url);await waiting.locator('[name=wish]').fill('Noch nicht gespeichert');await control.locator('[data-pizza-enabled]').click();await waiting.locator('.bottom-nav').waitFor({timeout:15000});
  await page.reload();await page.locator('.bottom-nav [data-tab=profile]').click();assert.equal(await page.locator('#pizza-order-form').count(),0);assert.ok((await page.locator('#main').innerText()).includes('Ich möchte nichts bestellen'));
  for(const p of [page,control,waiting])assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);console.log(name+': live gate, required form, save/reload, edit, admin list, close with draft, no overflow/errors passed');
 }finally{await browser.close();await app.close();}
}
