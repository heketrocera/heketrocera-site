const test=require('node:test'),assert=require('node:assert/strict'),C=require('../assets/compression-engine.js'),A=require('../assets/compression-audio.js'),V=require('../assets/compression-visuals.js'),B=require('../assets/compression-cabinet.js');
const signal={rate:8000,channels:[Float32Array.from({length:1201},(_,i)=>.7*Math.sin(i*.15)+.1*Math.sin(i*2.8)),Float32Array.from({length:1201},(_,i)=>.4*Math.cos(i*.2))]};
test('G.711 and IMA create genuine WAV containers, preserve sample counts and decode finite stereo PCM',()=>{
 for(const codec of A.portable){const bytes=A.encode(signal,codec),out=A.readWav(bytes);assert.equal(C.identify(bytes,'sample.wav').format,'WAV');assert.equal(out.rate,8000);assert.equal(out.channels.length,2);assert.equal(out.channels[0].length,1201);assert.ok(out.channels.every(ch=>ch.every(Number.isFinite)));assert.ok(A.metrics(signal,out).err<.2);}
 assert.equal(A.muEncode(0),255);assert.equal(A.muDecode(255),0);assert.equal(A.aEncode(0),213);assert.ok(Math.abs(A.aDecode(213))<.001);
});
test('predictive DPCM packs nibbles and actually decodes its encoded differences',()=>{
 const bytes=A.encode(signal,'dpcm');assert.equal(bytes.length,1201);const out=A.decode(bytes,'dpcm',signal);assert.ok(out.channels.every(ch=>ch.every(x=>Number.isInteger(x*32))));assert.ok(A.metrics(signal,out).err>0);
});
test('FFT round-trip and spectral overlap-add are numerically stable; frequency removal changes the source',()=>{
 const re=Float64Array.from({length:64},(_,i)=>Math.sin(i*.3)),orig=re.slice(),im=new Float64Array(64);A.fft(re,im);A.fft(re,im,true);assert.ok(re.every((v,i)=>Math.abs(v-orig[i])<1e-10));
 const clean=A.spectral(signal,{...C.defaults(),spectralOn:true,spectralBits:16});assert.ok(A.metrics(signal,clean).err<.000001);
 const low=A.spectral(signal,{...C.defaults(),spectralOn:true,spectralBits:16,spectralHigh:500});assert.ok(A.metrics(signal,low).err>.02);
 const frozen=A.spectral(signal,{...C.defaults(),spectralOn:true,spectralFreeze:100});assert.ok(A.metrics(signal,frozen).err>.001);
});
test('packet loss and buffer model is deterministic; stereo and dynamics have independent effects',()=>{
 const s={...C.defaults(),packetOn:true,packetLoss:100,packetConceal:'mute'};const p=A.packets(signal,s);assert.ok(p.map.every(n=>n===2));assert.ok(p.audio.channels.every(ch=>ch.every(x=>x===0)));
 const a=A.packets(signal,{...s,packetLoss:40,bufferShift:100}),b=A.packets(signal,{...s,packetLoss:40,bufferShift:100});assert.deepEqual(a.map,b.map);assert.deepEqual(a.audio,b.audio);
 assert.ok(A.metrics(signal,A.midSide(signal,{...s,midSideOn:true,sideBits:2})).err>.01);
 assert.ok(A.rms(A.dynamics(signal,{...s,dynamicsOn:true,dynamicsThreshold:-40,dynamicsRatio:10}))<A.rms(signal));assert.equal(A.compressorGain(-30,-18,4,6),0);
});
test('actual generation chain accepts heterogeneous codecs; null test exposes sample rate and stereo loss',async()=>{
 const state={...C.defaults(),audioRate:8000,audioBits:16,audioStages:3,audioStage1:'pcm16',audioStage2:'mulaw',audioStage3:'ima',audioGenerations:3};
 const r=await A.process(signal,state);assert.deepEqual(r.log.map(x=>x.codec),['pcm16','mulaw','ima']);assert.equal(r.stream.codec,'ima');assert.ok(r.metrics.err>0);assert.ok(r.log[2].bytes<r.log[0].bytes);
 const reduced=await A.process(signal,{...state,audioRate:4000,audioChannels:'mono',audioGenerations:1});assert.equal(reduced.processed.rate,4000);assert.equal(reduced.original.rate,8000);assert.equal(reduced.residual.channels.length,2);
 assert.ok(reduced.metrics.err>.05);assert.equal(reduced.spectra.original.rate,reduced.spectra.processed.rate);
 for(let i=0;i<reduced.residual.channels[0].length;i++)assert.ok(Math.abs(reduced.original.channels[0][i]-reduced.aligned.channels[0][i]-reduced.residual.channels[0][i])<1e-6);
});
test('automation selects generation and time-varying effective sampling rate rather than changing duration',async()=>{
 const s={...C.defaults(),audioRate:8000,audioBits:16,mod:true,target:'audioRate',modMode:'steps',points:[{x:0,y:0},{x:.5,y:1}],modLow:0,modHigh:100};
 const a=A.rateMod(signal,s);assert.equal(a.channels[0].length,signal.channels[0].length);assert.equal(a.channels[0][2],a.channels[0][0]);assert.notEqual(a.channels[0][700],a.channels[0][701]);
 const r=await A.process(signal,{...s,target:'audioGenerations',audioStages:2,audioStage1:'pcm16',audioStage2:'dpcm'});assert.equal(r.log.length,8);assert.ok(r.processed.channels[0].every(Number.isFinite));
});
test('measurement routes use only available values and the selected medium; recipe stores controls not data',()=>{
 const s=C.validateSettings({...C.defaults(),route1Source:'audioRatio',route1Target:'lumaQuant',route1Depth:100,route2Source:'imageError',route2Target:'audioBits',route2Depth:-100,audioLoop:true,packetOn:true,patchTranspose:99});
 assert.equal(C.routeSettings(s,{audioRatio:1,imageError:1},'image').lumaQuant,64);assert.equal(C.routeSettings(s,{audioRatio:1,imageError:1},'audio').audioBits,2);assert.equal(C.routeSettings(s,{},'image').lumaQuant,s.lumaQuant);
 const p=C.project({...s,measurements:{audioRatio:1},audio:signal});assert.equal(p.settings.patchTranspose,24);assert.equal(p.settings.audioLoop,true);assert.ok(!('measurements' in p.settings));assert.ok(!('audio' in p.settings));
});
test('all audio and image visualisers render actual analysis data, and playback phase can animate a spectrogram',async()=>{
 const s={...C.defaults(),audioRate:8000,audioStages:1,audioStage1:'mulaw',audioGenerations:2,packetOn:true,packetLoss:50},
 r=await A.process(signal,s),f=C.pattern('noise',32,24,.3,4),image=await B.processGenerations(f,{...s,stages:[{codec:'qoi',quality:100}],corruption:20},0,{encode:(f,k)=>C.encodePortable(f,k),decode:(b,k)=>C.decodePortable(b,k)});
 for(const mode of V.audioViews){const out=V.render(mode,r,s,.4,120,72,{x:.5,y:.5},true);assert.equal(out.data.length,120*72*4);assert.ok(out.data.some((v,i)=>i%4!==3&&v>100),mode);}
 for(const mode of V.imageViews){const out=V.render(mode,image,s,.4,120,72);assert.equal(out.data.length,120*72*4);}
 assert.notDeepEqual(V.render('spectrogram',r,s,.2,120,72,undefined,true).data,V.render('spectrogram',r,s,.8,120,72,undefined,true).data);
});
test('reference model refreshes keyframes, holds references and produces a tile map',()=>{
 const s={...C.defaults(),temporalOn:true,temporalMode:'freeze',temporalStrength:100,keyframeInterval:3},h={};
 const first=C.pattern('gradient',24,15,0),next=C.pattern('gradient',24,15,.5);assert.equal(V.temporal(first,s,h,0).keyframe,true);
 const out=V.temporal(next,s,h,1);assert.equal(out.loss,1);assert.deepEqual(out.frame.data,first.data);assert.ok(out.map.every(v=>v===1));
 assert.equal(V.temporal(next,s,h,3).keyframe,true);assert.deepEqual(V.temporal(next,{...s,temporalOn:false},h,4).frame.data,next.data);
});
test('PCX RGB RLE and Radiance shared-exponent raster are real formats with bounded decoders',()=>{
 const f=C.pattern('gradient',37,29,.5);const pcx=C.encodePortable(f,'pcx');assert.equal(C.identify(pcx,'x.pcx').format,'PCX');assert.deepEqual(C.decodePortable(pcx,'pcx').data,f.data);
 const hdr=C.encodePortable(f,'rgbe');assert.equal(C.identify(hdr,'x.hdr').format,'RGBE');assert.ok(C.metrics(f,C.decodePortable(hdr,'rgbe')).mae<2);
 assert.throws(()=>C.decodePortable(pcx.slice(0,-20),'pcx'));assert.throws(()=>C.decodePortable(hdr.slice(0,-20),'rgbe'));
});
test('isolate and remove audio/image bitplanes act on real sample and channel bits',()=>{
 const a={rate:8000,channels:[Float32Array.of(3/32768,7/32768,-1)]},s={...C.defaults(),audioBitMode:'keep',audioBitIndex:1};
 assert.deepEqual([...A.bitplane(a,s).channels[0]],[2/32768,2/32768,0]);
 assert.deepEqual([...A.bitplane(a,{...s,audioBitMode:'remove'}).channels[0]],[1/32768,5/32768,-1]);
 const f=C.frame(1,1,Uint8ClampedArray.of(255,15,3,255)),z=C.bitplaneImage(f,{...C.defaults(),imageBitMode:'keep',imageBitIndex:3,imageBitChannel:'green'});
 assert.deepEqual([...z.data],[255,8,3,255]);
});
test('worker entry point runs the same audio chain and transfers analysis data',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),dir=path.join(__dirname,'../assets');
 let message;const env={console,TextEncoder,TextDecoder,Blob,postMessage(data,transfers){message={data,transfers};}};
 env.self=env;vm.createContext(env);env.importScripts=(...files)=>files.forEach(file=>vm.runInContext(fs.readFileSync(path.join(dir,file),'utf8'),env));
 vm.runInContext(fs.readFileSync(path.join(dir,'compression-audio-worker.js'),'utf8'),env);
 await env.onmessage({data:{audio:signal,settings:{...C.defaults(),audioRate:8000,audioStage1:'mulaw'}}});
 assert.ok(message.data.result);assert.equal(message.data.result.stream.codec,'mulaw');assert.ok(message.transfers.length>5);
});


test('PCM, G.711 and IMA WAV readers select sample-aligned ranges, including across ADPCM blocks',()=>{
  const rate=8000,channel=Float32Array.from({length:18000},(_,i)=>Math.sin(i*.016)*.8),signal={rate,channels:[channel,Float32Array.from(channel,x=>-x)]};
  for(const codec of ['pcm16','mulaw','alaw','ima']){
    const bytes=codec==='pcm16'?C.wav(signal,16):A.encode(signal,codec);
    const read=codec==='pcm16'?C.readWav:A.readWav,full=read(bytes),part=read(bytes,.1375,.31);
    assert.equal(part.start,.1375,codec);assert.equal(part.duration,2.25,codec);
    assert.equal(part.channels[0].length,2480,codec);
    for(let c=0;c<2;c++)assert.deepEqual(part.channels[c],full.channels[c].slice(1100,3580),codec);
    const tail=read(bytes,100,.125);assert.equal(tail.start,2.125,codec);assert.deepEqual(tail.channels[0],full.channels[0].slice(-1000),codec);
  }
});
test('range selection bounds processing to 30 seconds and clamps to the last sample',()=>{
  assert.deepEqual(C.audioRange(8000*180,8000,168,300),{first:8000*150,n:8000*30});
  assert.deepEqual(C.audioRange(200,8000,1,30),{first:0,n:200});
  assert.deepEqual(C.audioRange(0,8000),{first:0,n:0});
  assert.deepEqual(C.audioRange(8000,8000,-1,.1),{first:0,n:800});
});
