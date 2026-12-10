import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp, rm, readFile, writeFile, mkdir} from 'node:fs/promises';
import {resolve, join, sep} from 'node:path';
import {once} from 'node:events';
import {finishCeremony,request,php,phpArgs} from './support.mjs';
import {wav} from './sound-support.mjs';

const root=resolve(import.meta.dirname,'..');
const runtime=join(root,'.runtime');


test('Vollständiger Abend mit getrennten Sitzungen und geschützten Admin-Aktionen', async t=>{
  await mkdir(runtime,{recursive:true});
  const storage=await mkdtemp(join(runtime,'integration-'));
  await writeFile(join(storage, 'config.php'), '<?php return [];');
  const port=18000+Math.floor(Math.random()*9000);
  const base=`http://127.0.0.1:${port}/api.php`;
  const child=spawn(php,['-d',`sys_temp_dir=${storage}`,...phpArgs,'-S',`127.0.0.1:${port}`,'-t',join(root,'public')], {cwd:root,env:{...process.env,VSTA_STORAGE:storage,VSTA_DSN:'sqlite:'+join(storage,'vsta.sqlite'),VSTA_CONFIG_FILE:join(storage,'config.php'),VSTA_LOCAL:'1'},windowsHide:true,stdio:['ignore','ignore','pipe']});
  let logs=''; child.stderr.on('data', chunk=>logs+=chunk);
  t.after(async()=>{
    if(child.exitCode===null) { child.kill(); await once(child,'exit'); }
    // Only remove this test's newly created directory under .runtime.
    if(resolve(storage).startsWith(resolve(runtime)+sep) && storage.split(/[\\/]/).at(-1).startsWith('integration-')) await rm(storage,{recursive:true,force:true});
  });
  let ready=false;
  for(let i=0;i<50;i++) {
    try { if((await fetch(base)).ok) {ready=true;break;} } catch {}
    await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(ready,logs);
  function client() {
    return {
      cookie:'',state:null,
      async call(action='state', body, expected=200, csrf=true) {
        const response=await fetch(`${base}?action=${action}`,{method:body===undefined?'GET':'POST',headers:{Cookie:this.cookie,...(body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf?this.state?.csrf||'':'wrong'})},body:body===undefined?undefined:JSON.stringify(body)});
        for(const cookie of response.headers.getSetCookie()) this.cookie=cookie.split(';')[0];
        let result=await response.json();
        assert.equal(response.status,expected,`${action}: ${JSON.stringify(result)}`);
        if(action==='register'&&response.status===200){
          assert.equal(result.me.recordingRequired,true);
          this.state=result;result=await this.call('recording-phrase',{phraseId:result.recordingPhrases.items[0].id,expectedId:'',generation:result.event.generation});
          const audio=wav(1,24000),recorded=await request(base.replace('/api.php','/upload.php'),{method:'POST',headers:{Cookie:this.cookie,'Content-Type':'application/octet-stream','Content-Length':String(audio.length),'X-CSRF-Token':result.csrf,'X-Upload-Kind':'player-recording','X-Event-Generation':String(result.event.generation),'X-Sound-Version':'','X-Phrase-Id':result.recordingPhrases.choice.id},body:audio});
          const recordedText=await recorded.text();assert.equal(recorded.status,200,recordedText.slice(0,500));try{result=JSON.parse(recordedText);}catch{throw Error(recordedText.slice(0,700));}
          const prepared=spawnSync(php,[...phpArgs,join(root,'tests/fixture.php')],{cwd:root,env:{...process.env,VSTA_STORAGE:storage,VSTA_DSN:'sqlite:'+join(storage,'vsta.sqlite'),VSTA_CONFIG_FILE:join(storage,'config.php'),VSTA_LOCAL:'1'},input:JSON.stringify({action:'presentation-ready',id:result.me.id}),encoding:'utf8',windowsHide:true});
          assert.equal(prepared.status,0,prepared.stderr);result.me.presentation=JSON.parse(prepared.stdout).presentation;
        }
        if(result.csrf)this.state=result;
        return result;
      },
    };
  }
  const admin=client(),alice=client(),bob=client(),charlie=client(),stranger=client();
  const password='Testsicher-2026!';
  let aliceId,bobId,charlieId,aliceWords,aliceBingo;
  await t.test('Einrichtung ist einmalig, CSRF wird geprüft und es gibt keine Standardkennwörter',async()=>{
    await admin.call(); assert.equal(admin.state.setupNeeded,true);
    await admin.call('setup',{name:'Zentrale',password},403,false);
    await admin.call('setup',{name:'Zentrale',password});
    assert.equal(admin.state.me.admin,true);
    assert.equal(admin.state.event.registrationOpen,false);
    await stranger.call();
    await stranger.call('setup',{name:'Angreifer',password},409);
    await stranger.call('registration',{open:true},401);
  });
  await t.test('Registrierung ist zunächst geschlossen und weist dann dauerhaft drei Wörter und 16 Bingo-Felder zu',async()=>{
    await alice.call();
    await alice.call('register',{registrationPin:'0427',name:'Alice',password},403);
    await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
    await alice.call('register',{registrationPin:'0427',name:'Alice',password});
    aliceId=alice.state.me.id;
    aliceWords=alice.state.me.words;
    aliceBingo=alice.state.me.bingo;
    assert.equal(new Set(aliceWords).size,3);
    assert.equal(new Set(aliceBingo).size,16);
    await stranger.call('register',{registrationPin:'0427',name:'  ALICE  ',password},409);
    await alice.call('registration',{open:false},403);
  });
  await t.test('Begriffspools sind bearbeitbar, validiert und verändern vorhandene Zuteilungen nicht',async()=>{
    await admin.call('pools',{kind:'words',terms:['A','a','B']},422);
    await admin.call('pools',{kind:'bingo',terms:['Zu wenig']},422);
    await admin.call('pools',{kind:'words',terms:Array.from({length:300},(_,i)=>`Poolwort ${i}`)});
    assert.equal(admin.state.pools.words.length,300);
    await admin.call('pools',{kind:'words',terms:['Heißluftfritteuse','Taschenlampe','Milchschaum','MILCHSCHAUM']});
    assert.equal(admin.state.pools.words.length,3);
    await bob.call(); await bob.call('register',{registrationPin:'0427',name:'Bob',password}); bobId=bob.state.me.id;
    assert.deepEqual([...bob.state.me.words].sort(),['Heißluftfritteuse','Taschenlampe','Milchschaum'].sort());
    await charlie.call(); await charlie.call('register',{registrationPin:'0427',name:'Charlie',password}); charlieId=charlie.state.me.id;
    await alice.call();
    assert.deepEqual(alice.state.me.words,aliceWords);
    assert.deepEqual(alice.state.me.bingo,aliceBingo);
  });
  await t.test('Geschlossene Registrierung sperrt nur neue Konten; Anmelden erhält Wörter und Karten',async()=>{
    await admin.call('registration',{open:false});
    await stranger.call('register',{registrationPin:'0427',name:'Dora',password},403);
    await alice.call('logout',{});
    await alice.call('login',{name:'Alice',password:'Falsches-Kennwort'},401);
    await alice.call('login',{name:' alice ',password});
    assert.deepEqual(alice.state.me.words,aliceWords);
    assert.deepEqual(alice.state.me.bingo,aliceBingo);
  });
  await t.test('Ungeöffnete und eigene Vorträge sind nicht bewertbar; geheime Daten fehlen in der API',async()=>{
    await admin.call('present',{targetId:aliceId},409);
    await admin.call('certificate-settings',{president2Name:'Testminister'});
    await admin.call('election-start',{confirmation:'WAHL STARTEN'});
    const election=admin.state.election;
    await bob.call('election-vote',{electionId:election.id,round:election.round,candidateId:aliceId});
    await admin.call('election-close',{electionId:election.id,round:election.round,confirmation:'RUNDE SCHLIESSEN'});
    await alice.call('rate',{targetId:bobId,scores:[5,5,5],guesses:['','','']},409);
    await admin.call('present',{targetId:aliceId});
    await alice.call('rate',{targetId:aliceId,scores:[5,5,5],guesses:['','','']},403);
    await alice.call();
    assert.equal(alice.state.results,undefined);
    assert.equal(alice.state.pools,undefined);
    assert.ok(alice.state.participants.every(p=>!('words' in p)&&!('password_hash' in p)&&!('bingo' in p)));
    await stranger.call(); assert.equal(stranger.state.participants,undefined);
  });
  await t.test('Bewertungen erlauben 0 bis 10 und Worttipps lassen sich vor der Auflösung mehrfach ändern',async()=>{
    await admin.call('present',{targetId:bobId});
    await alice.call('rate',{targetId:bobId,scores:[-1,10,8],guesses:['','','']},422);
    await alice.call('rate',{targetId:bobId,scores:[0,11,8],guesses:['','','']},422);
    await alice.call('rate',{targetId:bobId,scores:[0,2.5,8],guesses:['','','']},422);
    await alice.call('rate',{targetId:bobId,scores:[10,10,10],guesses:['erst','noch','falsch']});
    await admin.call('present',{targetId:charlieId});
    await alice.call('rate',{targetId:bobId,scores:[0,10,8],guesses:['HEISSLUFTFRITTEUSE','Taschenlampe','Taschenlampe']});
    assert.equal(alice.state.ratings.length,1);
    assert.equal(alice.state.ratings[0].scores[0],0);
    assert.equal(alice.state.results,undefined);
    await charlie.call('rate',{targetId:bobId,scores:[10,10,10],guesses:['','','']});
    await bob.call('rate',{targetId:aliceId,scores:null,guesses:['nur','Worttipps','']});
    assert.equal(bob.state.ratings[0].scores,null);
  });
  await t.test('Bingo-Markierungen sind dauerhaft und lassen sich zurücknehmen',async()=>{
    for(let index=0;index<4;index++) await alice.call('bingo',{index,marked:true});
    await alice.call('bingo',{index:3,marked:false});
    assert.deepEqual(alice.state.me.marked,[0,1,2]);
    await alice.call('bingo',{index:3,marked:true});
    await alice.call('logout',{}); await alice.call('login',{name:'Alice',password});
    assert.deepEqual(alice.state.me.marked,[0,1,2,3]);
  });
  await t.test('Einzelnes Löschen entfernt empfangene und abgegebene Daten, beendet den aktiven Vortrag und entzieht Sitzungen den Zugriff',async()=>{
    await bob.call('rate',{targetId:charlieId,scores:[4,4,4],guesses:['','','']});
    await admin.call('delete-user',{targetId:charlieId,confirmName:'Falscher Name'},422);
    await alice.call('delete-user',{targetId:charlieId,confirmName:'Charlie'},403);
    await admin.call('delete-user',{targetId:charlieId,confirmName:'Charlie'});
    assert.equal(admin.state.event.currentId,null);
    await charlie.call(); assert.equal(charlie.state.me,null);
    await charlie.call('bingo',{index:0,marked:true},401);
    await bob.call(); assert.equal(bob.state.ratings.some(r=>r.targetId===charlieId),false);
    await admin.call('delete-user',{targetId:admin.state.me.id,confirmName:'Zentrale'},404);
  });
  await t.test('Auflösung sperrt alle Eingaben und berechnet getrennte Rankings mit eindeutigen normalisierten Worttreffern',async()=>{
    await alice.call('reveal',{confirmation:'AUFLÖSEN'},403);
    await admin.call('reveal',{confirmation:'falsch'},422);
    await admin.call('reveal',{confirmation:'AUFLÖSEN'});
    assert.equal(admin.state.results,undefined);
    await finishCeremony(admin);
    await alice.call();
    assert.equal(alice.state.event.revealed,true);
    const aliceResult=alice.state.results.find(r=>r.id===aliceId);
    const bobResult=alice.state.results.find(r=>r.id===bobId);
    assert.equal(aliceResult.hits,2);
    assert.equal(aliceResult.bingoLines,1);
    assert.equal(aliceResult.average,null);
    assert.equal(bobResult.average,6);
    assert.equal(bobResult.votes,1);
    assert.deepEqual(bobResult.averages,[0,10,8]);
    assert.equal(bobResult.words.length,3);
    await alice.call('rate',{targetId:bobId,scores:[1,1,1],guesses:['','','']},409);
    await alice.call('bingo',{index:4,marked:true},409);
    await admin.call('registration',{open:true},409);
    await admin.call('present',{targetId:aliceId},409);
  });
  await t.test('Vollständiger Reset erfordert Kennwort und Bestätigung, entfernt alles außer dem Admin und stellt Demo-Pools wieder her',async()=>{
    await admin.call('reset',{confirmation:'falsch',password},422);
    await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password:'falsch'},403);
    const oldGeneration=admin.state.event.generation;
    await admin.call('reset',{confirmation:'ZURÜCKSETZEN',password});
    assert.equal(admin.state.me.name,'Zentrale');
    assert.equal(admin.state.participants.length,0);
    assert.equal(admin.state.event.registrationOpen,false);
    assert.equal(admin.state.event.revealed,false);
    assert.equal(admin.state.event.generation,oldGeneration+1);
    assert.equal(admin.state.pools.words.length,60);
    await alice.call(); assert.equal(alice.state.me,null);
    await bob.call(); assert.equal(bob.state.me,null);
    await alice.call('login',{name:'Alice',password},401);
    await admin.call('registration',{open:true});
    await alice.call('register',{registrationPin:'0427',name:'Alice',password});
    assert.notEqual(alice.state.me.id,aliceId);
    assert.equal(alice.state.ratings.length,0);
    assert.deepEqual(alice.state.me.marked,[]);
  });
  await t.test('Ausgelieferter HTML-Einstieg setzt eine restriktive CSP und lädt ohne externe Dienste',async()=>{
    const response=await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    const html=await response.text();
    assert.match(html,/width=device-width/);
    assert.doesNotMatch(html,/<script[^>]+https?:/);
    const dbBytes=await readFile(join(storage,'vsta.sqlite'));
    assert.equal(dbBytes.includes(Buffer.from(password)),false);
    assert.doesNotMatch(logs,/Fatal error|Uncaught|PHP Warning/);
  });
});
