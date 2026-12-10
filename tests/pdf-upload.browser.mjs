import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='PDF Auswahl 2026!';
for(const[name,engine,device]of[['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']],['desktop',chromium,{viewport:{width:1280,height:950}}]]){
 const app=await server({seedPresentations:false}),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  for(const separate of[false,true]){
   const guest=app.client();await guest.call();await guest.call('register',{name:'Gast '+separate,password,registrationPin:'0427'});app.fixture({action:'presentation-ready',id:guest.state.me.id});await guest.call();const original=guest.state.me.presentation.upload.id;
   const ctx=await browser.newContext(device),[key,value]=guest.cookie.split('=');await ctx.addCookies([{name:key,value,url:app.url}]);
   const page=await ctx.newPage(),errors=[],uploads=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().endsWith('/upload.php'))uploads.push(r);});await page.goto(app.url+(separate?'/presentation-upload':''));if(!separate)await page.locator('nav [data-tab=profile]').click();
   const input=page.locator(separate?'#native-deck':'#presentation-file');assert.equal(await input.getAttribute('accept'),'.pdf,application/pdf');
   const choose=async file=>{const chooser=page.waitForEvent('filechooser');await page.locator(separate?'#native-deck':'[data-action=choose-presentation]').click();await(await chooser).setFiles(file);};
   for(const name of['Vortrag.pptx','Vortrag.ppt']){await choose({name,mimeType:'application/octet-stream',buffer:Buffer.from('PK\x03\x04test')});assert.equal(uploads.length,0);assert.equal(await page.locator('#confirm-pptx-conversion').count(),0);}
   await choose({name:'Zu gross.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(41943041,32)});assert.equal(uploads.length,0);await guest.call();assert.equal(guest.state.me.presentation.upload.id,original);
   const data=Buffer.alloc(name==='desktop'?20971521:100,32);data.write('%PDF-1.4\n');
   const response=page.waitForResponse(r=>r.url().endsWith('/upload.php'));await choose({name:'Vortrag.PDF',mimeType:'application/pdf',buffer:data});assert.equal((await response).status(),200);
   assert.equal(uploads.length,1);assert.equal(uploads[0].headers()['x-file-type'],'pdf');assert.equal(uploads[0].headers()['x-presentation-conversion'],undefined);
   assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await ctx.close();
   console.log(name+' '+(separate?'separate':'profile')+': PDF-only picker, PPT/PPTX rejected without dialog/upload, >40MiB rejected, valid PDF auto-upload passed');
  }
 }finally{await browser.close();await app.close();}
}
