// Disposable browser QA; never touches the local evening's storage.
import {server} from './support.mjs';
import {createInterface} from 'node:readline';
const app=await server();
const admin=app.client();const password='Nur für isolierte Browsertests 2026!';
await admin.call();await admin.call('setup',{name:'Testzentrale',password});
await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
for(const name of ['Adele','Berta','Carlo','Dora','Emil','Fiona']){
  const guest=app.client();await guest.call();await guest.call('register',{name,password,registrationPin:'0427'});
}
app.fixture({action:'ceremony-seed'});
console.log(`Isolated ceremony QA: ${app.url}`);
console.log('Commands: start, presentation, words, finish, stop');
const input=createInterface({input:process.stdin});
let pending=Promise.resolve();
input.on('line',line=>{pending=pending.then(async()=>{
  const command=line.trim();
  if(command==='start')await admin.call('reveal',{confirmation:'AUFLÖSEN'});
  if(['presentation','words'].includes(command)){
    await admin.call();
    await admin.call('ceremony-step',{kind:command,rank:3-admin.state.ceremony.rankings[command].step,generation:admin.state.event.generation});
  }
  if(command==='finish')await admin.call('ceremony-finish',{generation:admin.state.event.generation});
  if(command==='stop'){await app.close();input.close();process.exit(0);}
  console.log(`${command}: done`);
}).catch(error=>console.error(error));});
process.on('SIGINT',async()=>{await app.close();process.exit(0);});
