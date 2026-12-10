import assert from 'node:assert/strict';
import {server} from './support.mjs';
import {wav} from './sound-support.mjs';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';
const fake=resolve('.runtime/voice-test-input.wav');await writeFile(fake,wav(8,24000));
for(const [name,engine,device] of [['desktop',chromium,{viewport:{width:1440,height:900}}],['android',chromium,devices['Pixel 7']],['iphone',webkit,devices['iPhone 13']]]){
 const app=await server({seedRecordings:false}),browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',`--use-file-for-fake-audio-capture=${fake}`]}:{})});
 try{
  const page=await browser.newPage(device);await page.goto(app.url);
  await page.evaluate(async()=>{window.voiceModule=await import('/voice-recorder.js');window.voiceEvents=[];window.voice=new voiceModule.VoiceRecorder(event=>voiceEvents.push(event));const b=document.createElement('button');b.id='test-permission';b.textContent='Freigeben';b.onclick=()=>voice.requestMicrophone();document.body.append(b);});
  await page.locator('#test-permission').click();
  if(engine===webkit){await page.waitForFunction(()=>voice.phase==='error');assert.match(await page.evaluate(()=>voice.error),/Browser|HTTPS/);console.log('iphone/WebKit: graceful unsupported-browser handling; no physical iPhone recording tested');continue;}
  await page.waitForFunction(()=>voice.phase==='ready');assert.equal(await page.evaluate(()=>voice.blob),null);
  await page.evaluate(()=>{window.originalStream=voice.stream;voice.start();});await page.waitForFunction(()=>voice.phase==='review',{},{timeout:15000});
  const encoded=await page.evaluate(async()=>({size:voice.blob.size,bytes:[...new Uint8Array(await voice.blob.arrayBuffer())],tracks:originalStream.getTracks().map(t=>t.readyState),elapsed:voice.elapsed}));
  assert.ok(encoded.elapsed<=5);assert.ok(encoded.size<=240044);assert.deepEqual(encoded.tracks,['ended']);assert.equal(Buffer.from(encoded.bytes).toString('ascii',0,4),'RIFF');
  await page.evaluate(()=>voice.play());assert.equal(await page.evaluate(()=>!!voice.source),true);
  const long=[...wav(5.1,24000)],short=[...wav(1,24000)];
  await page.evaluate(async bytes=>voice.importFile(new Blob([new Uint8Array(bytes)],{type:'audio/wav'})),long);assert.equal(await page.evaluate(()=>voice.phase),'error');assert.match(await page.evaluate(()=>voice.error),/länger als 5/);
  await page.evaluate(async bytes=>voice.importFile(new Blob([new Uint8Array(bytes)],{type:'audio/wav'})),short);assert.equal(await page.evaluate(()=>voice.phase),'review');
  await page.locator('#test-permission').click();await page.waitForFunction(()=>voice.phase==='ready');await page.evaluate(()=>{window.cancelledStream=voice.stream;voice.start();voice.cancelCapture();});
  assert.equal(await page.evaluate(()=>voice.phase),'idle');assert.deepEqual(await page.evaluate(()=>cancelledStream.getTracks().map(t=>t.readyState)),['ended']);
  await page.evaluate(()=>voice.dispose());console.log(name+': native MediaRecorder with synthetic microphone, two-step start, auto-stop, PCM conversion, playback, import limit and cancellation passed');
 }finally{await browser.close();await app.close();}
}
