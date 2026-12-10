import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const app=await server({seedPresentations:false}),password='Native Upload Tests 2026!';
try{
 const admin=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 const cases=[['iphone-webkit',webkit,devices['iPhone 13']],['android-chrome',chromium,devices['Pixel 7']],['desktop-chrome',chromium,{viewport:{width:1280,height:900}}]];
 for(const [name,engine,device] of cases){
  const c=app.client();await c.call();await c.call('register',{name:'Test '+name,password,registrationPin:'0427',isPresenter:true});
  const browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
  try{
   const context=await browser.newContext(device);const [cookie,value]=c.cookie.split('=');await context.addCookies([{name:cookie,value,url:app.url}]);
   const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   let attempts=0;
   if(name==='android-chrome')await page.route('**/upload.php',async route=>{
    attempts++;
    if(attempts===1)await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Test: Upload unterbrochen'})});
    else await route.continue();
   });
   await page.goto(app.url+'/presentation-upload');assert.equal(await page.locator('script[src*="app.js"]').count(),0);
   const input=page.locator('#native-deck');const style=await input.evaluate(el=>({opacity:getComputedStyle(el).opacity,position:getComputedStyle(el).position,height:el.getBoundingClientRect().height}));
   assert.equal(style.opacity,'1');assert.equal(style.position,'static');assert.ok(style.height>=44);
   const chooser=page.waitForEvent('filechooser');if(device.isMobile)await input.tap();else await input.click();
   await (await chooser).setFiles({name:'Vortrag.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nTest')});
   if(name==='android-chrome'){
    await page.locator('#upload-feedback').filter({hasText:'Test: Upload unterbrochen'}).waitFor();
    assert.equal(attempts,1);assert.equal(await input.isDisabled(),false);
    await page.locator('button[type=submit]').click();
   }
   await page.locator('#upload-feedback').filter({hasText:'PDF gespeichert'}).waitFor();
   assert.equal(await page.locator('button[type=submit]').isVisible(),false);
   assert.equal(await input.getAttribute('capture'),null);
   assert.equal(await input.getAttribute('accept'),'.pdf,application/pdf');
   await page.screenshot({path:'.runtime/upload-page-'+name+'.png'});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
   console.log(name+': visible native control opens chooser and authenticated upload succeeds');
  }finally{await browser.close();}
 }
 // Even with scripts disabled the OS chooser must be accessible.
 const c=app.client();await c.call();await c.call('register',{name:'Ohne Scripts',password,registrationPin:'0427',isPresenter:true});
 const browser=await webkit.launch({headless:true});try{
  const ctx=await browser.newContext({...devices['iPhone 13'],javaScriptEnabled:false});const [name,value]=c.cookie.split('=');await ctx.addCookies([{name,value,url:app.url}]);
  const page=await ctx.newPage();await page.goto(app.url+'/presentation-upload');const chooser=page.waitForEvent('filechooser');await page.locator('#native-deck').tap();await chooser;assert.equal(await page.locator('button[type=submit]').isDisabled(),true);console.log('WebKit: native chooser also opens with JavaScript disabled');
 }finally{await browser.close();}
}finally{await app.close();}

