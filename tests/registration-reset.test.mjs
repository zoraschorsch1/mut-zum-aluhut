import test from 'node:test';
import assert from 'node:assert/strict';
import {server} from './support.mjs';

const password='Rote Akten bleiben sicher verschlossen 2026!';
const pin='0427';
async function prepare(options={}) {
  const app=await server(options), admin=app.client();
  await admin.call(); await admin.call('setup',{name:'Zentrale',password,setupToken:options.config?.setup_token});
  return {app,admin};
}
async function open(admin){await admin.call('registration-pin',{registrationPin:pin});await admin.call('registration',{open:true});}
async function guest(app,name,ip='203.0.113.10'){
  const c=app.client(ip);await c.call();await c.call('register',{name,password,registrationPin:pin});return c;
}

test('Registrierungscode: Pflicht, Datenschutz, Wechsel und Migration',async t=>{
  const {app,admin}=await prepare();t.after(()=>app.close());
  const visitor=app.client();await visitor.call();
  await t.test('Ohne Code bleibt die Registrierung geschlossen; nur Admin mit CSRF kann ihn setzen',async()=>{
    assert.equal(admin.state.adminSettings.registrationPinConfigured,false);
    await admin.call('registration',{open:true},409);
    await visitor.call('registration-pin',{registrationPin:pin},401);
    await admin.call('registration-pin',{registrationPin:pin},403,{headers:{'X-CSRF-Token':'wrong'}});
    for(const value of [null,427,'427','12345',' 0427','٠٤٢٧','12ab',{},['0427']]) await admin.call('registration-pin',{registrationPin:value},422);
    await open(admin);
  });
  await t.test('PIN ist individuell gesalzen und gehasht; APIs enthalten weder PIN noch Hash',async()=>{
    const first=app.fixture({action:'pin-info',pin});
    assert.equal(first.info.algoName,'argon2id');assert.equal(first.matches,true);assert.notEqual(first.hash,pin);
    await admin.call('registration-pin',{registrationPin:pin});
    assert.notEqual(app.fixture({action:'pin-info',pin}).hash,first.hash);
    const publicState=await visitor.call();assert.equal(publicState.adminSettings,undefined);
    for(const state of [publicState,admin.state]){assert.ok(!JSON.stringify(state).includes(pin));assert.ok(!JSON.stringify(state).includes('$argon2id$'));}
  });
  await t.test('Fehlender, falscher oder manipuliert typisierter Code legt keinen Benutzer an',async()=>{
    for(const value of [undefined,'1234',427,'427','12345',' 0427',{},['0427']]) {
      await visitor.call('register',{name:'Alex',password,registrationPin:value},403);
      assert.equal((await visitor.call('name&name=Alex')).exists,false);
    }
    await visitor.call('register',{name:'Alex',password,registrationPin:pin});
    assert.equal(visitor.state.me.words.length,3);assert.equal(visitor.state.me.bingo.length,16);
    await visitor.call('registration-pin',{registrationPin:'9999'},403);
    assert.equal(visitor.state.adminSettings,undefined);
  });
  await t.test('Codewechsel gilt sofort; bestehende Konten und ihre Wörter brauchen keinen PIN beim Login',async()=>{
    const words=visitor.state.me.words;
    await admin.call('registration-pin',{registrationPin:'0019'});
    const c=app.client('198.51.100.12');await c.call();
    await c.call('register',{name:'Fabian',password,registrationPin:pin},403);
    await c.call('register',{name:'Fabian',password,registrationPin:'0019'});
    await visitor.call('logout',{});await visitor.call('login',{name:'Alex',password});
    assert.deepEqual(visitor.state.me.words,words);
    await admin.call('registration',{open:false});
    await c.call('register',{name:'Nochjemand',password,registrationPin:'0019'},403);
  });
  await t.test('Bestehende Installation erhält PIN-Pflicht ohne Verlust von Konten oder Spielständen',async()=>{
    await admin.call('registration',{open:true});
    const words=visitor.state.me.words, id=visitor.state.me.id;
    app.fixture({action:'legacy-pinless-install'});
    await admin.call();assert.equal(admin.state.event.registrationOpen,false);assert.equal(admin.state.adminSettings.registrationPinConfigured,false);
    const c=app.client();await c.call();assert.equal(c.state.event.registrationOpen,false);
    assert.equal((await c.call('name&name=NeuerGast')).registrationOpen,false);
    await c.call('register',{name:'NeuerGast',password,registrationPin:pin},403);
    await visitor.call();assert.equal(visitor.state.me.id,id);assert.deepEqual(visitor.state.me.words,words);
    await admin.call('registration-pin',{registrationPin:pin});assert.equal(admin.state.event.registrationOpen,false);
    await admin.call('registration',{open:true});await c.call('register',{name:'NeuerGast',password,registrationPin:pin});
  });
});

test('PIN-Fehlversuche sind unabhängig von Namen, Sitzungen und IP-Wechseln begrenzt',async t=>{
  const {app,admin}=await prepare();t.after(()=>app.close());await open(admin);
  await t.test('Zehn Fehlversuche pro IP in 15 Minuten, neue Namen und Sitzungen helfen nicht',async()=>{
    for(let i=0;i<10;i++) {const c=app.client('198.51.100.30');await c.call();await c.call('register',{name:`Bot${i}`,password,registrationPin:'9999'},403);}
    const blocked=app.client('198.51.100.30');await blocked.call();
    await blocked.call('register',{name:'BotNeu',password,registrationPin:pin},429);
    assert.ok(Number(blocked.lastResponse.headers.get('retry-after'))>0);
    app.fixture({action:'expire-limits'});await blocked.call('register',{name:'Nun erlaubt',password,registrationPin:pin});
  });
  await t.test('Globales Budget stoppt verteiltes Durchprobieren; Website und Logins bleiben erreichbar',async()=>{
    app.fixture({action:'expire-limits'});
    for(let i=0;i<40;i++){const c=app.client(`198.51.100.${i+50}`);await c.call();await c.call('register',{name:`Verteilt${i}`,password,registrationPin:'9999'},403);}
    const c=app.client('203.0.113.200');await c.call();
    await c.call('register',{name:'Weiterer Bot',password,registrationPin:'9999'},429);
    assert.equal((await c.call()).setupNeeded,false);
    await c.call('login',{name:'Zentrale',password});assert.equal(c.state.me.admin,true);
    await c.call('registration-pin',{registrationPin:'8080'});
    await c.call('register',{name:'Kein Bypass',password,registrationPin:'8080'},429);
  });
  await t.test('Richtige Codes verbrauchen das Fehlversuchsbudget im gemeinsamen WLAN nicht',async()=>{
    app.fixture({action:'expire-limits'});await admin.call('registration-pin',{registrationPin:pin});
    for(let i=0;i<12;i++)await guest(app,`WLAN Gast ${i}`,'203.0.113.77');
    const c=app.client('203.0.113.77');await c.call();
    for(let i=0;i<10;i++)await c.call('register',{name:`Fehlversuch${i}`,password,registrationPin:'9999'},403);
    await c.call('register',{name:'Jetzt gesperrt',password,registrationPin:pin},429);
  });
});

test('Komplett-Reset entfernt auch Admin, Code und Sitzungszugriffe; Abend-Reset behält sie',async t=>{
  const {app,admin}=await prepare();t.after(()=>app.close());await open(admin);
  let alice=await guest(app,'Alice'), bob=await guest(app,'Bob');
  const adminOther=app.client();await adminOther.call();await adminOther.call('login',{name:'Zentrale',password});
  const anonymous=app.client();await anonymous.call();
  await t.test('Berechtigung, CSRF, Bestätigung und Admin-Kennwort werden geprüft',async()=>{
    const payload={confirmation:'ALLES LÖSCHEN',password};
    await anonymous.call('factory-reset',payload,401);await alice.call('factory-reset',payload,403);
    await admin.call('factory-reset',payload,403,{headers:{'X-CSRF-Token':'wrong'}});
    await admin.call('factory-reset',{...payload,confirmation:'ZURÜCKSETZEN'},422);
    await admin.call('factory-reset',{...payload,password:'Falsches Kennwort'},403);
    await admin.call();assert.equal(admin.state.participants.length,2);
  });
  await t.test('Abend-Reset behält Admin und PIN und schließt die Registrierung',async()=>{
    await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});
    assert.equal(admin.state.setupNeeded,false);assert.equal(admin.state.adminSettings.registrationPinConfigured,true);
    assert.equal(admin.state.event.registrationOpen,false);assert.equal(admin.state.participants.length,0);
    assert.equal(app.fixture({action:'pin-info',pin}).matches,true);
    await admin.call('registration',{open:true});alice=await guest(app,'Alice');bob=await guest(app,'Bob');
    app.fixture({action:'election-complete'});
    await admin.call('present',{targetId:bob.state.me.id});
    await alice.call('rate',{targetId:bob.state.me.id,scores:[8,7,9],guesses:['A','B','C']});
    await alice.call('bingo',{index:0,marked:true});await admin.call('pools',{kind:'words',terms:['Eins','Zwei','Drei']});
  });
  await t.test('Vollständiger Reset führt zur geschützten Neueinrichtung und entzieht allen alten Zugängen Zugriff',async()=>{
    const oldCsrf=admin.state.csrf,oldCookie=admin.cookie,generation=admin.state.event.generation;
    await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password});
    assert.equal(admin.state.me,null);assert.equal(admin.state.setupNeeded,true);assert.equal(admin.state.event.registrationOpen,false);
    assert.equal(admin.state.event.generation,generation+1);assert.notEqual(admin.state.csrf,oldCsrf);assert.notEqual(admin.cookie,oldCookie);
    assert.equal(app.fixture({action:'pin-info',pin}).hash,'');
    await alice.call('bingo',{index:1,marked:true},401);await adminOther.call('registration-pin',{registrationPin:pin},401);
    await admin.call('login',{name:'Zentrale',password},401);
    await admin.call('setup',{name:'Neue Zentrale',password});assert.equal(admin.state.me.admin,true);
    assert.equal(admin.state.participants.length,0);assert.equal(admin.state.ratings.length,0);assert.equal(admin.state.pools.words.length,60);
    assert.equal(admin.state.adminSettings.registrationPinConfigured,false);
    await open(admin);await guest(app,'Alice');
    await alice.call('bingo',{index:1,marked:true},401); // Reusing a name cannot restore an old session.
  });
});

test('Öffentlicher Komplett-Reset und neue Einrichtung verlangen den bestehenden Einrichtungsschlüssel',async t=>{
  const token='Reset-Test-Schluessel-mit-mehr-als-32-Zeichen';
  const {app,admin}=await prepare({local:false,https:true,config:{setup_token:token,public_origin:'https://party.example'}});t.after(()=>app.close());
  assert.equal(admin.state.localSetup,false);
  for(const setupToken of [undefined,[],token+'falsch'])await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password,setupToken},403);
  await admin.call();assert.equal(admin.state.setupNeeded,false);
  await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password,setupToken:token});
  const stranger=app.client('203.0.113.90');await stranger.call();
  await stranger.call('setup',{name:'Angreifer',password},403);
  await stranger.call('setup',{name:'Angreifer',password,setupToken:'falsch'},403);
  await admin.call('setup',{name:'Neue Zentrale',password,setupToken:token});assert.equal(admin.state.me.admin,true);
});

test('Wechsel zwischen Reset-Varianten umgeht die Kennwort-Versuchsgrenze nicht',async t=>{
  const {app,admin}=await prepare();t.after(()=>app.close());
  for(let i=0;i<8;i++) {
    const action=i%2?'factory-reset':'reset';
    await admin.call(action,{confirmation:i%2?'ALLES LÖSCHEN':'ZURÜCKSETZEN',password:'Falsches Kennwort'},403);
  }
  await admin.call('factory-reset',{confirmation:'ALLES LÖSCHEN',password},429);
  await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password},429);
  assert.equal((await admin.call()).setupNeeded,false);
});

test('Reset-Bestätigung toleriert Schreibweise und äußere Leerzeichen, verlangt aber den richtigen Text',async t=>{
  const {app,admin}=await prepare();t.after(()=>app.close());
  await open(admin);await guest(app,'Alice');
  for(const confirmation of ['',[],{},'bestätigt','ALLES LÖSCHEN']) {
    await admin.call('reset',{confirmation,password},422);
  }
  assert.equal((await admin.call()).participants.length,1);
  await admin.call('reset',{confirmation:'  zurücksetzen  ',password});
  assert.equal(admin.state.me.admin,true);assert.equal(admin.state.participants.length,0);
  await admin.call('factory-reset',{confirmation:' Alles löschen ',password});
  assert.equal(admin.state.setupNeeded,true);assert.equal(admin.state.me,null);
});
