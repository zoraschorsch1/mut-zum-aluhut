import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Bingo Wartetimer 2026!';
for(const[name,engine,device]of[['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']],['desktop',chromium,{viewport:{width:1280,height:950}}]]){
 const app=await server(),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});const ctx=await browser.newContext(device),[key,value]=admin.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));let calls=0,release;
  await page.route('**/api.php?action=bingo-settings',async route=>{calls++;if(calls===1)await new Promise(r=>release=r);if(calls===3)await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Test: Verbindung unterbrochen'})});else await route.continue();});
  await page.goto(app.url);const button=page.locator('[data-action=toggle-bingo]');await button.click();assert.equal(await button.isDisabled(),true);assert.match(await button.textContent(),/Wird gespeichert/);
  await button.evaluate(el=>{for(let i=0;i<10;i++)el.dispatchEvent(new MouseEvent('click',{bubbles:true}));});await page.waitForTimeout(3300);assert.equal(calls,1);assert.equal(await button.isDisabled(),true);assert.match(await button.textContent(),/[3-9] s/);release();await page.waitForFunction(()=>!document.querySelector('[data-action=toggle-bingo]').disabled);
  assert.equal(await button.textContent(),'Erlauben');await button.click();await page.waitForFunction(()=>document.querySelector('[data-action=toggle-bingo]').textContent.includes('noch'));
  await button.evaluate(el=>{for(let i=0;i<10;i++)el.dispatchEvent(new MouseEvent('click',{bubbles:true}));});assert.equal(calls,2);assert.equal(await button.isDisabled(),true);await page.waitForFunction(()=>!document.querySelector('[data-action=toggle-bingo]').disabled);
  await button.click();await page.locator('#toast').filter({hasText:'Test: Verbindung unterbrochen'}).waitFor();await page.waitForFunction(()=>!document.querySelector('[data-action=toggle-bingo]').disabled);assert.equal(await button.textContent(),'Sperren');assert.equal(calls,3);assert.deepEqual(errors,[]);
  console.log(name+': busy elapsed timer, 3s minimum cooldown, duplicate clicks blocked even with slow response, failure recovers');
 }finally{await browser.close();await app.close();}
}
