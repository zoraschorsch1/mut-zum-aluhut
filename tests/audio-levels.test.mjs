import test from 'node:test';
import assert from 'node:assert/strict';
import {playbackLevel,encodeVoiceWav} from '../public/voice-recorder.js';
const rate=24000;
const voice=(amplitude,seconds=3,silence=0)=>Float32Array.from({length:rate*(seconds+silence)},(_,i)=>i<rate*seconds?amplitude*Math.sin(i*2*Math.PI*180/rate):0);
const db=value=>20*Math.log10(value);
test('Audiopegel: gleicher Sprachverlauf leise/laut wird angeglichen, Samples und WAV bleiben unverändert',async()=>{
 const quiet=voice(.02),loud=voice(.5),before=quiet.slice();
 const a=playbackLevel([quiet],rate),b=playbackLevel([loud],rate);
 assert.ok(a.gain>1&&b.gain<1);assert.ok(Math.abs(db(a.rms*a.gain)-db(b.rms*b.gain))<.001);
 assert.ok(Math.abs(db(a.rms*a.gain)+22)<.001);assert.deepEqual(quiet,before);
 const buffer={duration:3,sampleRate:rate,length:quiet.length,numberOfChannels:1,getChannelData:()=>quiet};
 const original=new Uint8Array(await encodeVoiceWav(buffer).arrayBuffer());playbackLevel([quiet],rate);
 assert.deepEqual(new Uint8Array(await encodeVoiceWav(buffer).arrayBuffer()),original);
});
test('Audiopegel: Pausen/Stille, Verstärkungsgrenze und Peakreserve inklusive Stereo/Decoder-Overshoot',()=>{
 const a=playbackLevel([voice(.02)],rate),paused=playbackLevel([voice(.02,3,7)],rate);assert.ok(Math.abs(a.gain-paused.gain)<.00001);
 assert.deepEqual(playbackLevel([new Float32Array(rate)],rate),{gain:1,silent:true});
 assert.equal(playbackLevel([voice(.0001)],rate).gain,1);
 assert.ok(db(playbackLevel([voice(.002)],rate).gain)<=18+.00001);
 for(const peak of [1,1.3]){const data=voice(.02);data[1000]=peak;const x=playbackLevel([data],rate);assert.ok(db(peak*x.gain)<=-2+.00001);}
 const stereo=playbackLevel([voice(.02),voice(.9)],rate);assert.ok(db(stereo.peak*stereo.gain)<=-2+.00001);
});
test('Audiopegel: Dauer, Kanäle, Abtastrate und nicht endliche Werte werden begrenzt',()=>{
 for(const args of [[[],rate],[[new Float32Array(0)],rate],[[voice(.2),new Float32Array(2)],rate],[[voice(.2)],NaN],[[voice(.2)],7999],[[voice(.2)],192001],[[new Float32Array([NaN])],rate],[[new Float32Array([Infinity])],rate],[[new Float32Array(rate*32)],rate]])assert.throws(()=>playbackLevel(...args));
 for(const sampleRate of [8000,44100,48000,96000,192000]){const data=Float32Array.from({length:sampleRate},(_,i)=>.1*Math.sin(i*2*Math.PI*180/sampleRate));assert.ok(Number.isFinite(playbackLevel([data],sampleRate).gain));}
});
