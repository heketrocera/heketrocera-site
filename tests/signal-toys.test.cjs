const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const E=require('../assets/signal-toys-engine.js'),I=require('../assets/image-toys-engine.js'),P=require('../assets/kaoss-pad.js');
const html=fs.readFileSync(require.resolve('../signal-toys/index.html'),'utf8');
test('controls, route definitions, navigation and local scripts have valid targets',()=>{
  const fields=[...html.matchAll(/data-controls="([^"]+)"/g)].flatMap(m=>m[1].split(' '));
  assert.equal(new Set(fields).size,fields.length);assert.deepEqual(fields.sort(),Object.keys(E.schema).sort());
  for(const key of Object.keys(E.TARGET_LABELS))assert.ok(key==='hue'||Number.isFinite(E.schema[key].min));
  for(const m of html.matchAll(/(?:src|href)="\.\.\/assets\/([^"]+)"/g))if(!/images\//.test(m[1]))assert.ok(fs.existsSync(require('node:path').join(__dirname,'../assets',m[1])),m[1]);
  for(const path of ['../index.html','../audio-toys/index.html','../image-toys/index.html','../privacy-policy/index.html'])assert.match(fs.readFileSync(require.resolve(path),'utf8'),/signal-toys\/">Synaesthetic Cabinet/);
  assert.match(html,/Photosensitivity warning/);assert.match(html,/Playback starts paused and sound disabled/);
});
test('valid project round-trips all parameters, graph handles and routes without live or file state',()=>{
  const s=E.defaults();Object.assign(s.values,{mode:'graph',wave:'pink-noise',sourceA:'image',bpm:175,layerB:true});s.routes.push(E.route('hue','pitch',1,0,.5));
  const p=JSON.parse(JSON.stringify(E.project(s)));assert.deepEqual(E.validate(p),s);
  assert.equal(p.format,'heketrocera-signal-toys');assert.equal(p.version,1);assert.deepEqual(Object.keys(p).sort(),['format','points','routes','values','version']);
});
test('malformed and untrusted settings cannot turn on playback or escape bounds',()=>{
  const p=E.project(E.defaults());Object.assign(p.values,{bpm:999,volume:4,sourceA:'<script>',wave:'unsafe',high:'url(x)',text:'a'.repeat(500),playing:true,sound:true});p.points=[{x:-3,y:10,handle:{x:6,y:-4}},null,{x:Infinity,y:0}];p.routes=[{source:'x',target:'__proto__'},{source:'brightness',target:'cutoff',lo:-5,hi:4,depth:10}];
  const s=E.validate(p);assert.equal(s.values.bpm,240);assert.equal(s.values.volume,.4);assert.equal(s.values.wave,'fm');assert.equal(s.values.sourceA,'julia');assert.equal(s.values.text.length,120);assert.equal(s.values.playing,undefined);assert.deepEqual(s.points,[{x:0,y:1,handle:{x:1,y:-1}}]);assert.deepEqual(s.routes,[E.route('brightness','cutoff')]);assert.throws(()=>E.validate({...p,version:2}),/supported/);
});
test('shared timing drives loop phase, step, gate, graph and blended envelopes from beats',()=>{
  const s=E.defaults();Object.assign(s.values,{mode:'graph',bars:1,division:'8',steps:8,gate:50,shapeA:'square',shapeB:'triangle',rateA:1,rateB:1,blend:.25});s.points=[{x:0,y:0},{x:1,y:1}];
  assert.deepEqual(E.timing(s.values,1.25),{phase:.3125,index:2,step:2,stepValue:2/7,gate:0,beat:.25});
  const a=E.signals(s,1.25);assert.equal(a.x,.625);assert.equal(a.y,.625);assert.equal(a.lfo,.875);assert.equal(a.gate,0);assert.equal(a.step,2/7);
  assert.equal(E.timing(s.values,4).phase,0);assert.equal(E.timing(s.values,4).step,0);
  s.values.motion='step';assert.equal(E.signals(s,1.25).x,0);
  s.values.arp=false;assert.equal(E.signals(s,1.25).step,undefined);
});
test('routes support multiple targets, inversion, ordered blending and inactive measurement fallback',()=>{
  const s=E.defaults();s.routes=[E.route('x','pitch',1,0,1),E.route('x','volume',0,1,1),E.route('rms','volume',0,1,1),E.route('brightness','fmIndex',0,1,.5),E.route('hue','hue')];
  const v=E.routed(s,{x:.25,brightness:1,hue:.5});assert.equal(v.pitch,.75);assert.equal(v.volume,.1);assert.equal(v.fmIndex,5);assert.ok(Math.abs(I.hexToHsl(v.high).hue-180)<1);
  assert.equal(s.values.fmIndex,2);assert.equal(E.routed(s,{x:.25,rms:10}).volume,.4);
  s.routes[2].enabled=false;assert.equal(E.routed(s,{x:.25,rms:1}).volume,.1);
});
test('image scanline samples luminance, hue and contrast safely, including transparent pixels',()=>{
  const frame={width:2,height:2,data:Uint8ClampedArray.from([255,0,0,255,255,0,0,255,0,0,0,255,255,255,255,255])};
  const a=E.sampleImage(frame,0),b=E.sampleImage(frame,.75);assert.equal(a.brightness,.2126);assert.equal(a.hue,0);assert.equal(a.contrast,0);assert.ok(Math.abs(b.brightness-.5)<1e-9);assert.ok(Math.abs(b.contrast-1)<1e-9);
  frame.data[3]=0;assert.equal(E.sampleImage(frame,0).brightness,.1063);
});
test('synth analysis separates frequency bands and smooths bounded control values',()=>{
  const wave=new Float32Array(4096),bins=new Uint8Array(2048),analyser={fftSize:4096,getFloatTimeDomainData(a){a.fill(.05);},getByteFrequencyData(a){a.fill(0);for(let i=2;i<22;i++)a[i]=255;}};
  const result=E.audioFeatures(analyser,48000,wave,bins);assert.ok(Math.abs(result.rms-.4)<1e-6);assert.ok(result.bass>.9);assert.equal(result.treble,0);assert.equal(result.mid,0);
  assert.deepEqual(E.smoothFeatures({rms:1,brightness:.5},{rms:0,bass:.3},.75),{rms:.75,bass:.3});
});
test('actual raster engine produces changing fractal and layered effects frames from routed controls',()=>{
  const s=E.defaults(),v=s.values;v.resolution='320x240';
  const fakeCanvas=()=>({width:1,height:1,getContext(){return {createImageData(w,h){return {width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(){}};}});
  const c=fakeCanvas(),r=new I.Renderer(c,fakeCanvas);r.resize(80,60);
  const a=E.visualState(E.routed(s,E.signals(s,0)),false);
  const first=r.render(a,0).data.slice();s.values.mode='graph';s.values.layerB=true;s.values.rgb=18;s.values.pixel=3;
  const b=E.visualState(E.routed(s,E.signals(s,2,{rms:.9,brightness:.8})),false);assert.deepEqual(b.layerOrder,['a','b']);assert.equal(b.a.opacity,75);assert.ok(b.effects.rgb.enabled);assert.ok(b.effects.bitcrusher.enabled);
  const second=r.render(b,.25).data;assert.notDeepEqual(first,second);assert.ok(second.some((v,i)=>i%4!==3&&v>0));
  assert.equal(E.visualState({...v,sourceA:'image'},false).a.source,'solid');
});
test('generated pitch remains key-constrained and note scheduling uses the existing arp',()=>{
  const s=E.defaults();for(let i=0;i<16;i++){const v={...s.values,key:'0:minor',octaves:4,steps:16};const n=E.noteFor(v,i);assert.ok([0,2,3,5,7,8,10].includes(n.midi%12));assert.ok(n.midi<=119);assert.ok(Number.isFinite(n.frequency));}
  assert.deepEqual(E.noteFor({...s.values,arp:false},0),P.padNote(s.values.pitch,P.manualKey(s.values.key),s.values.octave));
});

// Small deterministic DOM and audio harness for the page controller. Real
// canvas/MediaRecorder encoding still requires a browser; the harness checks
// the integration, event wiring and lifecycle without browser dependencies.
function harness(){
  const datasetKey=k=>k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
  class Node{
    constructor(tag){this.tag=tag;this.attrs={};this.children=[];this.dataset={};this.style={};this.events={};this.classList={toggle(){},add(){},remove(){}};this.value='';this.checked=false;this.width=320;this.height=240;this.hidden=false;this.disabled=false;this.files=[];}
    setAttribute(k,v){this.attrs[k]=String(v);if(k.startsWith('data-'))this.dataset[datasetKey(k)]=String(v);if(k==='value')this.value=String(v);if(k==='checked')this.checked=true;if(k==='hidden')this.hidden=true;if(k==='width'||k==='height')this[k]=+v;}
    getAttribute(k){return this.attrs[k]??null;}
    append(...items){for(const n of items){if(typeof n==='string')continue;if(n.parent)n.remove();n.parent=this;this.children.push(n);}}
    replaceChildren(...items){this.children.forEach(n=>n.parent=null);this.children=[];this.append(...items);}
    remove(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}}
    matches(sel){if(sel.startsWith('.'))return (this.attrs.class||'').split(' ').includes(sel.slice(1));const m=sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);return m?this.getAttribute(m[1])!==null&&(m[2]===undefined||this.getAttribute(m[1])===m[2]):this.tag===sel;}
    querySelectorAll(sel){return this.children.flatMap(n=>[...(n.matches(sel)?[n]:[]),...n.querySelectorAll(sel)]);}
    querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
    closest(sel){return this.matches(sel)?this:this.parent?.closest(sel);}
    addEventListener(k,fn){(this.events[k]??=[]).push(fn);}
    emit(k,extra={}){for(const fn of this.events[k]||[])fn({target:this,preventDefault(){},stopPropagation(){},...extra});}
    click(){this.emit('click');}
    focus(){} setPointerCapture(){} getBoundingClientRect(){return{left:0,top:0,width:300,height:300};}
    getContext(){return {createImageData(w,h){return{width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(frame){this.frame=frame;},fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}};}
    captureStream(){return{getVideoTracks:()=>[video]};}
    toBlob(cb){cb(new Blob(['png'],{type:'image/png'}));}
  }
  const body=new Node('body'),stack=[body],voids=new Set(['img','input','meta','link','br','hr']);
  const inner=html.slice(html.indexOf('<main '),html.indexOf('</main>')+7);
  for(const m of inner.matchAll(/<\/?([\w-]+)\b([^>]*)>/g)){
    const tag=m[1];if(m[0][1]==='/'){if(stack.at(-1).tag===tag)stack.pop();continue;}
    const node=new Node(tag);for(const a of m[2].matchAll(/([\w:-]+)(?:="([^"]*)")?/g))node.setAttribute(a[1],a[2]??'');stack.at(-1).append(node);if(!voids.has(tag)&&!m[0].endsWith('/>'))stack.push(node);
  }
  const q=s=>body.querySelector(s),action=s=>q('[data-action="'+s+'"]'),doc={body,querySelector:q,createElement:t=>new Node(t),createElementNS:(_,t)=>new Node(t),addEventListener(){},hidden:false};
  let now=0,frame=null,interval=null,created=0;
  const calls=[],downloads=[],video={stop(){calls.push('video stopped');}},clone={stop(){calls.push('clone stopped');}},original={clone(){return clone;}};
  const analyser={fftSize:32,frequencyBinCount:16,connect(){},getFloatTimeDomainData(a){a.fill(.02);},getByteFrequencyData(a){a.fill(12);}};
  class Audio{constructor(){created++;this.state='running';this.currentTime=0;this.sampleRate=48000;this.destination={};}async resume(){}async close(){this.state='closed';}addEventListener(){}}
  let audioGraph;
  class Graph{constructor(c,mode){assert.equal(mode,'synth');this.context=c;this.analyser=analyser;this.destination={stream:{getAudioTracks:()=>[original]}};this.master={gain:{cancelScheduledValues(){},setValueAtTime(v){calls.push(['master',v]);}}};audioGraph=this;}
    settings(s){calls.push(['settings',s.volume]);} stopArp(){} release(){} playArpNote(n,s,when,duration){calls.push(['note',n.midi,when,duration]);} press(){calls.push('press');} dispose(){calls.push('disposed');}
  }
  class FreeLayout{constructor(){this.active=false;this.preferred=false;}setArranging(){}setPreferred(v){this.preferred=v;this.active=v;}reset(){}}
  class Recorder{static isTypeSupported(){return true;}constructor(stream,{mimeType}){this.stream=stream;this.mimeType=mimeType;this.state='inactive';}start(){this.state='recording';calls.push('recording');}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['av'])});this.onstop();}}
  class Stream{constructor(tracks){assert.deepEqual(tracks,[video,clone]);}}
  const env={SignalToysEngine:E,ImageToysEngine:I,AudioToysPad:{...P,PadGraph:Graph},ImageToysWorkspace:{FreeLayout},AudioContext:Audio,MediaRecorder:Recorder,performance:{now:()=>now},setInterval(fn){interval=fn;return 1;},clearInterval(){interval=null;},requestAnimationFrame(fn){frame=fn;return 1;},cancelAnimationFrame(){frame=null;},setTimeout(){return 1;},clearTimeout(){},URL:{createObjectURL(blob){downloads.push(blob);return 'blob:test';},revokeObjectURL(){}},addEventListener(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/signal-toys.js'),'utf8'),{window:env,document:doc,Blob,MediaStream:Stream,MediaRecorder:Recorder,console});
  const advance=ms=>{now+=ms;if(audioGraph)audioGraph.context.currentTime+=ms/1000;interval?.();const f=frame;frame=null;f?.(now);};
  return{q,action,advance,calls,downloads,created:()=>created};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('page starts paused and silent, live graph edits, explicit enable, and AV capture/stop work together',async()=>{
  const h=harness();assert.equal(h.created(),0);assert.equal(h.action('play').textContent,'Play');assert.equal(h.action('record').disabled,true);
  h.action('play').click();h.advance(100);assert.equal(h.created(),0);assert.equal(h.action('play').textContent,'Pause');
  const mode=h.q('[data-field="mode"]').querySelector('select');mode.value='graph';mode.emit('input');
  const pad=h.q('[data-pad]'),anchors=h.q('[data-points]');assert.equal(anchors.querySelectorAll('[data-point]').length,4);
  const first=anchors.querySelector('[data-point="0"]');pad.emit('pointerdown',{button:0,pointerId:1,clientX:54,clientY:210,target:first,altKey:true});pad.emit('pointermove',{pointerId:1,clientX:95,clientY:170,altKey:true});pad.emit('pointerup',{pointerId:1});
  assert.match(h.q('[data-path]').getAttribute('d'),/C/);assert.equal(h.action('play').textContent,'Pause');
  h.action('sound').click();await flush();assert.equal(h.created(),1);h.advance(100);assert.ok(h.calls.some(c=>Array.isArray(c)&&c[0]==='note'));assert.equal(h.action('record').disabled,false);
  h.action('record').click();assert.ok(h.calls.includes('recording'));h.action('play').click();assert.ok(h.calls.includes('video stopped'));assert.ok(h.calls.includes('clone stopped'));assert.equal(h.action('download').disabled,false);
  h.action('download').click();assert.ok(h.downloads.at(-1).type.startsWith('video/webm'));
  h.action('save').click();const project=JSON.parse(await h.downloads.at(-1).text());assert.equal(project.values.mode,'graph');assert.ok(project.points[0].handle);
  // Restore while sound is enabled; it must turn sound off and remain paused.
  h.q('[data-project-file]').files=[new Blob([JSON.stringify(project)])];h.q('[data-project-file]').emit('change');await flush();assert.equal(h.action('sound').textContent,'Enable sound');assert.equal(h.action('play').textContent,'Play');assert.ok(h.calls.includes('disposed'));
});

test('arp cursor follows the musical pattern, preserves the base XY anchor and returns to it on rests',()=>{
  const state=E.defaults(),v={...state.values,pattern:'octaves',octaves:3,steps:3,direction:'up',division:'8',gate:50},base={x:.4,y:.6};
  const first=E.arpDisplay(v,base,E.timing(v,0),true),second=E.arpDisplay(v,base,E.timing(v,.5),true),third=E.arpDisplay(v,base,E.timing(v,1),true);
  assert.ok(first.x<second.x&&second.x<third.x);assert.equal(second.y,base.y);assert.equal(second.baseX,base.x);assert.equal(second.baseY,base.y);assert.equal(second.step,2);assert.equal(second.total,3);assert.equal(second.note,E.noteFor(v,1).label);
  const rest=E.arpDisplay(v,base,E.timing(v,.3),true);assert.equal(rest.x,base.x);assert.equal(rest.y,base.y);assert.equal(rest.active,true);assert.equal(rest.gateOpen,false);
  assert.equal(E.arpDisplay(v,base,E.timing(v,.5),false).active,false);
  assert.equal(E.arpDisplay({...v,arp:false},base,E.timing(v,.5),true).active,false);
  for(const x of [0,1])for(const direction of ['up','down','updown'])for(let i=0;i<3;i++){
    const p=E.arpDisplay({...v,direction},{x,y:.5},E.timing(v,i*.5),true);assert.ok(p.x>=0&&p.x<=1);assert.equal(p.baseX,x);
  }
  assert.ok(E.arpDisplay({...v,direction:'down'},base,E.timing(v,0),true).x>E.arpDisplay({...v,direction:'down'},base,E.timing(v,1),true).x);
});
test('Synaesthetic Cabinet displays the arpeggio cursor and numbered anchors while the silent preview plays',()=>{
  const h=harness(),ring=h.q('[data-arp-anchor]'),dot=h.q('[data-cursor]'),step=h.q('[data-pad-arp-step]');
  const attr=(el,key)=>Number(el.getAttribute(key));
  assert.equal(ring.getAttribute('visibility'),'hidden');
  h.action('play').click();h.advance(50);assert.equal(h.created(),0);assert.equal(ring.getAttribute('visibility'),'visible');assert.match(step.textContent,/1 \/ 8 · /);assert.notEqual(attr(ring,'cx'),attr(dot,'cx'));
  const base=attr(ring,'cx');h.advance(180);assert.match(step.textContent,/rest/);assert.equal(attr(dot,'cx'),base);
  h.advance(100);assert.match(step.textContent,/2 \/ 8/);assert.equal(attr(ring,'cx'),base);
  h.action('play').click();assert.equal(ring.getAttribute('visibility'),'hidden');assert.equal(step.textContent,'—');assert.equal(attr(dot,'cx'),base);
  const mode=h.q('[data-field="mode"]').querySelector('select');mode.value='graph';mode.emit('input');
  const group=h.q('[data-points]'),points=group.querySelectorAll('[data-point]'),labels=group.querySelectorAll('.path-point-label');
  assert.equal(points.length,4);assert.equal(labels.length,4);assert.equal(points[0].getAttribute('r'),'2.4');assert.equal(points[0].getAttribute('class'),'path-point');
  assert.equal(labels[0].textContent,1);assert.equal(labels[0].getAttribute('x'),points[0].getAttribute('cx'));assert.equal(labels[0].getAttribute('y'),points[0].getAttribute('cy'));
});
test('all three graph editors share the Acoustic Cabinet anchor stylesheet and numbered-circle classes',()=>{
  for(const name of ['audio-toys','image-toys','signal-toys']){
    const page=fs.readFileSync(require.resolve('../'+name+'/index.html'),'utf8');
    assert.match(page,/href="\.\.\/assets\/toy-graph\.css"/);assert.match(page,/<svg[^>]*class="[^"]*toy-graph[^"]*"/);
  }
  for(const file of ['kaoss-pad.js','image-toys.js','signal-toys.js']){
    const js=fs.readFileSync(require.resolve('../assets/'+file),'utf8');for(const style of ['path-point','path-point-selected','path-point-label','path-handle-line','path-handle'])assert.ok(js.includes(style),file+' '+style);
  }
  const css=fs.readFileSync(require.resolve('../assets/toy-graph.css'),'utf8');
  assert.match(css,/fill:#23170a;stroke:#ffc15d/);assert.match(css,/fill:#654219;stroke:#fff1bd/);assert.match(css,/text-anchor:middle;dominant-baseline:central;pointer-events:none/);
});
