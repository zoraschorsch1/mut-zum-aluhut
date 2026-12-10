import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
for(const [name,engine,device] of [['desktop',chromium,{viewport:{width:1440,height:1000}}],['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const page=await browser.newPage(device),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(resolve('aufnahme-entwuerfe.html')).href);
  assert.equal(await page.locator('.design').count(),10);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  for(let i=1;i<=10;i++){
   const card=page.locator('#design-'+i);await card.locator('[data-act="next"]').click();
   assert.equal(await card.locator('.phone').getAttribute('data-stage'),'ready');
   await card.locator('[data-act="next"]').click();assert.equal(await card.locator('.phone').getAttribute('data-stage'),'recording');
   await card.locator('[data-act="next"]').click();await card.locator('[data-act="play"]').click();
   await card.locator('[data-act="save"]').click();assert.equal(await card.locator('.phone').getAttribute('data-stage'),'success');
  }
  await page.locator('[data-all="intro"]').click();
  for(const card of await page.locator('.phone').all())assert.equal(await card.evaluate(el=>el.scrollWidth>el.clientWidth),false);
  if(name==='desktop')await page.screenshot({path:'output/aufnahme-entwuerfe-uebersicht.png',fullPage:true});
  if(name==='iphone')await page.locator('#design-1').screenshot({path:'output/aufnahme-entwurf-01.png'});
  assert.deepEqual(errors,[]);console.log(name+': all 10 designs, steps, no horizontal overflow or JS errors');
 }finally{await browser.close();}
}
