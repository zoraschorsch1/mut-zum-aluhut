import test from 'node:test';
import assert from 'node:assert/strict';
import {server,request as fetch} from './support.mjs';

const password='Violette Wolken tanzen leise 2026!';
test('Sicherheit: Kennwörter, Sitzungen, Zugriff und Missbrauch',async t=>{
  const app=await server();t.after(()=>app.close());
  const admin=app.client(),alice=app.client('203.0.113.8'),bob=app.client('2001:db8::42');
  await admin.call();await admin.call('setup',{name:'Zentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
  await alice.call();await alice.call('register',{registrationPin:'0427',name:'Alice',password});
  await bob.call();await bob.call('register',{registrationPin:'0427',name:'Bob',password});
  const aliceId=alice.state.me.id,bobId=bob.state.me.id;

  await t.test('Argon2id mit 64 MiB, drei Durchläufen und individuellen Salts',()=>{
    const a=app.fixture({action:'hash-info',name:'Alice',password});
    const b=app.fixture({action:'hash-info',name:'Bob',password});
    assert.equal(a.info.algoName,'argon2id');assert.equal(a.matches,true);
    assert.deepEqual(a.info.options,{memory_cost:65536,time_cost:3,threads:1});
    assert.notEqual(a.hash,b.hash);
  });
  await t.test('8–128 Unicode-Zeichen; lange Passphrasen werden nicht bei 72 Bytes abgeschnitten',async()=>{
    const c=app.client('198.51.100.20');await c.call();
    for(const weak of ['kurz','passwordpassword','123456789012345','aaaaaaaaaaaaaaa','qwertyuiopasdfgh'])await c.call('register',{registrationPin:'0427',name:'Regeltest',password:weak},422);
    await c.call('register',{registrationPin:'0427',name:'Regeltest',password:'Lange gültige Phrase\0mit Nullbyte'},422);
    await c.call('register',{registrationPin:'0427',name:'Regeltest',password:'a'.repeat(129)},422);
    const unicode='Fröhliche Füchse spazieren 2026 '+ '🌈'.repeat(70);
    await c.call('register',{registrationPin:'0427',name:'Regeltest',password:unicode});
    await c.call('logout',{});
    await c.call('login',{name:'Regeltest',password:[...unicode].slice(0,35).join('')},401);
    await c.call('login',{name:'Regeltest',password:unicode});
    assert.equal(c.state.me.name,'Regeltest');
    const boundary='Wolke-'.repeat(21)+'X7';assert.equal([...boundary].length,128);
    await c.call('logout',{});await c.call('register',{registrationPin:'0427',name:'Langtest',password:boundary});
  });
  await t.test('Bestehende bcrypt-Konten werden beim Login ohne Verlust ihrer Wörter migriert',async()=>{
    const originalWords=alice.state.me.words;
    const oldPassword='AltesPasswort!';
    app.fixture({action:'set-legacy-hash',name:'Alice',password:oldPassword});
    await alice.call('logout',{});await alice.call('login',{name:'Alice',password:oldPassword});
    assert.deepEqual(alice.state.me.words,originalWords);
    assert.equal(app.fixture({action:'hash-info',name:'Alice',password:oldPassword}).info.algoName,'argon2id');
    // Restore the test password through the legacy fixture; normal code rehashes it.
    app.fixture({action:'set-legacy-hash',name:'Alice',password});
    await alice.call('logout',{});await alice.call('login',{name:'Alice',password});
  });
  await t.test('Bcrypt-Migration lehnt manipulierte Suffixe nach Byte 72 ab',async()=>{
    const seventyTwo='x'.repeat(72);app.fixture({action:'set-legacy-hash',name:'Bob',password:seventyTwo});
    await bob.call('logout',{});await bob.call('login',{name:'Bob',password:seventyTwo+'suffix'},401);
    assert.equal(app.fixture({action:'hash-info',name:'Bob',password:seventyTwo}).info.algoName,'bcrypt');
    await bob.call('login',{name:'Bob',password:seventyTwo});
    app.fixture({action:'set-legacy-hash',name:'Bob',password});await bob.call('logout',{});await bob.call('login',{name:'Bob',password});
  });
  await t.test('Alle Besucher-IP-Adressen und Netzwechsel sind erlaubt; geschlossene Registrierung sperrt keine bestehenden Konten',async()=>{
    await admin.call('registration',{open:false});
    bob.ip='198.51.100.91';await bob.call();assert.equal(bob.state.me.id,bobId);
    await bob.call('logout',{});await bob.call('login',{name:'Bob',password});
    await bob.call('register',{registrationPin:'0427',name:'Zu spät',password},403);
    await admin.call('registration',{open:true});
  });
  await t.test('Kontobezogene Anmeldebremse greift über IP-Wechsel hinweg, nicht für andere Gäste im selben WLAN',async()=>{
    const attacker=app.client('198.51.100.50');await attacker.call();
    for(let i=0;i<8;i++){attacker.ip=`198.51.100.${i+100}`;await attacker.call('login',{name:' ALICE ',password:'Absichtlich falsches Kennwort'},401);}
    await attacker.call('login',{name:'Alice',password},429);
    assert.ok(Number(attacker.lastResponse.headers.get('retry-after'))>0);
    await attacker.call('login',{name:'Bob',password});assert.equal(attacker.state.me.id,bobId);
    app.fixture({action:'expire-limits'});
    await attacker.call('logout',{});await attacker.call('login',{name:'Alice',password});
  });
  await t.test('IP-Grenze begrenzt Passwort-Spraying; Besucher-IP-Header umgehen sie nicht',async()=>{
    const c=app.client('198.51.100.240');await c.call();
    // Invalid types avoid expensive hashing, but consume the exact same request budget.
    for(let i=0;i<120;i++)await c.call('login',{name:`KeinKonto${i}`,password:{}},401,{headers:{'X-Forwarded-For':`203.0.113.${i}`}});
    await c.call('login',{name:'Bob',password},429);
    await c.call();assert.equal(c.state.me,null); // Website remains accessible.
    const other=app.client('198.51.100.241');await other.call();await other.call('login',{name:'Bob',password});
    app.fixture({action:'expire-limits'});
  });
  await t.test('Namensprüfung ist begrenzt und gibt keine weiteren Kontodaten aus',async()=>{
    const c=app.client('198.51.100.242');
    for(let i=0;i<120;i++){const r=await c.call('name&name=Alice');assert.deepEqual(Object.keys(r).sort(),['exists','registrationOpen']);}
    await c.call('name&name=Alice',undefined,429);
    app.fixture({action:'expire-limits'});
  });
  await t.test('Sitzungskennung und CSRF-Token werden erneuert; fremde Kennungen werden nicht übernommen',async()=>{
    const c=app.client();await c.call();const oldCookie=c.cookie,oldToken=c.state.csrf;
    await c.call('login',{name:'Alice',password});assert.notEqual(c.cookie,oldCookie);assert.notEqual(c.state.csrf,oldToken);
    const copied=app.client();copied.cookie=oldCookie;await copied.call();assert.equal(copied.state.me,null);
    const signedInCookie=c.cookie;await c.call('logout',{});copied.cookie=signedInCookie;await copied.call();assert.equal(copied.state.me,null);
    const attackerCookie=c.cookie.split('=')[0]+'=attackerchosenid1234567890';c.cookie=attackerCookie;await c.call();assert.notEqual(c.cookie,attackerCookie);
  });
  await t.test('Serverseitige Admin- und Gäste-Zeitlimits; Hintergrundabfragen verlängern die Sitzung nicht',async()=>{
    const checks=[['Alice','last_activity',21601],['Alice','authenticated_at',86401],['Zentrale','last_activity',1801],['Zentrale','authenticated_at',28801]];
    for(const [name,field,seconds] of checks){
      const c=app.client();await c.call();await c.call('login',{name,password});
      const before=app.fixture({action:'session-info',sid:c.sid});await c.call();
      assert.equal(app.fixture({action:'session-info',sid:c.sid}).last_activity,before.last_activity);
      app.fixture({action:'age-session',sid:c.sid,field,seconds});await c.call();
      assert.equal(c.state.me,null);assert.equal(c.state.sessionExpired,true);
      await c.call('login',{name,password});assert.equal(c.state.me.name,name);
    }
  });
  await t.test('Aktivität verlängert nur die Leerlaufzeit; Ablauf wird auch bei direkten Schreibanfragen geprüft',async()=>{
    const c=app.client();await c.call();await c.call('login',{name:'Alice',password});
    app.fixture({action:'age-session',sid:c.sid,field:'last_activity',seconds:120});
    await c.call('bingo',{index:0,marked:true});
    assert.ok(Date.now()/1000-app.fixture({action:'session-info',sid:c.sid}).last_activity<5);
    app.fixture({action:'age-session',sid:c.sid,field:'last_activity',seconds:21601});
    const result=await c.call('bingo',{index:1,marked:true},403);
    assert.equal(result.sessionExpired,true);
  });
  await t.test('CSRF, Cross-Site-Anfragen, manipulierte Rollen und fremde Benutzer-IDs werden abgewehrt',async()=>{
    await alice.call('bingo',{index:2,marked:true},403,{headers:{'X-CSRF-Token':'wrong'}});
    await alice.call('bingo',{index:2,marked:true},403,{headers:{'Sec-Fetch-Site':'cross-site'}});
    for(const action of ['registration','present','reveal','pools','delete-user','reset'])await alice.call(action,{open:true,targetId:bobId,confirmation:'ZURÜCKSETZEN',password,confirmName:'Bob',kind:'words',terms:['A','B','C']},403);
    const c=app.client();await c.call();await c.call('register',{registrationPin:'0427',name:'Rollenprobe',password,is_admin:1,admin:true});assert.equal(c.state.me.admin,false);
    const before=[...bob.state.me.marked];await alice.call('bingo',{index:3,marked:true,userId:bobId});await bob.call();assert.deepEqual(bob.state.me.marked,before);
    assert.equal(alice.state.results,undefined);assert.equal(alice.state.pools,undefined);
  });
  await t.test('SQL-Injection und fehlerhafte Eingaben liefern keine Interna und verändern keine fremden Daten',async()=>{
    const c=app.client();await c.call();await c.call('login',{name:"' OR 1=1 --",password},401);
    await c.call('name&name[]=Alice',undefined,422);
    await c.call('name&name='+encodeURIComponent("' OR 1=1 --"));assert.equal(c.lastResponse.status,200);
    await c.call('state&action[]=x',undefined,422);
    await c.call('login',undefined,400,{raw:'{"password":"SECRET-MARKER",'});
    await c.call('login',undefined,422,{raw:'["SECRET-MARKER"]'});
    await c.call('login',undefined,413,{raw:JSON.stringify({password:'SECRET-MARKER'+'X'.repeat(100001)})});
    await c.call('login',{name:'Alice',password},415,{headers:{'Content-Type':'text/plain'}});
    await admin.call();assert.ok(admin.state.participants.some(p=>p.id===aliceId));
    assert.doesNotMatch(app.logs,/SECRET-MARKER|Violette Wolken|Stack trace|Fatal error|PHP Warning/);
  });
  await t.test('Reset-Kennwortprüfung ist separat begrenzt; Spiele-Reset umgeht keine Anmeldebegrenzung',async()=>{
    for(let i=0;i<8;i++)await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password:'Falsches Kennwort'},403);
    await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password},429);
    app.fixture({action:'expire-limits'});
    const c=app.client();await c.call();for(let i=0;i<8;i++)await c.call('login',{name:'Zentrale',password:'Falsches Kennwort'},401);
    await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});
    await c.call('login',{name:'Zentrale',password},429);
    await alice.call();assert.equal(alice.state.me,null);
    assert.equal(admin.state.participants.length,0);
  });
});

test('Transport: lokales HTTP bleibt möglich, Produktion verlangt HTTPS',async t=>{
  await t.test('Lokales HTTP bleibt auch mit bereits eingetragener Produktionsdomain vollständig benutzbar',async()=>{
    const app=await server({local:true,config:{public_origin:'https://party.example'}});try{
      const c=app.client();await c.call();
      assert.equal(c.lastResponse.headers.get('strict-transport-security'),null);
      assert.doesNotMatch(c.lastResponse.headers.get('set-cookie'),/; secure/i);
      await c.call('setup',{name:'Lokaladmin',password},200,{headers:{Origin:app.url}});
      assert.equal(c.state.me.admin,true);
    }finally{await app.close();}
  });
  await t.test('Öffentliches HTTP wird vor Sitzung und Datenbank abgelehnt, gefälschte Proxy-Header helfen nicht',async()=>{
    const app=await server({local:false});try{
      const response=await fetch(app.url+'/api.php',{headers:{'X-Forwarded-Proto':'https','X-Forwarded-For':'127.0.0.1'}});
      assert.equal(response.status,426);assert.equal(response.headers.get('set-cookie'),null);
      assert.match(await response.text(),/HTTPS/);
    }finally{await app.close();}
  });
  await t.test('HTTPS-Redirect benutzt nur die konfigurierte Domain; POST-Kennwörter werden nicht weitergeleitet',async()=>{
    const app=await server({local:false,config:{public_origin:'https://party.example'}});try{
      const response=await fetch(app.url,{redirect:'manual',headers:{Host:'attacker.example'}});
      assert.equal(response.status,308);assert.equal(response.headers.get('location'),'https://party.example/');
      assert.equal((await fetch(app.url+'/api.php',{method:'POST',body:'{}',redirect:'manual'})).status,426);
    }finally{await app.close();}
  });
  await t.test('TLS am Webserver setzt Secure-/Host-Cookies und HSTS; Einrichtung braucht einen Schlüssel',async()=>{
    const token='ein-langer-einmaliger-testschluessel-123456';
    const app=await server({local:false,https:true,config:{setup_token:token,public_origin:'https://party.example'}});try{
      const c=app.client('203.0.113.57');await c.call();
      const cookie=c.lastResponse.headers.get('set-cookie');
      assert.match(cookie,/__Host-vsta_/);assert.match(cookie,/; secure/i);assert.match(cookie,/; HttpOnly/i);assert.match(cookie,/; SameSite=Lax/i);assert.match(cookie,/; path=\//i);assert.doesNotMatch(cookie,/domain=/i);
      assert.equal(c.state.localSetup,false);assert.equal(c.lastResponse.headers.get('strict-transport-security'),'max-age=31536000');
      await c.call('setup',{name:'Zentrale',password},403);
      await c.call('setup',{name:'Zentrale',password,setupToken:[]},403);
      await c.call('setup',{name:'Zentrale',password,setupToken:token},403,{headers:{Origin:'https://evil.example'}});
      await c.call('setup',{name:'Zentrale',password,setupToken:token},200,{headers:{Origin:'https://party.example'}});
      assert.equal(c.state.me.admin,true);
      const response=await fetch(app.url,{headers:{Host:'party.example'}});assert.equal(response.status,200);assert.match(response.headers.get('content-security-policy'),/object-src 'none'/);assert.equal(response.headers.get('x-frame-options'),'DENY');assert.equal(response.headers.get('cache-control'),'no-store');
    }finally{await app.close();}
  });
  await t.test('Nur explizit vertraute Infrastruktur-Proxies dürfen TLS bestätigen; Gäste-IP-Adressen bleiben frei',async()=>{
    const app=await server({local:false,config:{trusted_proxies:['127.0.0.1'],public_origin:'https://party.example'}});try{
      const trusted=await fetch(app.url+'/api.php',{headers:{Host:'party.example','X-Forwarded-Proto':'https'}});assert.equal(trusted.status,200);
      const stranger=await fetch(app.url+'/api.php',{method:'POST',body:'{}',headers:{Host:'party.example','X-Forwarded-Proto':'https','X-Test-Client-IP':'198.51.100.200'}});assert.equal(stranger.status,426);
    }finally{await app.close();}
  });
});
