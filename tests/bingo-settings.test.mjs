import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';
const password='Bingo Freigabe 2026!';
async function setup(t){
 const app=await server();t.after(()=>app.close());const admin=app.client(),guest=app.client();
 await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 await guest.call();await guest.call('register',{name:'Gast',password,registrationPin:'0427'});
 return{app,admin,guest};
}
test('Bingo-Freigabe: Admin/CSRF/Boolean geprüft, Standard erlaubt, Zustand bleibt über Login erhalten',async t=>{
 const{admin,guest}=await setup(t);assert.equal(admin.state.event.bingoOpen,true);assert.equal(guest.state.event.bingoOpen,true);
 await guest.call('bingo-settings',{open:false},403);
 await admin.call('bingo-settings',{open:false},403,{headers:{'X-CSRF-Token':'wrong'}});
 for(const body of [{},{open:null},{open:'false'},{open:0}])await admin.call('bingo-settings',body,422);
 await admin.call('bingo-settings',{open:false});await guest.call();assert.equal(guest.state.event.bingoOpen,false);
 await guest.call('logout',{});await guest.call('login',{name:'Gast',password});assert.equal(guest.state.event.bingoOpen,false);
});
test('Bingo aus: direkte Markierungen gesperrt, bestehende Karten/Markierungen bleiben; neue Gäste ebenso gesperrt',async t=>{
 const{app,admin,guest}=await setup(t);await guest.call('bingo',{index:2,marked:true});const card=guest.state.me.bingo;
 await admin.call('bingo-settings',{open:false});
 await guest.call('bingo',{index:2,marked:false},409);await guest.call('bingo',{index:3,marked:true},409);
 await guest.call();assert.deepEqual(guest.state.me.marked,[2]);assert.deepEqual(guest.state.me.bingo,card);
 const next=app.client();await next.call();await next.call('register',{name:'Neuer Gast',password,registrationPin:'0427'});
 assert.equal(next.state.event.bingoOpen,false);assert.equal(next.state.me.bingo.length,16);await next.call('bingo',{index:0,marked:true},409);
 await admin.call('bingo-settings',{open:true});await guest.call('bingo',{index:3,marked:true});assert.deepEqual(guest.state.me.marked,[2,3]);assert.deepEqual(guest.state.me.bingo,card);
 await next.call('bingo',{index:0,marked:true});
 await admin.call('reveal',{confirmation:'AUFLÖSEN'});await guest.call('bingo',{index:4,marked:true},409);
});
test('Bingo-Freigabe: Abend- und Komplettreset stellen erlaubt wieder her',async t=>{
 const{admin}=await setup(t);await admin.call('bingo-settings',{open:false});await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(admin.state.event.bingoOpen,true);
 await admin.call('bingo-settings',{open:false});await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});assert.equal(admin.state.event.bingoOpen,true);
});
