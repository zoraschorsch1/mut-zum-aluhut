// Optional real-browser regression: node --test tests/browser-reset.mjs
// Set PLAYWRIGHT_CORE_PATH to playwright-core/index.mjs and CHROME_BINARY if needed.
// The browser and every PHP/SQLite instance are disposable; never use live data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {server} from './support.mjs';

const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_CORE_PATH || resolve('.runtime/browser-test/package/index.mjs')));
const executablePath=process.env.CHROME_BINARY || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const password='F7!q9#Za';
const setupToken='Browser-Test-Einrichtungsschluessel-2026';

for(const [label,width,height] of [['mobile',390,844],['desktop',1280,900]]) {
  test(`WebGUI ${label}: sichtbare Fehler, Versuchslimit und beide Reset-Abläufe`,async t=>{
    const app=await server({config:{setup_token:setupToken}});t.after(()=>app.close());
    const browser=await chromium.launch({executablePath,headless:true});t.after(()=>browser.close());
    const context=await browser.newContext({viewport:{width,height},extraHTTPHeaders:{'X-Test-Client-IP':'198.51.100.89'}});
    const page=await context.newPage();
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    let resetRequests=0;
    page.on('request',request=>{if(/action=(reset|factory-reset)$/.test(request.url()))resetRequests++;});
    const submit=async(form)=>page.locator(`${form} button:not([type]), ${form} button[type=submit]`).click();
    const feedback=page.locator('#modal [data-dialog-error]');
    async function visibleError(expected) {
      await page.waitForFunction(text=>{
        const el=document.querySelector('#modal [data-dialog-error]');
        return el && !el.hidden && el.textContent.includes(text);
      },expected);
      assert.ok(await feedback.isVisible());
      assert.equal(await feedback.evaluate(el=>{
        const box=el.getBoundingClientRect();
        return el.closest('dialog').matches(':modal') && document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)===el;
      }),true,'Feedback must be above the backdrop and inside the viewport');
      assert.equal(await page.locator('#modal').evaluate(el=>el.open),true);
      await page.waitForFunction(()=>!document.body.classList.contains('saving'));
    }
    await page.goto(app.url);
    await page.locator('#setup-form input[name=name]').fill('Zentrale');
    await page.locator('#setup-form input[name=password]').fill(password);
    await page.locator('#setup-form input[name=repeat]').fill(password);
    await page.locator('#setup-form input[name=setupToken]').fill(setupToken);
    await submit('#setup-form');
    await page.locator('#registration-pin-form input').fill('0427');await submit('#registration-pin-form');
    await page.locator('[data-action=confirm-test-evening]').click();await submit('#test-evening-form');
    await page.waitForFunction(()=>!document.querySelector('#modal').open);
    assert.equal(app.fixture({action:'reset-inspect'}).users,5);

    await page.locator('[data-action=confirm-reset]').click();
    await page.locator('#reset-form input[name=password]').fill(password);
    await page.locator('#reset-form input[name=confirmation]').fill('falscher Text');
    for(let i=0;i<10;i++) {await submit('#reset-form');await visibleError('Bitte gib ZURÜCKSETZEN ein.');}
    assert.equal(resetRequests,0,'Invalid confirmation must not consume server attempts');
    await page.locator('#reset-form input[name=confirmation]').fill(' zurücksetzen ');
    await page.locator('#reset-form input[name=password]').fill('Falsches Kennwort');
    for(let i=0;i<8;i++) {await submit('#reset-form');await visibleError('Das Admin-Kennwort stimmt nicht.');}
    await page.locator('#reset-form input[name=password]').fill(password);
    await submit('#reset-form');await visibleError('Zu viele Versuche.');
    assert.equal(app.fixture({action:'reset-inspect'}).users,5);
    await page.screenshot({path:resolve(`.runtime/reset-error-${label}.png`)});
    app.fixture({action:'expire-limits'});
    await submit('#reset-form');
    await page.waitForFunction(()=>!document.querySelector('#modal').open);
    assert.equal(app.fixture({action:'reset-inspect'}).users,1);
    assert.equal(await page.locator('[data-action=confirm-reset]').count(),1);

    await page.locator('[data-action=confirm-factory-reset]').click();
    await page.locator('#factory-reset-form input[name=confirmation]').fill(' Alles löschen ');
    await page.locator('#factory-reset-form input[name=password]').fill(password);
    await page.locator('#factory-reset-form input[name=setupToken]').fill('Falscher Schlüssel');
    await submit('#factory-reset-form');await visibleError('Bitte bestätige den Einrichtungsschlüssel.');
    assert.equal(app.fixture({action:'reset-inspect'}).users,1);
    await page.locator('#factory-reset-form input[name=setupToken]').fill(setupToken);
    await submit('#factory-reset-form');
    await page.locator('#setup-form').waitFor();
    assert.equal(app.fixture({action:'reset-inspect'}).users,0);
    await page.locator('#setup-form input[name=name]').fill('Neue Zentrale');
    await page.locator('#setup-form input[name=password]').fill(password);
    await page.locator('#setup-form input[name=repeat]').fill(password);
    await page.locator('#setup-form input[name=setupToken]').fill(setupToken);
    await submit('#setup-form');await page.locator('[data-action=confirm-reset]').waitFor();
    assert.equal(app.fixture({action:'reset-inspect'}).users,1);
    assert.deepEqual(errors,[]);
  });
}
