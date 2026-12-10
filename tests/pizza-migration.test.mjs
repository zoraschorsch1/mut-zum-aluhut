import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {server,php,phpArgs,root} from './support.mjs';
import {join} from 'node:path';
test('Pizza-Upgrade: bestehende Tabellen, Konten, Kennworthashes, Wörter und Aufnahmen unverändert; neue Tabelle leer und Funktion aus',async t=>{
 const app=await server();t.after(()=>app.close());const admin=app.client(),guest=app.client(),password='Daten erhalten 2026!';
 await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});await guest.call();await guest.call('register',{name:'Gast',password,registrationPin:'0427'});await guest.call('bingo',{index:2,marked:true});
 const result=spawnSync(php,[...phpArgs,join(root,'tests/pizza-migration.php'),app.storage],{encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0,result.stderr);const report=JSON.parse(result.stdout);assert.ok(report.unchangedTables>15);assert.equal(report.users,2);assert.equal(report.recordings,1);assert.equal(report.pizzaEnabled,false);
 await guest.call();assert.equal(guest.state.me.pizzaRequired,undefined);assert.ok(guest.state.me.marked.includes(2));
});
