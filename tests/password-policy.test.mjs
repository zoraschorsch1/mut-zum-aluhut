import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';

test('8–128 Zeichen gelten für Einrichtung, Registrierung, Kennworthilfe und Pflichtwechsel',async t=>{
  const app=await server();t.after(()=>app.close());
  const admin=app.client(),guest=app.client();
  const password='F7!q9#Za',temporaryPassword='B6?k2@Vp',newPassword='äÖ7!🌈xQ9';
  assert.equal([...newPassword].length,8);
  await admin.call();
  await admin.call('setup',{name:'Zentrale',password:password.slice(0,7)},422);
  await admin.call('setup',{name:'Zentrale',password});
  await admin.call('registration-pin',{registrationPin:'0427'});
  await admin.call('registration',{open:true});
  await guest.call();
  for(const invalid of [password.slice(0,7),'password','12345678','Wolke-'.repeat(21)+'XYZ']) {
    await guest.call('register',{name:'Fabian',password:invalid,registrationPin:'0427'},422);
  }
  await guest.call('register',{name:'Fabian',password,registrationPin:'0427'});
  const reset={targetId:guest.state.me.id,adminPassword:password,temporaryPassword,repeatPassword:temporaryPassword};
  await admin.call('reset-user-password',{...reset,temporaryPassword:temporaryPassword.slice(0,7)},422);
  await admin.call('reset-user-password',reset);
  await guest.call();await guest.call('login',{name:'Fabian',password:temporaryPassword});
  const change={currentPassword:temporaryPassword,newPassword,repeatPassword:newPassword};
  await guest.call('change-password',{...change,newPassword:[...newPassword].slice(0,7).join('')},422);
  await guest.call('change-password',change);
  await guest.call('login',{name:'Fabian',password:newPassword});
  assert.equal(app.fixture({action:'hash-info',name:'Fabian',password:newPassword}).info.algoName,'argon2id');
  const boundary='🌈'.repeat(125)+'Qq7';assert.equal([...boundary].length,128);
  const extra=app.client();await extra.call();
  await extra.call('register',{name:'Langtest',password:boundary+'X',registrationPin:'0427'},422);
  await extra.call('register',{name:'Langtest',password:boundary,registrationPin:'0427'});
  await extra.call('logout',{});await extra.call('login',{name:'Langtest',password:boundary});
});

test('Alle Vergabewege verlangen Groß-/Kleinbuchstaben, Ziffer und Sonderzeichen; Leerzeichen reichen nicht',async t=>{
  const app=await server();t.after(()=>app.close());
  const admin=app.client(),guest=app.client();
  const password='F7!q9#Za',temporaryPassword='B6?k2@Vp',newPassword='Äö5#xQz7';
  const invalid=['ab7!q9#z','AB7!Q9#Z','Abc!qR#z','Ab7cq9Rz','Ab7cq9R ','test12345'];
  async function rejects(client,action,body) {
    const result=await client.call(action,body,422);
    assert.match(result.error,/Großbuchstaben/);assert.match(result.error,/Kleinbuchstaben/);
    assert.match(result.error,/Ziffer/);assert.match(result.error,/Sonderzeichen/);
  }
  await admin.call();
  for(const value of invalid)await rejects(admin,'setup',{name:'Zentrale',password:value});
  await admin.call('setup',{name:'Zentrale',password});
  await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  await guest.call();
  for(const value of invalid)await rejects(guest,'register',{name:'Gast',password:value,registrationPin:'0427'});
  await guest.call('register',{name:'Gast',password,registrationPin:'0427'});
  const reset={targetId:guest.state.me.id,adminPassword:password,temporaryPassword,repeatPassword:temporaryPassword};
  for(const value of invalid)await rejects(admin,'reset-user-password',{...reset,temporaryPassword:value,repeatPassword:value});
  assert.equal(app.fixture({action:'hash-info',name:'Gast',password}).matches,true);
  await admin.call('reset-user-password',reset);
  await guest.call();await guest.call('login',{name:'Gast',password:temporaryPassword});
  for(const value of invalid)await rejects(guest,'change-password',{currentPassword:temporaryPassword,newPassword:value,repeatPassword:value});
  await guest.call('change-password',{currentPassword:temporaryPassword,newPassword,repeatPassword:newPassword});
  await guest.call('login',{name:'Gast',password:newPassword});
  assert.equal(guest.state.me.name,'Gast');
});

test('Bestehende Kennwörter werden beim Login nicht durch neue Vergaberegeln ausgesperrt',async t=>{
  const app=await server();t.after(()=>app.close());
  const admin=app.client();await admin.call();await admin.call('setup',{name:'Zentrale',password:'F7!q9#Za'});
  app.fixture({action:'set-legacy-hash',name:'Zentrale',password:'test12345'});
  await admin.call('logout',{});await admin.call('login',{name:'Zentrale',password:'test12345'});
  assert.equal(admin.state.me.admin,true);
  assert.equal(app.fixture({action:'hash-info',name:'Zentrale',password:'test12345'}).info.algoName,'argon2id');
});
