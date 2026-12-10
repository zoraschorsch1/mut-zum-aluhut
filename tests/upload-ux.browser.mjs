import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const app=await server({seedPresentations:false}),password='Dateiauswahl Test 2026!';
try {
 const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 for(const [name,engine,device] of [['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']],['desktop',chromium,{viewport:{width:1280,height:900}}]]) {
  const guest=app.client();await guest.call();await guest.call('register',{name:'Picker '+name,password,registrationPin:'0427',isPresenter:true});
  const browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
  try {
   const context=await browser.newContext(device);const [cookie,value]=guest.cookie.split('=');await context.addCookies([{name:cookie,value,url:app.url}]);
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   let attempts=0,fail=true,release;
   await page.route('**/upload.php',async route=>{attempts++;if(fail){fail=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Test: Verbindung unterbrochen'})});}else{await new Promise(resolve=>{release=resolve;});await route.continue();}});
   await page.goto(app.url);await page.locator('.bottom-nav [data-tab=profile]').click();
   const input=page.locator('#presentation-file');
   assert.equal(await input.getAttribute('capture'),null);assert.equal(await input.getAttribute('accept'),'.pdf,application/pdf');
   async function choose(selector,file){const chooser=page.waitForEvent('filechooser');if(device.isMobile)await page.locator(selector).tap();else await page.locator(selector).click();await (await chooser).setFiles(file);}
   await choose('[data-action=choose-presentation]',{name:'falsch.txt',mimeType:'text/plain',buffer:Buffer.from('keine Präsentation')});
   assert.equal(attempts,0);assert.equal(await input.evaluate(el=>el.files.length),0);
   await choose('[data-action=choose-presentation]',{name:'Vortrag.PDF',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nTestinhalt')});
   await page.locator('#presentation-file-name').filter({hasText:'Verbindung unterbrochen'}).waitFor();
   assert.equal(attempts,1);assert.equal(await input.evaluate(el=>el.files[0].name),'Vortrag.PDF');
   const second=page.waitForRequest(r=>r.url().endsWith('/upload.php'));
   await page.locator('#upload-retry').click();await second;
   assert.equal(await input.isDisabled(),true);assert.equal(await page.locator('#upload-retry').isVisible(),false);
   await page.locator('#upload-form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
   assert.equal(attempts,2);release();
   await page.locator('.upload-status').filter({hasText:'wartet auf Aufbereitung'}).waitFor();
   assert.equal(await input.evaluate(el=>el.files.length),0);
   app.fixture({action:'presentation-ready',id:guest.state.me.id});await page.reload();await page.locator('.bottom-nav [data-tab=profile]').click();
   await page.unroute('**/upload.php');
   const uploaded=page.waitForResponse(r=>r.url().endsWith('/upload.php')&&r.request().method()==='POST');
   await choose('label[for=presentation-file]',{name:'Neue Version.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nTestinhalt')});
   assert.equal((await uploaded).status(),200);await page.locator('.upload-status').filter({hasText:'wartet auf Aufbereitung'}).waitFor();
   app.fixture({action:'presentation-ready',id:guest.state.me.id});await page.reload();await page.locator('.bottom-nav [data-tab=profile]').click();
   await page.locator('[name=title]').fill('Geänderter Titel');
   await choose('[data-action=choose-presentation]',{name:'Entwurf.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nEntwurf')});
   assert.equal(await page.locator('[name=title]').inputValue(),'Geänderter Titel');
   await page.locator('#profile-form button.primary').click();
   await page.locator('.upload-status').filter({hasText:'wartet auf Aufbereitung'}).waitFor();
   assert.equal(await page.locator('[name=title]').inputValue(),'Geänderter Titel');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
   console.log(name+': document filters, PDF-only automatic upload, retry, duplicate prevention, replacement and profile draft passed');
  } finally {await browser.close();}
 }
} finally {await app.close();}
