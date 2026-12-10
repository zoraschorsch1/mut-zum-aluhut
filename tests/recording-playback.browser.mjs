import assert from 'node:assert/strict';
import {server,request} from './support.mjs';
import {wav} from './sound-support.mjs';
import {chromium,webkit,devices} from '../.runtime/browser-test/package/index.mjs';

const password='Gespeicherte Aufnahme 2026!';
for(const [name,engine,device] of [
  ['desktop',chromium,{viewport:{width:1440,height:950}}],
  ['android',chromium,devices['Pixel 7']],
  ['iphone',webkit,devices['iPhone 13']],
]){
  if(process.env.VOICE_DEVICE&&process.env.VOICE_DEVICE!==name)continue;
  const app=await server({seedRecordings:false,seedPresentations:false});
  const browser=await engine.launch({headless:true,...(engine===chromium?{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'}:{})});
  try{
    const admin=app.client();await admin.call();await admin.call('setup',{name:'Admin',password});
    await admin.call('registration-pin',{registrationPin:'0427'});await admin.call('registration',{open:true});
    const configure=async enabled=>{
      await admin.call();const pool=admin.state.recordingPhrases;
      await admin.call('recording-phrases',{version:pool.version,terms:pool.items.map(p=>p.text),maxSeconds:10,enabled});
    };
    await configure(true);
    const guest=app.client();await guest.call();await guest.call('register',{name:'Alex',password,registrationPin:'0427',isPresenter:false});
    await guest.call('recording-phrase',{phraseId:guest.state.recordingPhrases.items[0].id,expectedId:'',generation:guest.state.event.generation});
    const data=wav(8,24000);
    const uploaded=await request(app.url+'/upload.php',{method:'POST',headers:{Cookie:guest.cookie,'Content-Type':'application/octet-stream','Content-Length':String(data.length),'X-CSRF-Token':guest.state.csrf,'X-Upload-Kind':'player-recording','X-Event-Generation':String(guest.state.event.generation),'X-Sound-Version':'','X-Phrase-Id':guest.state.recordingPhrases.choice.id},body:data});
    assert.equal(uploaded.status,200);await guest.call();
    const context=await browser.newContext(device),[key,value]=guest.cookie.split('=');
    await context.addCookies([{name:key,value,url:app.url}]);
    await context.addInitScript(()=>{const play=HTMLMediaElement.prototype.play;window.mediaFailures=[];HTMLMediaElement.prototype.play=function(...args){const result=play.apply(this,args);result.catch(e=>window.mediaFailures.push({name:e.name,message:e.message,media:this.error?.message}));return result;};});
    const page=await context.newPage(),errors=[];let polls=0;
    page.on('pageerror',error=>errors.push(error.message));
    page.on('response',response=>{if(response.url().includes('action=state'))polls++;});
    await page.goto(app.url);await page.locator('nav [data-tab=profile]').click();
    const play=page.locator('[data-own-recording-play]'),status=page.locator('[data-own-recording-status]');
    await play.click();
    await page.waitForFunction(()=>document.querySelector('[data-own-recording-audio]')?.currentTime>0.1||document.querySelector('[data-own-recording-status]').textContent.includes('konnte nicht'),{},{timeout:12000});
    if(engine===webkit&&await page.locator('[data-own-recording-audio]').count()===0){
      // Establish the test engine's limitation independently of app/auth/HTTP headers.
      const probe=await context.newPage();
      await probe.route('http://recording-fixture.test/**',route=>{
        if(!route.request().url().endsWith('.wav'))return route.fulfill({contentType:'text/html',body:'<button>Play fixture</button><audio src="/test.wav"></audio><script>document.querySelector("button").onclick=()=>document.querySelector("audio").play().then(()=>window.probeResult="playing",error=>window.probeResult=error.name);</script>'});
        const range=/^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range||'');
        const start=range?Number(range[1]):0,end=range&&range[2]?Math.min(data.length-1,Number(range[2])):data.length-1;
        return route.fulfill({status:range?206:200,contentType:'audio/wav',headers:{'Accept-Ranges':'bytes',...(range?{'Content-Range':`bytes ${start}-${end}/${data.length}`}:{})},body:data.subarray(start,end+1)});
      });
      await probe.goto('http://recording-fixture.test/');
      await probe.locator('button').click();await probe.waitForFunction(()=>window.probeResult,{},{timeout:12000});
      assert.equal(await probe.evaluate(()=>window.probeResult),'NotSupportedError','even a standalone WAV must fail before treating this as an engine limitation');
      await probe.close();await page.bringToFront();
      assert.equal(await play.textContent(),'Aufnahme anhören');
      await configure(false);await page.locator('text=Neue Aufnahmen sind derzeit ausgeschaltet.').waitFor({timeout:12000});
      await play.click();await status.filter({hasText:/konnte nicht/}).waitFor();
      assert.equal(await page.locator('[data-own-recording-audio]').count(),0);
      assert.deepEqual(errors,[]);
      console.log('iphone/WebKit: saved-recording controls, disabled-feature access, retry and decoder error UI passed; standalone WAV also unsupported in this Windows engine, real iPhone playback NOT tested');
      continue;
    }
    const audio=await page.locator('[data-own-recording-audio]').elementHandle(),oldButton=await play.elementHandle(),initialPolls=polls;
    // Force a real re-render as well as ordinary polls while the saved WAV is playing.
    await admin.call('registration',{open:false});
    await page.waitForFunction(()=>document.querySelector('[data-own-recording-audio]')?.currentTime>6.5,{},{timeout:12000});
    assert.ok(polls>initialPolls,`playback crossed a real state poll: ${JSON.stringify({polls,initialPolls,errors,ui:await page.evaluate(()=>({hidden:document.hidden,modal:document.querySelector('#modal').open}))})}`);
    assert.equal(await audio.evaluate(el=>el===document.querySelector('[data-own-recording-audio]')),true);
    assert.equal(await oldButton.evaluate(el=>el.isConnected),false,'profile was re-rendered without replacing the audio');
    assert.equal(await audio.evaluate(el=>el.paused),false);
    assert.equal(await play.textContent(),'Wiedergabe stoppen');
    assert.match(await page.locator('[data-own-recording-progress]').textContent(),/0:0[5-7] \/ 0:08/);
    await status.filter({hasText:'Aufnahme zu Ende.'}).waitFor();
    assert.equal(await play.textContent(),'Aufnahme anhören');
    assert.equal(await page.locator('[data-own-recording-audio]').count(),0);
    // Stop while loading/playing, then retry; no stale callbacks revive the player.
    await play.click();await play.click();
    assert.equal(await page.locator('[data-own-recording-audio]').count(),0);
    await play.click();await page.locator('[data-tab=home]').click();
    assert.equal(await page.locator('[data-own-recording-audio]').count(),0);
    await page.locator('nav [data-tab=profile]').click();await play.click();
    await page.locator('[data-own-recording-edit]').click();
    assert.equal(await page.locator('[data-own-recording-audio]').count(),0);
    await page.locator('[data-voice=cancel]').click();
    // Both admin switches must preserve personal replay.
    const recording=guest.state.recording;
    await admin.call('recording-enabled',{id:recording.id,version:recording.version,expectedEnabled:true,enabled:false});
    await configure(false);
    await page.locator('text=Neue Aufnahmen sind derzeit ausgeschaltet.').waitFor({timeout:12000});
    await play.click();await page.waitForFunction(()=>document.querySelector('[data-own-recording-audio]')?.currentTime>0.1);
    await play.click();
    // A missing file produces a visible, recoverable error.
    await page.route('**/api.php?action=recording&**',route=>route.fulfill({status:404,body:'Not found'}));
    await play.click();await status.filter({hasText:/konnte nicht/}).waitFor();
    assert.equal(await play.textContent(),'Aufnahme anhören');
    await page.unroute('**/api.php?action=recording&**');
    await play.click();await page.waitForFunction(()=>document.querySelector('[data-own-recording-audio]')?.currentTime>0.1);
    // Session invalidation is detected by polling and releases the audio element.
    await guest.call('logout',{});
    await page.waitForFunction(()=>!document.querySelector('[data-own-recording-audio]'),{},{timeout:12000});
    await page.locator('#name-form,#auth-form').waitFor();
    assert.deepEqual(errors,[]);
    console.log(`${name}: native saved WAV playback survives polling/re-render, finishes, stops, retries, respects lifecycle and remains available with recording/pool disabled`);
  }finally{await browser.close();await app.close();}
}

