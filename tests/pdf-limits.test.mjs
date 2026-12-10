import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {server,request} from './support.mjs';
const password='PDF Grenzen 2026!',limit=40*1024*1024;
async function setup(t){
 const app=await server({seedPresentations:false});t.after(()=>app.close());
 const admin=app.client(),guest=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
 await guest.call();await guest.call('register',{name:'Gast',password,registrationPin:'0427'});return{app,guest};
}
// Large local uploads can exceed 15s on Windows; keep a bounded test-only timeout.
const upload=(app,c,body,type='pdf',extra={})=>request(app.url+'/upload.php',{method:'POST',headers:{Cookie:c.cookie,'X-CSRF-Token':c.state.csrf,'Content-Type':'application/octet-stream','Content-Length':String(body.length),'X-File-Type':type,...extra},body,timeoutMs:60000});
test('Nur PDF: PPTX auch mit altem Konvertierungsheader, PPT und umbenannte Dateien abgewiesen; Bestand unverändert',async t=>{
 const{app,guest}=await setup(t);app.fixture({action:'presentation-ready',id:guest.state.me.id});await guest.call();const old=guest.state.me.presentation.upload.id;
 for(const type of ['pptx','ppt','docx','PDF','']){
  const result=await upload(app,guest,Buffer.from('PK\x03\x04test'),type,{'X-Presentation-Conversion':'pdf'});assert.equal(result.status,422);assert.match((await result.json()).error,/ausschließlich PDF/);
 }
 assert.equal((await upload(app,guest,Buffer.from('PK\x03\x04test'))).status,422);
 await guest.call();assert.equal(guest.state.me.presentation.upload.id,old);assert.equal(guest.state.me.presentation.upload.status,'ready');
});
test('PDF-Größe: genau 40 MiB vollständig gespeichert, ein Byte darüber abgewiesen, alter Upload bleibt erhalten',async t=>{
 const{app,guest}=await setup(t),data=Buffer.alloc(limit,32);data.write('%PDF-1.4\n');
 const response=await upload(app,guest,data);assert.equal(response.status,200,await response.clone().text());await guest.call();
 const id=guest.state.me.presentation.upload.id,file=join(app.storage,'presentations',id,'source.pdf');
 assert.equal((await stat(file)).size,limit);assert.deepEqual(await readFile(file),data);
 app.fixture({action:'presentation-ready',id:guest.state.me.id});await guest.call();const previous=guest.state.me.presentation.upload.id;
 const tooLarge=Buffer.alloc(limit+1,32);tooLarge.write('%PDF-1.4\n');const denied=await upload(app,guest,tooLarge);assert.equal(denied.status,413);assert.match((await denied.json()).error,/40 MiB/);
 await guest.call();assert.equal(guest.state.me.presentation.upload.id,previous);
});
