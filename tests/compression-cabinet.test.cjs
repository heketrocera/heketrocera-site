const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const C=require('../assets/compression-engine.js'),B=require('../assets/compression-cabinet.js'),X=require('../assets/image-toys-export.js'),S=require('../assets/signal-toys-engine.js');
const equal=(a,b)=>assert.deepEqual(a.data,b.data),f=C.pattern('noise',37,29,.3,42);
const codec={encode:(frame,format)=>C.encodePortable(frame,format),decode:(bytes,format)=>C.decodePortable(bytes,format)};
test('FLIF-inspired reversible integer YCoCg exactly recovers RGB including boundaries',()=>{
  for(let r=0;r<=255;r+=5)for(let g=0;g<=255;g+=13)for(let b=0;b<=255;b+=17)assert.deepEqual(C.inverse(...C.forward(r,g,b,'ycocg'),'ycocg'),[r,g,b]);
  equal(f,C.colourProcess(f,{...C.defaults(),space:'ycocg'}));
});
test('broadcast matrices preserve neutral range and differing luma coefficients; incorrect interpretation produces error',()=>{
  for(const name of ['601','709','2020']){
    assert.deepEqual(C.forward(0,0,0,name,'limited'),[16,128,128]);
    const white=C.forward(255,255,255,name,'limited');assert.ok(Math.abs(white[0]-235)<.001);
    equal(f,C.colourProcess(f,{...C.defaults(),space:name,range:'limited'}));
  }
  assert.ok(C.forward(255,0,0,'601')[0]>C.forward(255,0,0,'709')[0]);
  assert.ok(C.metrics(f,C.colourProcess(f,{...C.defaults(),space:'601',decodeSpace:'709',range:'limited',decodeRange:'full'})).mse>0);
});
test('independent chroma subsampling handles odd dimensions without corrupting other planes',()=>{
  const p=Float32Array.from([1,3,5,7,9,11,13,15,17]);
  assert.deepEqual(Array.from(C.subsample(p,3,3,2,2)),[5,5,8,5,5,8,14,14,17]);assert.equal(C.subsample(p,3,3,1,1),p);
  const q=C.colourProcess(f,{...C.defaults(),space:'ycocg',c1x:2,c1y:2,c2x:4,c2y:1,bits:4});
  assert.ok(C.metrics(f,q).mse>0);assert.equal(q.data.length,f.data.length);
});
test('real QOI and TGA RLE preserve arbitrary pixels and alpha; binary PPM preserves opaque RGB',()=>{
  const a=C.frame(37,29,f.data);for(let i=3;i<a.data.length;i+=4)a.data[i]=i%256;
  for(const format of ['qoi','tga']){const bytes=C.encodePortable(a,format);assert.equal(C.identify(bytes,'a.'+format).format,format.toUpperCase());equal(a,C.decodePortable(bytes,format));}
  const run=C.frame(140,1);for(let i=3;i<run.data.length;i+=4)run.data[i]=255;equal(run,C.decodeQoi(C.encodeQoi(run)));
  equal(f,C.decodePortable(C.encodePortable(f,'ppm'),'ppm'));
  const bytes=C.encodeQoi(f);assert.throws(()=>C.decodeQoi(bytes.slice(0,-12)));assert.throws(()=>C.size(999999,999999));
});
test('Netpbm text and packed monochrome raster produce real decodable images',()=>{
  const p=C.decodePnm(new TextEncoder().encode('P3\n# comment\n2 1\n15\n15 0 0  0 15 0\n'));
  assert.deepEqual([...p.data],[255,0,0,255,0,255,0,255]);
  const b=C.decodePnm(C.encodePnm(C.pattern('chroma',13,5),'pbm'));assert.equal(b.width,13);assert.equal(b.height,5);
  assert.ok(b.data.every((v,i)=>i%4===3||v===0||v===255));
});
test('detection prioritises signatures; generic containers avoid claiming the track type',()=>{
  for(const [sig,kind,format] of [['FLIF','image','FLIF'],['qoif','image','QOI'],['OggSOpusHead','audio','Ogg'],['fLaC','audio','FLAC'],['GIF89a','image','GIF']]){
    const d=C.identify(new TextEncoder().encode(sig),'wrong.mp4','video/mp4');assert.equal(d.kind,kind);assert.equal(d.format,format);
  }
  assert.equal(C.identify(Uint8Array.of(0x1a,0x45,0xdf,0xa3,0x77,0x65,0x62,0x6d),'clip.webm').kind,'media');
  assert.equal(C.identify(new TextEncoder().encode('{"format":"x"}'),'unknown').kind,'project');
});
test('all creative artefacts are bounded, deterministic and can be bypassed',()=>{
  for(const effect of C.effects){const s={...C.defaults(),effect,strength:80,progressive:10},a=C.artefact(f,s,.2,2),b=C.artefact(f,s,.2,2);equal(a,b);equal(f,C.artefact(f,{...s,effectMix:0},.2,2));assert.equal(a.data.length,f.data.length);if(effect!=='none')assert.ok(C.metrics(f,a).mse>0,effect);}
});
test('modulation follows time-positioned anchors, alt handles and step holds; generation budget is bounded',()=>{
  const s={...C.defaults(),mod:true,modMode:'graph',points:[{x:0,y:0},{x:.25,y:1},{x:1,y:0}],target:'generations',modLow:0,modHigh:100};
  assert.ok(Math.abs(C.modulation(s,.25)-1)<.001);assert.equal(C.effective(s,.25).generations,8);assert.equal(C.modulation({...s,modMode:'steps'},.24),0);
  assert.notEqual(C.modulation(s,.5),C.modulation({...s,points:[s.points[0],{...s.points[1],handle:{x:.2,y:.7}},s.points[2]]},.5));
  const plan=C.animationPlan({...s,duration:2,fps:8,loop:'pingpong'},160,90);assert.equal(plan.count,32);assert.equal(C.animationPhase(16,plan,true),1);assert.equal(C.animationPhase(20,plan,true),.75);
  assert.equal(C.animationPlan({...s,duration:8,fps:24,loop:'pingpong',generations:8},640,480).allowed,false);
});
test('generation pipeline really encodes and decodes dissimilar formats in sequence; feedback and independent modes differ',async()=>{
  const s={...C.defaults(),space:'ycocg',stages:[{codec:'qoi',quality:20},{codec:'pgm',quality:80}],generations:3};
  const a=await B.processGenerations(f,s,0,codec),b=await B.processGenerations(f,{...s,genMode:'independent'},0,codec);
  assert.deepEqual(a.log.map(i=>i.codec),['qoi','pgm','qoi']);assert.equal(a.stream.codec,'qoi');equal(a.processed,C.decodeQoi(a.stream.bytes));equal(b.processed,f);
  assert.ok(C.metrics(a.processed,b.processed).mse>0);
  const c=await B.processGenerations(f,{...s,genMode:'feedback',feedback:0},0,codec);equal(c.processed,f);
});
test('byte corruption preserves signature and framing, is deterministic, and failed decoding falls back explicitly',async()=>{
  const bytes=C.encodeQoi(f),[from,to]=C.mutationBounds(bytes,'qoi'),a=C.mutate(bytes,100,17,from,to);
  assert.deepEqual(a,C.mutate(bytes,100,17,from,to));assert.deepEqual(a.slice(0,14),bytes.slice(0,14));assert.deepEqual(a.slice(-8),bytes.slice(-8));assert.notDeepEqual(a,bytes);
  let calls=0;const adapter={...codec,decode:(b,format)=>{if(++calls===1)throw Error('rejected');return codec.decode(b,format);}};
  const r=await B.processGenerations(f,{...C.defaults(),stages:[{codec:'qoi',quality:100}],corruption:100},0,adapter);
  assert.match(r.log[0].warning,/clean decode/);assert.ok(r.stream.warning);assert.equal(calls,2);
});
test('PCM WAV has a valid aligned RIFF header, zero is stable, audio bit depth and sample rate are adjustable',()=>{
  const wave={rate:8000,channels:[Float32Array.of(-1,0,.5)]},data=C.wav(wave,8),v=new DataView(data.buffer);
  assert.equal(data.length,48);assert.equal(v.getUint32(40,true),3);assert.equal(v.getUint32(4,true),40);
  assert.deepEqual(Array.from(C.readWav(data).channels[0]),[-1,0,.5]);
  const original=C.tone('sweep',1,8000),processed=C.processAudio(original,{...C.defaults(),audioRate:4000,audioBits:3});assert.equal(processed.channels[0].length,4000);assert.ok(processed.channels[0].every(x=>Number.isInteger(x*4)));
  const modulated=C.processAudio(original,{...C.defaults(),audioRate:4000,mod:true,target:'audioBits',modMode:'steps',points:[{x:0,y:0},{x:.5,y:1}],modLow:0,modHigh:100});
  assert.ok(modulated.channels[0].slice(0,1900).every(x=>Number.isInteger(x*2)));assert.ok(modulated.channels[0].slice(2100).some(x=>!Number.isInteger(x*2)));
});
test('recipe limits data and round-trips settings only',()=>{
  const settings={...C.defaults(),stages:[{codec:'qoi',quality:500},{codec:'unknown',quality:99}],points:[{x:-7,y:2,handle:{x:7,y:-8}}],audioBits:100,upload:'secret',generations:999};
  const p=C.project(settings),result=C.readRecipe(JSON.parse(JSON.stringify(p)));assert.equal(result.audioBits,16);assert.equal(result.generations,8);assert.deepEqual(result.stages,[{codec:'qoi',quality:100}]);assert.deepEqual(result.points,[{x:0,y:1,handle:{x:1,y:-1}}]);assert.ok(!('upload' in result));assert.throws(()=>C.readRecipe({...p,version:99}));
});
test('APNG export writer accepts processed generation pixels at every frame',async()=>{
  const writer=new X.ApngWriter(16,9,3,8),s={...C.defaults(),stages:[{codec:'qoi',quality:100}],effect:'bitplane',mod:true,target:'strength'};
  for(let i=0;i<3;i++){const result=await B.processGenerations(C.pattern('gradient',16,9,i/3),s,i/3,codec);await writer.add(result.processed.data);}
  const bytes=new Uint8Array(await writer.finish().arrayBuffer());assert.equal(C.identify(bytes,'test.apng').format,'PNG');assert.ok(Buffer.from(bytes).includes(Buffer.from('acTL')));assert.ok(Buffer.from(bytes).includes(Buffer.from('fdAT')));
});
test('new cabinet controls map to validated engine parameters and local scripts',()=>{
  const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'compression-cabinet/index.html'),'utf8'),defaults=C.defaults();
  for(const [,key] of html.matchAll(/data-key="([^"]+)"/g))assert.ok(Object.hasOwn(defaults,key),key);
  for(const [,src] of html.matchAll(/<script src="([^"]+)"/g))assert.ok(fs.existsSync(path.resolve(root,'compression-cabinet',src)),src);
  assert.match(html,/flashing/i);assert.match(html,/FLIF-inspired/);assert.match(html,/data-action="remember-layout"/);assert.match(html,/data-action="animation-export"/);
});


test('instrument UI starts paused, processes portable stages, changes to audio and saves consented layouts',async()=>{
  const html=fs.readFileSync(path.join(__dirname,'../compression-cabinet/index.html'),'utf8');
  const datasetKey=k=>k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
  class Node{
    constructor(tag){this.tag=tag;this.tagName=tag.toUpperCase();this.attrs={};this.children=[];this.dataset={};this.style={};this.events={};this.classList={toggle(){},add(){},remove(){},contains:v=>(this.attrs.class||"").split(" ").includes(v)};this.value='';this.checked=false;this.width=320;this.height=240;this.hidden=false;this.disabled=false;this.files=[];}
    setAttribute(k,v){this.attrs[k]=String(v);if(k.startsWith('data-'))this.dataset[datasetKey(k)]=String(v);if(k==='value')this.value=String(v);if(k==='type')this.type=String(v);if(k==='checked')this.checked=true;if(k==='hidden')this.hidden=true;if(k==='width'||k==='height')this[k]=+v;}
    get options(){return this.querySelectorAll("option");}
    get selectedOptions(){return this.options.filter(o=>o.value===this.value);}
    hasAttribute(k){return this.getAttribute(k)!==null;}
    pause(){} load(){} play(){return Promise.resolve();}
    removeAttribute(k){delete this.attrs[k];}
    getAttribute(k){return this.attrs[k]??null;}
    append(...items){for(const n of items){if(typeof n==='string')continue;if(n.parent)n.remove();n.parent=this;this.children.push(n);}}
    get previousElementSibling(){return this.parent?.children[this.parent.children.indexOf(this)-1]||null;}
    get nextElementSibling(){return this.parent?.children[this.parent.children.indexOf(this)+1]||null;}
    insertBefore(node,before){if(node===before)return;if(node.parent)node.remove();const i=before?this.children.indexOf(before):this.children.length;this.children.splice(i,0,node);node.parent=this;}
    replaceChildren(...items){this.children.forEach(n=>n.parent=null);this.children=[];this.append(...items);}
    remove(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}}
    matches(sel){if(sel.startsWith('.'))return (this.attrs.class||'').split(' ').includes(sel.slice(1));const m=sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);return m?this.getAttribute(m[1])!==null&&(m[2]===undefined||this.getAttribute(m[1])===m[2]):this.tag===sel;}
    querySelectorAll(sel){return this.children.flatMap(n=>[...(sel.split(',').some(s=>n.matches(s))?[n]:[]),...n.querySelectorAll(sel)]);}
    querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
    closest(sel){return this.matches(sel)?this:this.parent?.closest(sel);}
    addEventListener(k,fn){(this.events[k]??=[]).push(fn);}
    emit(k,extra={}){for(const fn of this.events[k]||[])fn({target:this,preventDefault(){},stopPropagation(){},...extra});}
    click(){this.emit('click');}
    focus(){} setPointerCapture(){} getBoundingClientRect(){return{left:0,top:0,width:300,height:300};}
    getContext(){const node=this;return {createImageData(w,h){return{width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(frame){this.frame=frame;node.lastFrame=frame;},fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},closePath(){}};}
    captureStream(){throw Error("Not available in test");}
    toBlob(cb){cb(new Blob(['png'],{type:'image/png'}));}
  }
  const body=new Node('body'),stack=[body],voids=new Set(['img','input','meta','link','br','hr']);
  const inner=html.slice(html.indexOf('<main '),html.indexOf('</main>')+7);
  for(const m of inner.matchAll(/<\/?([\w-]+)\b([^>]*)>/g)){
    const tag=m[1];if(m[0][1]==='/'){if(stack.at(-1).tag===tag)stack.pop();continue;}
    const node=new Node(tag);for(const a of m[2].matchAll(/([\w:-]+)(?:="([^"]*)")?/g))node.setAttribute(a[1],a[2]??'');stack.at(-1).append(node);if(!voids.has(tag)&&!m[0].endsWith('/>'))stack.push(node);
  }

  const q=s=>body.querySelector(s),doc={body,createElement:t=>new Node(t),createElementNS:(_,t)=>new Node(t),addEventListener(){},hidden:false};
  const root=q('[data-compression-cabinet]');root.ownerDocument=doc;
  const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},consent=require('../assets/cookie-consent.js').createConsent(storage);
  const env={HeketroceraCookies:consent,localStorage:storage,innerWidth:1280,performance:{now:()=>0},requestAnimationFrame(){},addEventListener(){},setTimeout,clearTimeout,URL:{createObjectURL(){return "blob:fixture";},revokeObjectURL(){}}};
  const playback={created:0,starts:[],stops:[],closed:0};class FakeAudio{
    constructor(){playback.created++;this.currentTime=0;this.destination={};this.state='running';}
    resume(){return Promise.resolve();}close(){playback.closed++;this.state='closed';return Promise.resolve();}
    createBuffer(ch,length,rate){return {length,rate,copyToChannel(){}};}
    createGain(){return {gain:{value:.8,setValueAtTime(v){this.value=v;},linearRampToValueAtTime(v){this.value=v;},cancelScheduledValues(){}},connect(){},disconnect(){}};}
    createBufferSource(){return {connect(){},disconnect(){},start(t,p){playback.starts.push([t,p,this.buffer.rate]);},stop(t){playback.stops.push(t);}};}
  }
  env.AudioContext=FakeAudio;
  const ws=new B.Workspace(root,env);assert.equal(ws.playing,false);assert.equal(playback.created,0);
  ws.state.stages=[{codec:'qoi',quality:100}];ws.state.resolution=160;ws.sync(true);
  await ws.processPreview();assert.ok(ws.result,ws.q('[data-process-status]').textContent);assert.match(q('[data-process-status]').textContent,/QOI/);
  assert.equal(q('[data-original]').lastFrame.width,160);assert.equal(q('[data-processed]').lastFrame.width,160);
  const detail=q('[data-detail-original]'),after=q('[data-detail-processed]'),zoom=q('[data-key="detailZoom"]'),toggle=q('[data-key="detailEnabled"]'),outline=q('[data-detail-outline]');
  assert.equal(detail.lastFrame.width,40);assert.equal(after.lastFrame.width,40);assert.equal(outline.getAttribute('visibility'),'visible');
  const revision=ws.revision,previous=ws.result;zoom.value='8';ws.input({target:zoom});assert.equal(detail.lastFrame.width,20);assert.equal(after.lastFrame.width,20);assert.equal(ws.revision,revision);assert.equal(ws.result,previous);
  q('[data-processed]').emit('pointerdown',{clientX:299,clientY:150,button:0});
  assert.equal(outline.querySelector('[data-detail-box]').getAttribute('x'),'140');assert.equal(ws.pixel.x,299/300);
  q('[data-original]').emit('keydown',{key:'ArrowLeft'});assert.equal(Math.floor(ws.pixel.x*160),158);
  let crop=C.detailRegion(ws.result.original.width,ws.result.original.height,ws.pixel,8);assert.deepEqual(detail.lastFrame.data,C.cropFrame(ws.result.original,crop).data);assert.deepEqual(after.lastFrame.data,C.cropFrame(ws.result.processed,crop).data);
  ws.state.compare='difference';ws.sync();ws.drawResult(ws.result);assert.equal(q('[data-original-pane]').hidden,true);assert.deepEqual(after.lastFrame.data,C.cropFrame(ws.result.processed,crop).data);
  toggle.checked=false;ws.input({target:toggle});assert.equal(q('[data-detail-content]').hidden,true);assert.equal(outline.getAttribute('visibility'),'hidden');
  toggle.checked=true;ws.input({target:toggle});assert.equal(q('[data-detail-content]').hidden,false);assert.equal(outline.getAttribute('visibility'),'visible');
  ws.state.compare='side';ws.sync();
  ws.state.batchCount=5;ws.state.batchResolution=16;ws.state.stages=[{codec:'none',quality:100},{codec:'qoi',quality:100}];await ws.startBatch();
  assert.equal(ws.batchResult.completed,5);assert.equal(ws.batchResult.output.width,16);assert.deepEqual(ws.batchResult.snapshots.map(x=>x.index),[1,2,5]);assert.equal(ws.batchResult.stream.codec,'qoi');
  assert.match(q('[data-batch-status]').textContent,/Complete · 5 \/ 5 genuine passes/);assert.equal(ws.batchRun,null);
  ws.state.batchImageCodec='pcx';ws.state.stages=[{codec:'none',quality:100}];ws.state.batchCount=2;ws.sync(true);
  assert.equal(ws.action('batch-start').disabled,false);assert.match(q('[data-batch-source]').textContent,/PCX/);await ws.startBatch();
  assert.equal(ws.batchResult.completed,2);assert.equal(ws.batchResult.stream.codec,'pcx');assert.equal(ws.batchResult.stream.bytes[0],10);
  ws.state.batchImageCodec='jpeg';ws.sync();assert.equal(q('[data-batch-quality]').hidden,false);
  ws.state.batchImageCodec='ycocg-png';ws.sync();assert.equal(q('[data-batch-quality]').hidden,true);assert.match(q('[data-batch-codec-note]').textContent,/not a normal image or FLIF/);
  ws.state.batchImageCodec='chain';ws.state.stages=[{codec:'qoi',quality:100}];
  const chroma=q('[data-param-chart="chroma"]'),before=chroma.querySelector('[data-param-line="main"]').getAttribute('d');ws.state.c1x=4;ws.sync();assert.notEqual(chroma.querySelector('[data-param-line="main"]').getAttribute('d'),before);
  const mp3=new File([Uint8Array.of(73,68,51,4)],"long.mp3",{type:"audio/mpeg"});
  let metadataDuration=187.25,decodeCalls=0;ws.loadMediaElement=async()=>({el:{duration:metadataDuration,removeAttribute(){},load(){}},url:"blob:metadata"});
  // A realistic-duration fixture with a cheap sample rate makes the selected offset observable.
  const rate=8000,samples=Float32Array.from({length:Math.round(metadataDuration*rate)},(_,i)=>i/(metadataDuration*rate));
  env.OfflineAudioContext=class{async decodeAudioData(){decodeCalls++;return{length:samples.length,numberOfChannels:1,sampleRate:rate,duration:metadataDuration,getChannelData:()=>samples};}};
  const importFeedback=q('[data-import-status]');
  await ws.loadFile(mp3);
  assert.equal(ws.source.kind,'audio');assert.equal(ws.source.file,mp3);assert.equal(importFeedback.dataset.state,'success');
  assert.match(importFeedback.textContent,/First 30 seconds selected/);
  assert.equal(ws.source.excerpt.total,187.25);assert.equal(ws.source.audio.channels[0].length,30*rate);
  assert.equal(ws.source.audio.channels[0][0],samples[0]);assert.equal(q('[data-audio-excerpt]').hidden,false);
  assert.equal(q('[data-excerpt-total]').textContent,'187.25 s');assert.equal(ws.action('apply-excerpt').disabled,true);
  const startInput=q('[data-excerpt-start]'),lengthInput=q('[data-excerpt-length]');
  lengthInput.value='12.5';ws.input({target:lengthInput});startInput.value='91.25';ws.input({target:startInput});
  assert.match(q('[data-excerpt-status]').textContent,/Selection not applied/);assert.equal(ws.source.audio.channels[0][0],samples[0]);assert.equal(ws.action('apply-excerpt').disabled,false);
  await ws.applyExcerpt();assert.equal(decodeCalls,1);assert.equal(ws.source.file,mp3);assert.equal(ws.source.audio.channels[0].length,12.5*rate);
  assert.equal(ws.source.audio.channels[0][0],samples[91.25*rate]);assert.equal(ws.source.audio.channels[0].at(-1),samples[103.75*rate-1]);
  assert.match(q('[data-excerpt-status]').textContent,/Processing 91.25–103.75 s/);
  startInput.value='174.75';ws.input({target:startInput});lengthInput.value='30';ws.input({target:lengthInput});assert.equal(ws.source.excerpt.selected.start,157.25);
  await ws.applyExcerpt();assert.equal(ws.source.audio.channels[0].at(-1),samples.at(-1));assert.equal(decodeCalls,1);
  // Long native files still have a separate memory cap; failed imports retain the previous excerpt and feedback.
  lengthInput.value='2';ws.input({target:lengthInput});await ws.applyExcerpt();
  const retained=ws.source;metadataDuration=601;await ws.loadFile(mp3);assert.equal(ws.source,retained);
  const failure=importFeedback.textContent;assert.match(failure,/long\.mp3.*10 minutes.*Current source retained/);assert.equal(importFeedback.dataset.state,'error');
  await ws.processPreview();assert.equal(importFeedback.textContent,failure);
  const empty=new File([],"empty.mp3",{type:"audio/mpeg"});await ws.loadFile(empty);assert.match(importFeedback.textContent,/empty\.mp3.*empty/);
  // A supported short MP3 passes through the browser decoder; a rejected decoder has its own explanation.
  metadataDuration=1;env.OfflineAudioContext=class{async decodeAudioData(){throw Error("EncodingError");}};
  const short=new File([Uint8Array.of(73,68,51,4)],"short.mp3",{type:"audio/mpeg"});await ws.loadFile(short);
  assert.match(importFeedback.textContent,/short\.mp3.*metadata was readable.*could not decode/);assert.equal(ws.source,retained);
  const pcm=C.tone('tone',1,8000);env.OfflineAudioContext=class{async decodeAudioData(){return{length:pcm.channels[0].length,numberOfChannels:1,sampleRate:pcm.rate,duration:1,getChannelData:()=>pcm.channels[0]};}};
  await ws.loadFile(short);assert.equal(ws.source.kind,'audio');assert.equal(ws.source.name,'short.mp3');assert.equal(importFeedback.dataset.state,'success');
  assert.equal(startInput.disabled,true);assert.equal(lengthInput.disabled,false);assert.equal(ws.source.audio.channels[0].length,8000);
  assert.equal(q('[data-visual-transport]').hidden,true);assert.equal(q('[data-audio-transport]').hidden,false);
  assert.equal(ws.action('listen-original').disabled,false);assert.equal(ws.action('listen-processed').disabled,true);
  assert.match(q('[data-audio-readiness]').textContent,/Preparing.*original/);
  assert.equal(q('[data-audio-player]').hidden,true);ws.listen("original");
  assert.equal(ws.monitorMode,'original');assert.equal(q('[data-audio-player]').hidden,false);
  q('[data-audio-player]').emit('ended');assert.equal(ws.monitorMode,null);assert.equal(q('[data-audio-player]').hidden,true);
  // Failure in the compression job does not disable original audition.
  const runAudio=ws.runAudio.bind(ws);ws.runAudio=async()=>{throw Error("Test encoder unavailable");};
  await ws.processPreview();assert.match(q('[data-audio-readiness]').textContent,/Test encoder unavailable.*Original audio.*Retry/);
  assert.equal(ws.action('listen-original').disabled,false);assert.equal(ws.action('listen-processed').disabled,true);
  ws.runAudio=runAudio;ws.renderSoon();await ws.processPreview();
  assert.equal(ws.action('listen-processed').disabled,false);assert.match(q('[data-audio-readiness]').textContent,/Ready to listen/);
  // Video soundtrack uses exactly the same selection mechanism; the video file remains available.
  const videoFile=new File([Uint8Array.of(0,0,0,24,102,116,121,112)],"clip.mp4",{type:"video/mp4"});
  const fakeVideo={duration:187.25,videoWidth:320,videoHeight:180,pause(){},removeAttribute(){},load(){}};
  ws.loadMediaElement=async()=>({el:fakeVideo,url:"blob:video"});
  metadataDuration=187.25;
  env.OfflineAudioContext=class{async decodeAudioData(){return{length:samples.length,numberOfChannels:1,sampleRate:rate,duration:metadataDuration,getChannelData:()=>samples};}};
  await ws.loadFile(videoFile);assert.equal(ws.source.kind,'video');assert.equal(q('[data-audio-excerpt]').hidden,true);
  await ws.videoAudio();assert.equal(ws.source.videoFile,videoFile);assert.equal(ws.source.excerpt.total,187.25);assert.equal(ws.source.audio.channels[0].length,30*rate);
  startInput.value='45';ws.input({target:startInput});await ws.applyExcerpt();assert.equal(ws.source.audio.channels[0][0],samples[45*rate]);assert.equal(ws.source.videoFile,videoFile);
  await ws.loadFile(ws.source.videoFile);assert.equal(ws.source.kind,'video');
    ws.state.pattern='tone';ws.usePattern();await ws.processPreview();assert.ok(ws.audioResult);assert.equal(q('[data-panel="audio"]').hidden,false);assert.equal(q('[data-panel="colour"]').hidden,true);assert.equal(q('[data-detail-panel]').hidden,true);assert.equal(outline.getAttribute('visibility'),'hidden');
  assert.ok(ws.audioDetail.spectra.processed);assert.ok(q('[data-compression-visualiser]').lastFrame);assert.equal(q('[data-panel="audio-generations"]').hidden,false);
  ws.state.audioLoop=true;ws.listen("processed");assert.equal(playback.created,1);assert.equal(playback.starts.length,1);assert.ok(ws.loopPlayback.node.loop);
  ws.loopPlayback.ctx.currentTime=.5;ws.state.audioBits=3;ws.renderSoon();await ws.processPreview();
  assert.equal(playback.starts.length,2);assert.ok(playback.starts[1][1]>.49);assert.ok(playback.stops.length>=1);
  ws.renderSoon();assert.match(q('[data-audio-readiness]').textContent,/Updating processed audio.*last completed/);assert.equal(ws.action('listen-processed').disabled,false);
  ws.audioStop();assert.equal(playback.closed,1);assert.equal(ws.loopPlayback,null);
  ws.state.batchCount=3;ws.state.batchAudioMs=20;ws.state.audioStage1='ima';await ws.startBatch();assert.equal(ws.batchResult.completed,3);assert.equal(ws.batchResult.medium,'audio');assert.equal(ws.batchResult.output.channels[0].length,Math.round(ws.state.audioRate*.02));assert.equal(ws.batchResult.stream.codec,'ima');
  ws.state.batchAudioCodec='mulaw';ws.state.audioStage1='none';ws.state.batchCount=2;ws.sync();assert.equal(q('[data-batch-image-codec]').hidden,true);assert.equal(q('[data-batch-audio-codec]').hidden,false);await ws.startBatch();assert.equal(ws.batchResult.completed,2);assert.equal(ws.batchResult.stream.codec,'mulaw');
  ws.state.pattern="synth";ws.usePattern();await ws.processPreview();assert.ok(ws.source.patch);assert.equal(q('[data-patch-fields]').hidden,false);
  const envelope=q('[data-param-chart="adsr"]'),curve=envelope.querySelector('[data-param-line="main"]'),imported=curve.getAttribute('d');assert.ok(imported);
  assert.equal(q('[data-key="patchAttack"]').disabled,true);
  ws.state.patchEnvelopeOverride=true;ws.state.patchAttack=1;ws.state.patchDecay=1;ws.state.patchSustain=10;ws.sync();
  assert.equal(q('[data-key="patchAttack"]').disabled,false);assert.notEqual(curve.getAttribute('d'),imported);assert.match(envelope.querySelector('[data-param-label="caption"]').textContent,/Override/);
  assert.ok(q('[data-param-chart="compressor"]').querySelector('[data-param-line="main"]').getAttribute('d'));
  ws.rememberLayout();assert.ok(values.has('heketrocera.compression-workspace.layout.v1'));
  consent.set({...consent.get(),compressionWorkspace:false});assert.ok(!values.has('heketrocera.compression-workspace.layout.v1'));
});


test('both Cabinet patch synth paths produce bounded original PCM without a recording or microphone',()=>{
  const signal=C.renderPatch(S.project(S.defaults()),1,8000),acoustic=C.renderPatch({format:'heketrocera-audio-toys',controls:{},pad:{position:{x:.5,y:.5}}},1,8000);
  for(const a of [signal,acoustic]){assert.equal(a.channels[0].length,8000);assert.ok(a.channels[0].every(v=>Number.isFinite(v)&&Math.abs(v)<=.35));assert.ok(a.channels[0].some(v=>v!==0));}
});

test('Compression metadata errors distinguish decode failure from an unsupported container',async()=>{
 let media,revoked=0;const ws={doc:{createElement:()=>media},env:{URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){revoked++;}},setTimeout,clearTimeout}};
 const fail=code=>{media={error:{code},removeAttribute(){},load(){this.onerror?.();}};return B.Workspace.prototype.loadMediaElement.call(ws,{},false);};
 await assert.rejects(fail(3),/found the media.*could not decode.*damaged/);
 await assert.rejects(fail(4),/does not recognise or support.*container or codec/);
 assert.equal(revoked,2);
});


test('a 45-second local PCM WAV reads the selected excerpt without a browser decoder or re-reading the file',async()=>{
  const rate=8000,source={rate,channels:[Float32Array.from({length:45*rate},(_,i)=>i/(45*rate)*.8)]},bytes=C.wav(source,16);
  let reads=0;const file={async arrayBuffer(){reads++;return bytes.buffer;}};
  const workspace=Object.create(B.Workspace.prototype);workspace.env={};
  const opened=await workspace.getAudio(file,{format:'WAV'});
  assert.equal(opened.excerpt.total,45);assert.equal(opened.audio.channels[0].length,30*rate);
  const selected=opened.excerpt.read(40,5);assert.equal(selected.start,40);assert.equal(selected.channels[0].length,5*rate);
  assert.equal(selected.channels[0][0],C.readWav(bytes,40,5).channels[0][0]);assert.equal(reads,1);
  assert.ok(Math.abs(selected.channels[0][0]-source.channels[0][40*rate])<.0001);
});
