import test from 'node:test';import assert from 'node:assert/strict';import {server}from'./support.mjs';
const password='Adminrechte fuer alle Freunde 2026!';
async function setup(t){const app=await server();t.after(()=>app.close());const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});const guest=app.client();await guest.call();await guest.call('register',{name:'Fabian',password,registrationPin:'0427'});return{app,admin,guest,id:guest.state.me.id};}
const body=(id,admin=true)=>({targetId:id,admin,expectedAdmin:!admin,adminPassword:password});
test('Admin-Rolle: Authentifizierung, CSRF, Passwort, Typen und letzter Admin',async t=>{
 const{app,admin,guest,id}=await setup(t);const anon=app.client();await anon.call();await anon.call('admin-role',body(id),401);await guest.call('admin-role',body(id),403);
 await admin.call('admin-role',body(id),403,{headers:{'X-CSRF-Token':'wrong'}});await admin.call('admin-role',{...body(id),adminPassword:'wrong'},403);
 await admin.call('admin-role',{...body(id),admin:'yes'},422);await admin.call('admin-role',{...body(id),expectedAdmin:true},409);await admin.call('admin-role',body(admin.state.me.id,false),409);
 await guest.call();assert.equal(guest.state.me.admin,false);
});
test('Admin-Rolle: gleichberechtigte Rechte, Sitzungswiderruf und erneute Anmeldung',async t=>{
 const{app,admin,guest,id}=await setup(t);const originalId=admin.state.me.id;const other=app.client();await other.call();await other.call('login',{name:'Fabian',password});
 await admin.call('admin-role',body(id));assert.equal(admin.state.adminUsers.find(u=>u.id===id).admin,true);assert.equal(admin.state.participants.some(u=>u.id===id),false);
 await guest.call();assert.equal(guest.state.me,null);await other.call('registration',{open:false},401);await guest.call('login',{name:'Fabian',password});assert.equal(guest.state.me.admin,true);
 assert.equal(app.fixture({action:'session-info',sid:guest.sid}).admin,true);
 await guest.call('question-settings',{open:false});await guest.call('registration',{open:false});await guest.call('registration',{open:true});
 const third=app.client();await third.call();await third.call('register',{name:'Dritter Admin',password,registrationPin:'0427'});const thirdId=third.state.me.id;
 await guest.call('admin-role',body(thirdId));assert.equal(guest.state.adminUsers.filter(u=>u.admin).length,3);
 await guest.call('admin-role',body(originalId,false));await admin.call();assert.equal(admin.state.me,null);await admin.call('login',{name:'Zentrale',password});assert.equal(admin.state.me.admin,false);assert.equal(admin.state.me.recordingRequired,true);app.fixture({action:'player-recording',id:originalId});await admin.call();assert.equal(admin.state.me.bingo.length,16);await admin.call('question-settings',{open:true},403);
 await third.call();await third.call('login',{name:'Dritter Admin',password});await third.call('admin-role',body(id,false));await guest.call();assert.equal(guest.state.me,null);await guest.call('login',{name:'Fabian',password});assert.equal(guest.state.me.admin,false);assert.equal(app.fixture({action:'session-info',sid:guest.sid}).admin,false);
});
test('Admin-Rolle: Wahl, laufender Vortrag und offene Fragen bleiben konsistent',async t=>{
 const{app,admin,guest,id}=await setup(t);const second=app.client();await second.call();await second.call('register',{name:'Mira',password,registrationPin:'0427'});const secondId=second.state.me.id;
 await admin.call('certificate-settings',{president2Name:'Admin Name'});await admin.call('election-start',{confirmation:'WAHL STARTEN'});await admin.call('admin-role',body(id),409);
 app.fixture({action:'election-complete'});await admin.call('present',{targetId:id});await admin.call('admin-role',body(id),409);
 const runId=admin.state.livePresentation.runId;await second.call('question-request',{runId});await admin.call('admin-role',body(secondId),409);
 await admin.call('present',{targetId:null});await admin.call('admin-role',body(id));
});
test('Admin-Rolle: temporäre Kennwörter, Testkonten und veraltete Befehle',async t=>{
 const{app,admin,guest,id}=await setup(t);const temporaryPassword='Vorlaeufige Adminrechte 2026!';await admin.call('reset-user-password',{targetId:id,adminPassword:password,temporaryPassword,repeatPassword:temporaryPassword});await admin.call('admin-role',body(id),409);
 await guest.call();await guest.call('login',{name:'Fabian',password:temporaryPassword});await guest.call('change-password',{currentPassword:temporaryPassword,newPassword:password,repeatPassword:password});await admin.call('admin-role',body(id));await admin.call('admin-role',body(id),409);
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});await admin.call('test-evening',{confirmation:'TESTABEND'});const demo=admin.state.adminUsers.find(u=>u.demo);await admin.call('admin-role',body(demo.id),404);
});
test('Admin-Rolle: Abendreset behält alle Admins, vollständiger Reset entfernt alle',async t=>{
 const{admin,guest,id}=await setup(t);await admin.call('admin-role',body(id));await guest.call();await guest.call('login',{name:'Fabian',password});
 await guest.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(guest.state.adminUsers.length,2);assert.equal(guest.state.adminUsers.every(u=>u.admin),true);assert.deepEqual(guest.state.me.words,[]);assert.equal(guest.state.me.presentation.upload,null);assert.equal(guest.state.me.presentation.isPresenter,false);
 await guest.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});assert.equal(guest.state.setupNeeded,true);await admin.call();assert.equal(admin.state.me,null);
});

test('Admin-Rolle: gleichzeitiger Selbstentzug lässt einen Admin übrig',async t=>{
 const{admin,guest,id}=await setup(t);await admin.call('admin-role',body(id));await guest.call();await guest.call('login',{name:'Fabian',password});const firstId=admin.state.me.id;
 const results=await Promise.allSettled([admin.call('admin-role',body(firstId,false)),guest.call('admin-role',body(id,false))]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.actual,409);
 await admin.call();await guest.call();const remaining=admin.state.me?admin:guest;assert.equal(remaining.state.adminUsers.filter(u=>u.admin).length,1);
});
test('Admin-Rolle: eigene Kennwortbestätigung ist begrenzt',async t=>{
 const{admin,id}=await setup(t);for(let n=0;n<8;n++)await admin.call('admin-role',{...body(id),adminPassword:'wrong'},403);
 await admin.call('admin-role',body(id),429);await admin.call();assert.equal(admin.state.adminUsers.find(u=>u.id===id).admin,false);
});
