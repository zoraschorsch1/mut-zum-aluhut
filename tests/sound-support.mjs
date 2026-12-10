import {request} from './support.mjs';
export function wav(seconds=0.25,rate=8000){
 const n=Math.floor(rate*seconds),b=Buffer.alloc(44+n*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++)b.writeInt16LE(Math.round(Math.sin(i*2*Math.PI*440/rate)*1000),44+i*2);
 return b;
}
export function mp3(frames=10){const f=Buffer.alloc(417);f.set([0xff,0xfb,0x90,0]);return Buffer.concat(Array.from({length:frames},()=>f));}
export async function soundUpload(app,admin,{slot='1',data=wav(),format='wav',version='',headers={}}={}){
 return request(app.url+'/upload.php',{method:'POST',headers:{Cookie:admin.cookie,'Content-Type':'application/octet-stream','Content-Length':String(data.length),'X-CSRF-Token':admin.state.csrf,'X-Upload-Kind':'question-sound','X-File-Type':format,'X-Sound-Slot':String(slot),'X-Sound-Version':version,'X-Sound-Name':encodeURIComponent('Testton.'+format),'X-Event-Generation':String(admin.state.event.generation),...headers},body:data});
}
export const soundRead=(app,admin,sound)=>request(`${app.url}/api.php?action=sound&slot=${sound.slot}&version=${sound.version}`,{headers:{Cookie:admin.cookie}});
