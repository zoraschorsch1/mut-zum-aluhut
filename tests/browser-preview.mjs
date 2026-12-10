// Disposable browser QA. Uses no real application accounts or configuration.
import {server} from './support.mjs';
import {createInterface} from 'node:readline';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
const app=await server();
const admin=app.client();const password='Nur für isolierte Browsertests 2026!';
await admin.call();await admin.call('setup',{name:'Testzentrale',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
const attacker=app.client();await attacker.call();await attacker.call('register',{registrationPin:'0427',name:'<img src=x onerror=alert(1)>',password});
app.fixture({action:'election-complete'});
await admin.call('present',{targetId:attacker.state.me.id});
const payloads=['<img src=x onerror=alert(2)>','</textarea><script>alert(3)</script>','"><svg onload=alert(4)>'];
await admin.call('pools',{kind:'words',terms:payloads});
await admin.call('pools',{kind:'bingo',terms:Array.from({length:16},(_,i)=>payloads[0]+i)});
const guest=app.client();await guest.call();await guest.call('register',{registrationPin:'0427',name:'Browsergast',password});
await guest.call('rate',{targetId:attacker.state.me.id,scores:[8,7,9],guesses:payloads});
console.log(`Isolated browser QA: ${app.url}`);
console.log('Commands: expire-guests, reset-guest-password, reveal, stop');
const input=createInterface({input:process.stdin});
input.on('line',async line=>{
  if(line.trim()==='reset-guest-password'){
    await admin.call('reset-user-password',{targetId:guest.state.me.id,adminPassword:password,temporaryPassword:'Vorläufiges Kennwort im Browsertest 2026!',repeatPassword:'Vorläufiges Kennwort im Browsertest 2026!'});
    console.log('Browsergast now requires a password change.');
  }
  if(line.trim()==='reveal'){await admin.call('reveal',{confirmation:'AUFLÖSEN'});console.log('Isolated event revealed.');}
  if(line.trim()==='expire-guests') {
    for(const file of await readdir(join(app.storage,'sessions'))) {
      if(file.startsWith('sess_') && (await readFile(join(app.storage,'sessions',file),'utf8')).includes('admin|b:0;'))app.fixture({action:'age-session',sid:file.slice(5),field:'last_activity',seconds:21601});
    }
    console.log('Guest sessions expired in isolated fixture.');
  }
  if(line.trim()==='stop'){await app.close();input.close();process.exit(0);}
});
process.on('SIGINT',async()=>{await app.close();process.exit(0);});
