import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const password='Sichtbarkeit Test 2026!';
for(const [name,engine,device] of [['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']],['desktop',chromium,{viewport:{width:1280,height:900}}]]){
 const app=await server({seedPresentations:false});
 const browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
 try{
  const ctx=await browser.newContext(device),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  let writes=0;page.on('request',r=>{if(r.method()==='POST')writes++;});
  async function checkFields(form){
   await page.locator(form+' .password-toggle').first().waitFor();
   for(const wrapper of await page.locator(form+' .password-field').all()){
    const input=wrapper.locator('input'),toggle=wrapper.locator('button'),before=writes;
    await input.fill(password);const originalName=await input.getAttribute('name'),originalAutocomplete=await input.getAttribute('autocomplete');
    assert.equal(await input.getAttribute('type'),'password');await toggle.click();
    assert.equal(await input.getAttribute('type'),'text');assert.equal(await input.inputValue(),password);assert.equal(await toggle.getAttribute('aria-pressed'),'true');
    assert.equal(await toggle.getAttribute('aria-controls'),await input.getAttribute('id'));
    assert.equal(await input.getAttribute('name'),originalName);assert.equal(await input.getAttribute('autocomplete'),originalAutocomplete);
    await toggle.click();assert.equal(await input.getAttribute('type'),'password');assert.equal(await input.inputValue(),password);assert.equal(writes,before);
   }
  }
  await page.goto(app.url);await checkFields('#setup-form');
  await page.locator('#setup-form [name=name]').fill('Zentrale');await page.locator('#setup-form button.primary').click();await page.locator('[data-tab=users]').waitFor();
  const admin=app.client();await admin.call();await admin.call('login',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guestCtx=await browser.newContext(device),guestPage=await guestCtx.newPage();
  // Reuse the UI page without its admin cookies for registration.
  await ctx.clearCookies();await page.goto(app.url);await page.locator('#name-form [name=name]').fill('Sichtbarer Gast');await page.locator('#name-form button').click();
  await checkFields('#auth-form');await page.screenshot({path:'.runtime/password-visibility-'+name+'.png'});
  await page.locator('[name=registrationPin]').fill('0427');await page.locator('[name=isPresenter]').selectOption('no');await page.locator('#auth-form button.primary').click();await page.locator('.bottom-nav').waitFor();
  const guest=app.client();await guest.call();await guest.call('login',{name:'Sichtbarer Gast',password});
  const temp='Vorlaeufiges Test 2026!';await admin.call('reset-user-password',{targetId:guest.state.me.id,adminPassword:password,temporaryPassword:temp,repeatPassword:temp});
  await page.reload();await page.locator('#name-form [name=name]').fill('Sichtbarer Gast');await page.locator('#name-form button').click();await checkFields('#auth-form');
  await page.locator('#auth-form [name=password]').fill(temp);await page.locator('#auth-form button.primary').click();await checkFields('#change-password-form');
  await page.locator('[name=currentPassword]').fill(temp);await page.locator('#change-password-form button.primary').click();await page.locator('#auth-form').waitFor();
  await page.locator('#auth-form [name=password]').fill(password);await page.locator('#auth-form button.primary').click();await page.locator('.bottom-nav').waitFor();
  const [cookie,value]=admin.cookie.split('=');await guestCtx.addCookies([{name:cookie,value,url:app.url}]);await guestPage.goto(app.url);await guestPage.locator('[data-tab=users]').click();await guestPage.locator('[data-user="'+guest.state.me.id+'"]').click();await guestPage.locator('[data-reset-password]').click();
  assert.equal(await guestPage.locator('#reset-user-password-form .password-toggle').count(),3);
  await guestPage.locator('#reset-user-password-form .password-toggle').first().click();assert.equal(await guestPage.locator('[name=temporaryPassword]').getAttribute('type'),'text');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  console.log(name+': masked defaults, independent toggles, no accidental submit, setup/registration/login/password change/admin reset passed');
 }finally{await browser.close();await app.close();}
}
