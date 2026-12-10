// UI-independent recorder. Drafts stay in memory; uploading requires a separate confirmation.
export const MAX_SECONDS=5;
// Playback-only estimate: gated 100ms RMS, not LUFS/ITU BS.1770.
// Read samples without rewriting the AudioBuffer or the stored recording.
export function playbackLevel(channels,sampleRate){
  if(!Array.isArray(channels)||channels.length<1||channels.length>2||!Number.isFinite(sampleRate)||sampleRate<8000||sampleRate>192000)throw Error('Das Audioformat kann nicht ausgeglichen werden.');
  const length=channels[0].length;
  if(!length||channels.some(c=>c.length!==length)||length>sampleRate*31)throw Error('Ungültige Audiodauer.');
  const blocks=[],block=Math.max(1,Math.round(sampleRate*.1));let peak=0,maxPower=0;
  for(let offset=0;offset<length;offset+=block){
    const end=Math.min(length,offset+block);let energy=0;
    for(const channel of channels)for(let i=offset;i<end;i++){
      const value=channel[i];if(!Number.isFinite(value))throw Error('Ungültige Audiodaten.');
      peak=Math.max(peak,Math.abs(value));energy+=value*value;
    }
    const power=energy/((end-offset)*channels.length);blocks.push(power);maxPower=Math.max(maxPower,power);
  }
  const gate=Math.max(1e-6,maxPower/100),active=blocks.filter(p=>p>=gate);
  if(!active.length||peak<1e-4)return{gain:1,silent:true};
  const rms=Math.sqrt(active.reduce((sum,p)=>sum+p,0)/active.length);
  // Target -22dBFS estimated active RMS; +18dB max boost; -2dBFS sample-peak ceiling.
  // One fixed gain per clip avoids pumping. This is not a true-peak limiter or denoiser.
  const gain=Math.min(10**(-22/20)/rms,10**(18/20),10**(-2/20)/peak);
  return{gain,silent:false,peak,rms};
}
export function encodeVoiceWav(buffer,limitSeconds=MAX_SECONDS){
  const rate=24000,n=Math.min(720000,Math.floor(Math.min(buffer.duration,limitSeconds)*rate));
  if(n<2400)throw Error('Die Aufnahme ist zu kurz. Bitte sprich mindestens einen kurzen Satz.');
  const data=new ArrayBuffer(44+n*2),view=new DataView(data);
  const str=(at,value)=>{for(let i=0;i<value.length;i++)view.setUint8(at+i,value.charCodeAt(i));};
  str(0,'RIFF');view.setUint32(4,36+n*2,true);str(8,'WAVEfmt ');view.setUint32(16,16,true);
  view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);str(36,'data');view.setUint32(40,n*2,true);
  // Average source samples over each output interval (mono downmix and bounded resampling).
  const channels=Array.from({length:buffer.numberOfChannels},(_,c)=>buffer.getChannelData(c));
  let peak=0;
  for(let i=0;i<n;i++){
    const from=Math.floor(i*buffer.sampleRate/rate),to=Math.min(buffer.length,Math.max(from+1,Math.floor((i+1)*buffer.sampleRate/rate)));
    let value=0;for(const c of channels)for(let k=from;k<to;k++)value+=c[k];
    value=Math.max(-1,Math.min(1,value/((to-from)*channels.length)));peak=Math.max(peak,Math.abs(value));
    view.setInt16(44+i*2,Math.round(value*(value<0?32768:32767)),true);
  }
  if(peak<0.0001)throw Error('Es war kein Ton zu hören. Bitte Mikrofon prüfen und erneut aufnehmen.');
  return new Blob([data],{type:'audio/wav'});
}

export class VoiceRecorder {
  constructor(onChange=()=>{},maxSeconds=MAX_SECONDS) {
    this.maxSeconds=Math.max(1,Math.min(30,Math.floor(maxSeconds)));this.onChange=onChange;this.phase='idle';this.epoch=0;this.blob=null;this.stream=null;this.context=null;this.source=null;this.recorder=null;this.elapsed=0;this.error='';
    this.onHidden=()=>{if(document.hidden){this.cancelCapture();this.stopPlayback();}};
    this.onLeave=()=>this.dispose();
    document.addEventListener('visibilitychange',this.onHidden);window.addEventListener('pagehide',this.onLeave);
  }
  emit(phase=this.phase,error=''){this.phase=phase;this.error=error;this.onChange({phase,error,elapsed:this.elapsed,hasDraft:!!this.blob});}
  async audioContext(){
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)throw Error('Dieser Browser unterstützt die Audioaufnahme nicht. Bitte einen aktuellen Safari oder Chrome verwenden.');
    if(!this.context)this.context=new Audio();
    await this.context.resume();return this.context;
  }
  async requestMicrophone(){
    this.cancelCapture();this.stopPlayback();this.blob=null;
    const epoch=this.epoch;this.emit('permission');
    try{
      if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('Bitte die Seite über HTTPS in Safari oder Chrome öffnen. Alternativ eine kurze Audiodatei auswählen.');
      await this.audioContext();
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true},video:false});
      if(epoch!==this.epoch||document.hidden){stream.getTracks().forEach(t=>t.stop());return;}
      this.stream=stream;this.emit('ready');
      // Do not keep an idle microphone open indefinitely.
      this.idleTimer=setTimeout(()=>{if(this.phase==='ready'){this.cancelCapture();this.emit('idle','Mikrofon geschlossen. Zum Fortfahren bitte erneut freigeben.');}},60000);
    }catch(error){if(epoch===this.epoch){this.releaseTracks();this.emit('error',error.name==='NotAllowedError'?'Mikrofonzugriff nicht erlaubt. In den Website-Einstellungen von Safari/Chrome das Mikrofon erlauben und erneut versuchen – oder eine Audiodatei auswählen.':error.message);}}
  }
  start(){
    if(this.phase!=='ready'||!this.stream)return;
    clearTimeout(this.idleTimer);this.stopPlayback();this.blob=null;this.elapsed=0;
    const epoch=this.epoch,parts=[];let bytes=0;
    try{
      const mime=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));
      const recorder=new MediaRecorder(this.stream,mime?{mimeType:mime}:{});this.recorder=recorder;
      recorder.ondataavailable=event=>{if(epoch!==this.epoch)return;bytes+=event.data.size;if(bytes>5*1024*1024){this.cancelCapture();this.emit('error','Die Aufnahme war zu groß. Bitte erneut versuchen.');}else if(event.data.size)parts.push(event.data);};
      recorder.onerror=()=>{if(epoch===this.epoch){this.cancelCapture();this.emit('error','Die Aufnahme wurde unterbrochen. Bitte erneut versuchen.');}};
      recorder.onstop=async()=>{
        if(epoch!==this.epoch)return;
        clearInterval(this.tick);clearTimeout(this.stopTimer);this.releaseTracks();this.emit('processing');
        try{await this.prepare(new Blob(parts,{type:recorder.mimeType}),true,epoch);}catch(error){if(epoch===this.epoch)this.emit('error',error.message);}
      };
      recorder.start();this.started=performance.now();this.emit('recording');
      this.tick=setInterval(()=>{this.elapsed=Math.min(this.maxSeconds,(performance.now()-this.started)/1000);this.emit();},100);
      this.stopTimer=setTimeout(()=>this.stop(),this.maxSeconds*1000);
    }catch(error){this.cancelCapture();this.emit('error','Die Aufnahme konnte nicht gestartet werden. '+error.message);}
  }
  stop(){if(this.recorder?.state==='recording'){clearTimeout(this.stopTimer);this.recorder.stop();this.releaseTracks();}}
  async prepare(file,captured=false,epoch=this.epoch){
    if(!file.size||file.size>5*1024*1024)throw Error(`Bitte eine Audiodatei mit maximal 5 MB und ${this.maxSeconds} Sekunden auswählen.`);
    const ctx=await this.audioContext();
    let buffer;try{buffer=await ctx.decodeAudioData(await file.arrayBuffer());}catch{throw Error('Diese Audiodatei kann der Browser nicht lesen. Bitte direkt aufnehmen oder eine WAV-/MP3-Datei auswählen.');}
    if(epoch!==this.epoch)return;
    if(!captured&&buffer.duration>this.maxSeconds)throw Error(`Die Datei ist länger als ${this.maxSeconds} Sekunden. Bitte zuerst kürzen.`);
    // Encoder padding / delayed browser timers never increase the stored duration.
    this.blob=encodeVoiceWav(buffer,this.maxSeconds);this.elapsed=Math.min(this.maxSeconds,buffer.duration);this.emit('review');
  }
  async importFile(file){this.cancelCapture();this.stopPlayback();this.blob=null;const epoch=this.epoch;this.emit('processing');try{await this.prepare(file,false,epoch);}catch(error){if(epoch===this.epoch)this.emit('error',error.message);}}
  async play(){
    if(!this.blob)return;this.stopPlayback();const epoch=this.epoch;
    try{const ctx=await this.audioContext(),buffer=await ctx.decodeAudioData(await this.blob.arrayBuffer());if(epoch!==this.epoch)return;this.source=ctx.createBufferSource();this.source.buffer=buffer;this.source.connect(ctx.destination);this.source.onended=()=>this.stopPlayback();this.source.start();}catch(error){this.emit('error',error.message);}
  }
  stopPlayback(){if(this.source){this.source.onended=null;try{this.source.stop();}catch{}this.source.disconnect();this.source=null;}}
  releaseTracks(){this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;clearTimeout(this.idleTimer);}
  cancelCapture(){this.epoch++;clearTimeout(this.stopTimer);clearInterval(this.tick);if(this.recorder?.state==='recording')this.recorder.stop();this.recorder=null;this.releaseTracks();if(['ready','permission','recording','processing'].includes(this.phase))this.emit('idle');}
  async dispose(){this.cancelCapture();this.stopPlayback();this.blob=null;document.removeEventListener('visibilitychange',this.onHidden);window.removeEventListener('pagehide',this.onLeave);if(this.context){await this.context.close();this.context=null;}}
}
