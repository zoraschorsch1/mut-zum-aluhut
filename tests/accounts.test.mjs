import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';

const password='Die Zentrale bewacht grüne Akten 2026!';
const temporaryPassword='Vorläufige Wolken wandern zum Nordpol 2026!';
const newPassword='Mein eigener Schlüssel bleibt bei mir 2026!';
async function prepare(t) {
  const app=await server();t.after(()=>app.close());
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});
  await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  const guest=app.client();await guest.call();await guest.call('register',{name:'Fabian',password,registrationPin:'0427'});
  return {app,admin,guest};
}
const resetBody=id=>({targetId:id,adminPassword:password,temporaryPassword,repeatPassword:temporaryPassword});
const changeBody=()=>({currentPassword:temporaryPassword,newPassword,repeatPassword:newPassword});

test('Benutzerakten: Zeitpunkte, Aktivitätsstatus und Spielstatistiken sind nur für den Admin sichtbar',async t=>{
  const {app,admin,guest}=await prepare(t);
  const id=guest.state.me.id;
  const before=app.fixture({action:'account-meta',name:'Fabian'});
  assert.ok(before.registered_at>0);assert.equal(before.login_count,1);
  const second=app.client();await second.call();await second.call('register',{name:'Mira',password,registrationPin:'0427'});
  app.fixture({action:'election-complete'});
  await admin.call('present',{targetId:second.state.me.id});
  await guest.call('rate',{targetId:second.state.me.id,scores:[1,2,3],guesses:['eins','','drei']});
  for(const index of [0,1,2,3])await guest.call('bingo',{index,marked:true});
  await guest.call('logout',{});await guest.call('login',{name:'Fabian',password:'falsches Kennwort'},401);
  assert.equal(app.fixture({action:'account-meta',name:'Fabian'}).login_count,1);
  await guest.call('login',{name:'Fabian',password});await admin.call();
  const stats=admin.state.adminUsers.find(p=>p.id===id);
  assert.equal(stats.loginCount,2);assert.equal(stats.registeredAt,Number(before.registered_at));
  assert.ok(stats.lastLoginAt>=stats.registeredAt);assert.equal(stats.recentlyActive,true);
  assert.equal(stats.ratingsGiven,1);assert.equal(stats.ratingsAvailable,1);assert.equal(stats.guessFieldsFilled,2);
  assert.equal(stats.bingoMarked,4);assert.equal(stats.bingoLines,1);
  assert.equal(admin.state.adminUsers.find(p=>p.name==='Mira').ratingsReceived,1);
  assert.equal(admin.state.adminUsers.filter(p=>p.admin).length,1);
  assert.equal(guest.state.adminUsers,undefined);
  assert.doesNotMatch(JSON.stringify(stats),/password_hash|credential_version|"words"|"guesses"|"scores"/);
  app.fixture({action:'account-meta',name:'Fabian',ageSeen:130});await admin.call();
  assert.equal(admin.state.adminUsers.find(p=>p.id===id).recentlyActive,false);
  const sessionBefore=app.fixture({action:'session-info',sid:guest.sid});await guest.call();
  assert.equal(app.fixture({action:'session-info',sid:guest.sid}).last_activity,sessionBefore.last_activity);
  await admin.call();assert.equal(admin.state.adminUsers.find(p=>p.id===id).recentlyActive,true);
});

test('Kennworthilfe: Rechte, CSRF, Admin-Bestätigung und Kennwortregeln werden geprüft',async t=>{
  const {app,admin,guest}=await prepare(t);
  const body=resetBody(guest.state.me.id);
  const anonymous=app.client();await anonymous.call();
  await anonymous.call('reset-user-password',body,401);
  await guest.call('reset-user-password',body,403);
  await admin.call('reset-user-password',body,403,{headers:{'X-CSRF-Token':'wrong'}});
  await admin.call('reset-user-password',{...body,adminPassword:'falsch'},403);
  await admin.call('reset-user-password',{...body,targetId:admin.state.me.id},403);
  await admin.call('reset-user-password',{...body,temporaryPassword:'kurz'},422);
  await admin.call('reset-user-password',{...body,repeatPassword:'anders'},422);
  await guest.call();assert.ok(guest.state.me.words);
  assert.equal(app.fixture({action:'account-meta',name:'Fabian'}).must_change_password,0);
  assert.equal(app.fixture({action:'hash-info',name:'Fabian',password}).matches,true);
});

test('Kennworthilfe: Reset entzieht alle alten Sitzungen; vor eigenem Kennwort sind Lesen und Spielen gesperrt',async t=>{
  const {app,admin,guest}=await prepare(t);
  const id=guest.state.me.id,words=guest.state.me.words,bingo=guest.state.me.bingo;
  await guest.call('bingo',{index:5,marked:true});
  const other=app.client();await other.call();await other.call('login',{name:'Fabian',password});
  await admin.call('reset-user-password',resetBody(id));
  for(const client of [guest,other]){await client.call();assert.equal(client.state.me,null);assert.equal(client.state.sessionExpired,true);}
  await guest.call('login',{name:'Fabian',password},401);
  await guest.call('login',{name:'Fabian',password:temporaryPassword});
  assert.equal(guest.state.me.passwordChangeRequired,true);
  for(const field of ['words','bingo','marked'])assert.equal(guest.state.me[field],undefined);
  for(const field of ['participants','ratings','results','adminUsers','pools'])assert.equal(guest.state[field],undefined);
  for(const action of ['bingo','rate','register','reveal','registration'])await guest.call(action,{},403);
  await guest.call('change-password',{...changeBody(),currentPassword:'falsch'},403);
  await guest.call('change-password',{...changeBody(),newPassword:temporaryPassword,repeatPassword:temporaryPassword},422);
  await guest.call('change-password',{...changeBody(),repeatPassword:'anders'},422);
  await guest.call('change-password',{...changeBody(),newPassword:'kurz',repeatPassword:'kurz'},422);
  await other.call('login',{name:'Fabian',password:temporaryPassword});
  const oldCookie=guest.cookie,oldCsrf=guest.state.csrf;
  await guest.call('change-password',changeBody());assert.equal(guest.state.me,null);
  assert.notEqual(guest.cookie,oldCookie);assert.notEqual(guest.state.csrf,oldCsrf);
  await other.call();assert.equal(other.state.me,null);
  await guest.call('login',{name:'Fabian',password:temporaryPassword},401);
  await guest.call('login',{name:'Fabian',password:newPassword});
  assert.deepEqual(guest.state.me.words,words);assert.deepEqual(guest.state.me.bingo,bingo);assert.deepEqual(guest.state.me.marked,[5]);
  assert.equal(app.fixture({action:'hash-info',name:'Fabian',password:newPassword}).info.algoName,'argon2id');
  await admin.call();const detail=admin.state.adminUsers.find(p=>p.id===id);
  assert.equal(detail.passwordChangeRequired,false);assert.ok(detail.passwordResetAt);assert.ok(detail.passwordChangedAt);
  assert.doesNotMatch(app.logs,/Vorläufige Wolken|Mein eigener Schlüssel|Die Zentrale bewacht/);
});

test('Kennworthilfe: erneuter Reset macht auch vorläufige Sitzungen und Kennwörter ungültig',async t=>{
  const {app,admin,guest}=await prepare(t);
  const body=resetBody(guest.state.me.id);
  await admin.call('reset-user-password',body);await guest.call();await guest.call('login',{name:'Fabian',password:temporaryPassword});
  const replacement='Ein zweites vorläufiges Kennwort 2026!';
  await admin.call('reset-user-password',{...body,temporaryPassword:replacement,repeatPassword:replacement});
  await guest.call('change-password',changeBody(),401);
  await guest.call();await guest.call('login',{name:'Fabian',password:temporaryPassword},401);
  await guest.call('login',{name:'Fabian',password:replacement});assert.equal(guest.state.me.passwordChangeRequired,true);
  await guest.call('logout',{});assert.equal(guest.state.me,null);
});

test('Benutzerakten: Migration erfindet keine historischen Daten und Löschen entfernt auch Metadaten',async t=>{
  const {app,admin,guest}=await prepare(t);
  const id=guest.state.me.id,words=guest.state.me.words;
  app.fixture({action:'legacy-account-metadata'});
  await admin.call();const legacy=admin.state.adminUsers.find(p=>p.id===id);
  assert.equal(legacy.registeredAt,null);assert.equal(legacy.lastLoginAt,null);assert.equal(legacy.loginCount,0);
  await guest.call();assert.deepEqual(guest.state.me.words,words);
  await guest.call('logout',{});await guest.call('login',{name:'Fabian',password});
  await admin.call();assert.equal(admin.state.adminUsers.find(p=>p.id===id).loginCount,1);
  await admin.call('delete-user',{targetId:id,confirmName:'Fabian'});
  assert.ok(!admin.state.adminUsers.some(p=>p.id===id));
  assert.equal(app.fixture({action:'account-meta',name:'Fabian'}),false);
});

test('Kennworthilfe: Admin-Kennwort und vorläufiges Kennwort besitzen eigene Versuchslimits',async t=>{
  const {app,admin,guest}=await prepare(t);
  const body=resetBody(guest.state.me.id);
  for(let i=0;i<8;i++)await admin.call('reset-user-password',{...body,adminPassword:'falsch'},403);
  await admin.call('reset-user-password',body,429);
  app.fixture({action:'expire-limits'});await admin.call('reset-user-password',body);
  await guest.call();await guest.call('login',{name:'Fabian',password:temporaryPassword});
  for(let i=0;i<8;i++)await guest.call('change-password',{...changeBody(),currentPassword:'falsch'},403);
  await guest.call('change-password',changeBody(),429);
  app.fixture({action:'expire-limits'});await guest.call('change-password',changeBody());
});

test('Benutzerakten: Demo-Zugänge bleiben ohne nutzbares Kennwort; Reset bereinigt alle Gastakten',async t=>{
  const {app,admin}=await prepare(t);
  await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});
  await admin.call('test-evening',{confirmation:'TESTABEND'});
  const demos=admin.state.adminUsers.filter(p=>p.demo);assert.equal(demos.length,4);
  assert.ok(demos.every(p=>p.registeredAt&&p.lastLoginAt===null&&p.loginCount===0));
  await admin.call('reset-user-password',resetBody(demos[0].id),403);
  await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});
  assert.equal(admin.state.adminUsers.length,1);assert.equal(admin.state.adminUsers[0].admin,true);
  await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});
  assert.equal(admin.state.adminUsers,undefined);assert.equal(admin.state.setupNeeded,true);
});
