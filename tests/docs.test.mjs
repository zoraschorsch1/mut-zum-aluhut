import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {server,request} from './support.mjs';

const password='Private Kennwoerter stehen nie in der Doku 2026!';
const temporaryPassword='Vorlaeufiges Doku Testkennwort 2026!';
const setupToken='PRIVATE-DOCS-SETUP-KEY-NOT-FOR-OUTPUT-123456';
const marker='id="datenmodell"';
async function prepare(t) {
  const app=await server({config:{setup_token:setupToken}});t.after(()=>app.close());
  const admin=app.client(),guest=app.client();
  await admin.call();await admin.call('setup',{name:'Private Adminidentitaet',password});
  await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  await admin.call('pools',{kind:'words',terms:['PRIVATE-DOC-WORD-ONE','PRIVATE-DOC-WORD-TWO','PRIVATE-DOC-WORD-THREE']});
  await guest.call();await guest.call('register',{name:'Private Gastidentitaet',password,registrationPin:'0427'});
  return {app,admin,guest};
}
async function docs(app,client,status,path='/docs',method='GET') {
  const response=await request(app.url+path,{method,headers:client?{Cookie:client.cookie}:{}});
  assert.equal(response.status,status,path);
  const html=await response.text();
  if(status!==200)assert.ok(!html.includes(marker),'Denied requests must not contain documentation');
  return {response,html};
}

test('Doku: anonyme Zugriffe, Methoden und direkte Umgehungspfade liefern keinen Inhalt',async t=>{
  const app=await server();t.after(()=>app.close());
  for(const path of ['/docs','/docs/','/docs?admin=1&authenticated=true']) {
    const {response,html}=await docs(app,null,401,path);
    assert.match(html,/Bitte melde dich/);
    assert.match(response.headers.get('cache-control'),/private.*no-store/);
    assert.equal(response.headers.get('vary'),'Cookie');
    assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  }
  for(const method of ['POST','PUT','DELETE','OPTIONS']) {
    const {response}=await docs(app,null,405,'/docs',method);
    assert.equal(response.headers.get('allow'),'GET, HEAD');
  }
  assert.equal((await docs(app,null,401,'/docs','HEAD')).html,'');
  for(const path of ['/docs-content.php','/app/docs.php','/app/docs-content.php','/docs/index.html','/docs/index.php','/index.php/docs','/docs/source','/docs/api.php']) {
    await docs(app,null,404,path);
  }
});

test('Doku: Gäste und Admins erhalten dieselbe private Lesefassung ohne Live-Daten und ohne zusätzliche Anmeldung',async t=>{
  const {app,admin,guest}=await prepare(t);
  const before=app.fixture({action:'account-meta',name:'Private Gastidentitaet'}).login_count;
  const a=await docs(app,admin,200),g=await docs(app,guest,200,'/docs/');
  assert.equal(a.html,g.html);
  assert.ok(g.html.includes(marker));assert.match(g.html,/Argon2id/);
  assert.match(g.response.headers.get('content-type'),/text\/html; charset=utf-8/);
  assert.match(g.response.headers.get('cache-control'),/private.*no-store/);
  for(const secret of [password,setupToken,'Private Adminidentitaet','Private Gastidentitaet',...guest.state.me.words,guest.state.csrf])assert.ok(!g.html.includes(secret));
  assert.equal((await docs(app,guest,200,'/docs','HEAD')).html,'');
  assert.equal(app.fixture({action:'account-meta',name:'Private Gastidentitaet'}).login_count,before);
  await guest.call('logout',{});await docs(app,guest,401);
});

test('Doku: Ablauf, Kennwortreset, Pflichtwechsel, Kontolöschung und Komplettreset entziehen Zugriff',async t=>{
  const {app,admin,guest}=await prepare(t);
  app.fixture({action:'age-session',sid:guest.sid,field:'last_activity',seconds:21601});
  await docs(app,guest,401);
  await guest.call();await guest.call('login',{name:'Private Gastidentitaet',password});
  const id=guest.state.me.id;
  await admin.call('reset-user-password',{targetId:id,adminPassword:password,temporaryPassword,repeatPassword:temporaryPassword});
  await docs(app,guest,401);
  await guest.call();await guest.call('login',{name:'Private Gastidentitaet',password:temporaryPassword});
  await docs(app,guest,403);
  const replacement='Ein neues privates Doku Kennwort 2026!';
  await guest.call('change-password',{currentPassword:temporaryPassword,newPassword:replacement,repeatPassword:replacement});
  await docs(app,guest,401);
  await guest.call('login',{name:'Private Gastidentitaet',password:replacement});await docs(app,guest,200);
  await admin.call('delete-user',{targetId:id,confirmName:'Private Gastidentitaet'});await docs(app,guest,401);
  await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});await docs(app,admin,401);
});

test('Doku: öffentliche HTTPS-Konfiguration und Host-Prüfung gelten auch für den neuen Einstieg',async t=>{
  const app=await server({local:false,https:true,config:{public_origin:'https://party.example',setup_token:setupToken}});t.after(()=>app.close());
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password,setupToken});
  const response=await request(app.url+'/docs',{headers:{Host:'party.example',Cookie:admin.cookie}});
  assert.equal(response.status,200);assert.match(await response.text(),/id="architektur"/);
  assert.match(response.headers.get('strict-transport-security'),/max-age=/);
  const hostile=await request(app.url+'/docs',{headers:{Host:'evil.example',Cookie:admin.cookie}});
  assert.equal(hostile.status,421);assert.ok(!(await hostile.text()).includes(marker));
});

test('Doku-Referenz enthält alle API-Schreibaktionen und alle Datenbanktabellen',async()=>{
  const content=await readFile(new URL('../app/docs-content.php',import.meta.url),'utf8');
  const api=await readFile(new URL('../public/api.php',import.meta.url),'utf8');
  const bootstrap=await readFile(new URL('../app/bootstrap.php',import.meta.url),'utf8');
  for(const [,action] of api.matchAll(/case '([^']+)':/g))assert.ok(content.includes(`<code>${action}</code>`),`Missing API action: ${action}`);
  for(const [,table] of bootstrap.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g))assert.ok(content.includes(`<code>${table}</code>`),`Missing table: ${table}`);
});
