import assert from 'node:assert/strict';import {server}from'./support.mjs';import{chromium,webkit,devices}from'../.runtime/browser-test/package/index.mjs';
const password='Adminwechsel Browser 2026!';
for(const[name,engine,device]of[['iphone',webkit,devices['iPhone 13']],['android',chromium,devices['Pixel 7']]]){
 const app=await server();let browser;const errors=[];
 try{
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});const adminId=admin.state.me.id;await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guest=app.client();await guest.call();await guest.call('register',{name:'Fabian',password,registrationPin:'0427'});const guestId=guest.state.me.id;
  browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
  async function pageFor(c){const context=await browser.newContext(device);const[key,value]=c.cookie.split('=');await context.addCookies([{name:key,value,url:app.url}]);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(app.url);return page;}
  const control=await pageFor(admin),target=await pageFor(guest);
  await control.locator('[data-tab=users]').click();await control.locator(`[data-user="${guestId}"]`).click();const checkbox=control.locator(`[data-admin-role="${guestId}"]`);
  await checkbox.click();await control.locator('#modal [data-close]').click();assert.equal(await checkbox.isChecked(),false);
  await checkbox.click();await control.locator('#admin-role-form input').fill('falsch');await control.locator('#admin-role-form button.primary').click();await control.locator('[data-dialog-error]').filter({hasText:'Admin-Kennwort stimmt nicht'}).waitFor();
  await control.locator('#admin-role-form input').fill(password);await control.locator('#admin-role-form button.primary').click();await control.waitForFunction(id=>document.querySelector(`[data-admin-role="${id}"]`)?.checked,guestId);
  await target.locator('#auth-form input[name=password]').waitFor({timeout:15000});await target.locator('#auth-form input[name=password]').fill(password);await target.locator('#auth-form button.primary').click();await target.locator('[data-tab=users]').click();
  await target.locator(`[data-user="${adminId}"]`).click();await target.locator(`[data-admin-role="${adminId}"]`).click();await target.locator('#admin-role-form input').fill(password);await target.locator('#admin-role-form button.primary').click();
  await control.locator('#auth-form').waitFor({timeout:15000});
  await target.locator('[data-action=back-users]').click();await target.locator(`[data-user="${guestId}"]`).click();assert.equal(await target.locator(`[data-admin-role="${guestId}"]`).isDisabled(),true);
  await target.screenshot({path:`output/admin-rolle-${name}.png`});assert.deepEqual(errors,[]);console.log(name+': checkbox, cancel, visible password error, full admin login, revoke old admin sessions and last-admin guard passed');
 }finally{await browser?.close();await app.close();}
}
