import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';
const password='Pizza Testabend 2026!';
async function setup(t,options={}){
 const app=await server(options);t.after(()=>app.close());const admin=app.client(),guest=app.client();
 await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 await guest.call();await guest.call('register',{name:'Alex',password,registrationPin:'0427'});return{app,admin,guest};
}
const toggle=(admin,enabled,expected=200)=>admin.call('pizza-settings',{enabled,expectedEnabled:admin.state.pizza.enabled,generation:admin.state.event.generation},expected);
const order=(guest,extra={},expected=200)=>guest.call('pizza-order',{size:'large',wish:'Margherita, extra Käse',revision:guest.state.pizza.order?.revision||0,generation:guest.state.event.generation,...extra},expected);

test('Pizza: ausdrückliche Absage erfüllt die Pflicht, bleibt gespeichert und lässt sich in beide Richtungen ändern',async t=>{
 const{admin,guest}=await setup(t);await toggle(admin,true);await guest.call();assert.equal(guest.state.me.pizzaRequired,true);
 await guest.call('pizza-order',{size:'none',revision:0,generation:guest.state.event.generation});
 assert.equal(guest.state.me.pizzaRequired,undefined);assert.ok(guest.state.participants);assert.equal(guest.state.pizza.order.size,'none');assert.equal(guest.state.pizza.order.wish,'');
 await guest.call('logout',{});await guest.call('login',{name:'Alex',password});assert.equal(guest.state.me.pizzaRequired,undefined);assert.equal(guest.state.pizza.order.size,'none');
 await admin.call();assert.equal(admin.state.pizza.people[0].order.size,'none');
 await order(guest,{size:'small',wish:''},422);await order(guest,{size:'small',wish:'Funghi'});assert.equal(guest.state.pizza.order.size,'small');
 await order(guest,{size:'none'});assert.equal(guest.state.pizza.order.wish,'');assert.equal(guest.state.pizza.order.revision,3);
 await toggle(admin,false);await order(guest,{size:'large'},409);await toggle(admin,true);await guest.call();assert.equal(guest.state.me.pizzaRequired,undefined);
});

test('Pizza: bestehende Spieler werden verpflichtet, Login bleibt möglich, danach normaler Zugriff und private Bestellungen',async t=>{
 const{app,admin,guest}=await setup(t);assert.equal(guest.state.pizza.enabled,false);assert.ok(guest.state.participants);
 await toggle(admin,true);await guest.call();assert.equal(guest.state.me.pizzaRequired,true);assert.equal(guest.state.participants,undefined);assert.equal(guest.state.me.words,undefined);
 await guest.call('bingo',{index:0},403);await guest.call('logout',{});await guest.call('login',{name:'Alex',password});assert.equal(guest.state.me.pizzaRequired,true);
 await order(guest);assert.ok(guest.state.participants);assert.equal(guest.state.me.pizzaRequired,undefined);assert.equal(guest.state.pizza.order.size,'large');
 await guest.call('bingo',{index:0,marked:true});await admin.call();assert.equal(admin.state.pizza.people[0].order.wish,'Margherita, extra Käse');
 const other=app.client();await other.call();await other.call('register',{name:'Sam',password,registrationPin:'0427'});assert.equal(other.state.me.pizzaRequired,true);assert.equal(other.state.pizza.people,undefined);assert.equal(other.state.pizza.order,null);
 const anon=await app.client().call();assert.equal(anon.pizza,undefined);
 await toggle(admin,false);await other.call();assert.ok(other.state.participants);await toggle(admin,true);await guest.call();assert.equal(guest.state.me.pizzaRequired,undefined);await other.call();assert.equal(other.state.me.pizzaRequired,true);
});
test('Pizza: Admin/CSRF, Grenzen, Versionen, Änderung und Schließen werden unter Schreiblock geprüft',async t=>{
 const{admin,guest}=await setup(t);await guest.call('pizza-settings',{enabled:true,expectedEnabled:false,generation:1},403);
 await admin.call('pizza-settings',{enabled:true,expectedEnabled:false,generation:1},403,{headers:{'X-CSRF-Token':'wrong'}});
 await admin.call('pizza-settings',{enabled:'yes',expectedEnabled:false,generation:1},422);await toggle(admin,true);
 await admin.call('pizza-settings',{enabled:false,expectedEnabled:false,generation:1},409);await guest.call();
 for(const fields of [{size:'medium'},{size:1},{wish:''},{wish:'  '},{wish:'x'.repeat(201)},{wish:'a\nb'}])await order(guest,fields,422);
 await order(guest,{revision:'0'},409);
 await order(guest,{generation:0},409);await order(guest,{wish:'x'.repeat(200)});assert.equal(guest.state.pizza.order.wish.length,200);
 await order(guest,{revision:0},409);await order(guest,{size:'small',wish:'  Funghi  '});assert.equal(guest.state.pizza.order.wish,'Funghi');assert.equal(guest.state.pizza.order.revision,2);
 await toggle(admin,false);await order(guest,{},409);await guest.call();assert.equal(guest.state.pizza.order.wish,'Funghi');
 await admin.call('pizza-order',{size:'large',wish:'Salami',revision:0,generation:1},403);
});
test('Pizza: Pflicht hat Vorrang vor Aufnahme; Löschen und Reset räumen Bestellungen auf',async t=>{
 const{app,admin,guest}=await setup(t,{seedRecordings:false});assert.equal(guest.state.me.recordingRequired,true);
 await toggle(admin,true);await guest.call();assert.equal(guest.state.me.pizzaRequired,true);assert.equal(guest.state.recordingPhrases,undefined);
 await order(guest);assert.equal(guest.state.me.recordingRequired,true);const id=guest.state.me.id;
 await admin.call('delete-user',{targetId:id,confirmName:'Alex'});await admin.call();assert.deepEqual(admin.state.pizza.people,[]);
 await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});assert.equal(admin.state.pizza.enabled,false);assert.deepEqual(admin.state.pizza.people,[]);
 await toggle(admin,true);await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});assert.equal(admin.state.setupNeeded,true);
 await admin.call('setup',{name:'Neue Zentrale',password});assert.equal(admin.state.pizza.enabled,false);
});
