const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const E=require('../assets/signal-toys-engine.js'),I=require('../assets/image-toys-engine.js'),P=require('../assets/kaoss-pad.js'),W=require('../assets/image-workspace.js'),C=require('../assets/cookie-consent.js');
const html=fs.readFileSync(require.resolve('../synaesthetic-cabinet/index.html'),'utf8');
test('controls, route definitions, navigation and local scripts have valid targets',()=>{
  const fields=[...html.matchAll(/data-controls="([^"]+)"/g)].flatMap(m=>m[1].split(' '));
  assert.equal(new Set(fields).size,fields.length);assert.deepEqual(fields.sort(),Object.keys(E.schema).sort());
  for(const key of Object.keys(E.TARGET_LABELS))assert.ok(key==='hue'||Number.isFinite(E.schema[key].min));
  for(const m of html.matchAll(/(?:src|href)="\.\.\/assets\/([^"]+)"/g))if(!/images\//.test(m[1]))assert.ok(fs.existsSync(require('node:path').join(__dirname,'../assets',m[1])),m[1]);
  for(const path of ['../index.html','../acoustic-cabinet/index.html','../optical-cabinet/index.html','../privacy-policy/index.html'])assert.match(fs.readFileSync(require.resolve(path),'utf8'),/synaesthetic-cabinet\/">Synaesthetic Cabinet/);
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
test('target groups expose only the selected sources, active layers and relevant shared controls',()=>{
  const {values:v}=E.defaults();
  const sourceKeys=id=>new Set(E.parameterDefs.map(([key])=>E.parameterKey(id,key)));
  for(const source of E.schema.sourceA.options){
    Object.assign(v,{sourceA:source,sourceB:source,layerB:true});
    const targets=E.activeTargets(v),groups=E.targetGroups(v);
    for(const id of ['A','B']){
      const expected=new Set(E.parameterDefs.filter(def=>def[7].includes(source)).map(([k])=>E.parameterKey(id,k)));
      for(const key of sourceKeys(id))assert.equal(targets.has(key),expected.has(key),source+' '+key);
      assert.ok(groups.some(([name])=>name==='Channel '+id));
    }
    assert.equal(targets.has('frequency'),E.procedural(source));
    assert.equal(targets.has('frequencyB'),E.procedural(source));
    assert.equal(targets.has('textAmount'),source==='text');
    assert.equal(targets.has('hue'),E.procedural(source)||source==='solid');
    assert.ok(targets.has('opacityA')&&targets.has('opacity')&&targets.has('pitch')&&targets.has('rgb')&&targets.has('pixel'));
    assert.equal(groups.flatMap(([,keys])=>keys).length,targets.size);
    v.layerB=false;
    const solo=E.activeTargets(v);
    for(const key of sourceKeys('B'))assert.ok(!solo.has(key));
    assert.ok(!solo.has('frequencyB')&&!solo.has('opacity')&&!solo.has('opacityA'));
  }
});
test('incompatible routes pause without resetting their settings, then resume independently',()=>{
  const s=E.defaults(),v=s.values;
  Object.assign(v,{sourceA:'julia',sourceB:'mandelbrot',layerB:true});
  s.routes=[E.route('x','juliaReal',.1,.9,.5),E.route('y','mandelXB',1,0),E.route('x','opacity'),E.route('x','textAmount'),E.route('x','rgb')];
  const signal={x:1,y:0},original=structuredClone(s.routes);
  const before=E.routed(s,signal);
  assert.notEqual(before.juliaReal,v.juliaReal);assert.equal(before.mandelXB,1);assert.equal(before.opacity,1);
  assert.equal(before.textAmount,v.textAmount);assert.equal(before.rgb,100);
  assert.equal(E.visualState(before,false).b.mandelX,1);
  Object.assign(v,{sourceA:'text',layerB:false});
  const paused=E.routed(s,signal);
  assert.equal(paused.juliaReal,v.juliaReal);assert.equal(paused.mandelXB,v.mandelXB);assert.equal(paused.opacity,v.opacity);assert.equal(paused.textAmount,100);
  assert.deepEqual(s.routes,original);assert.deepEqual(E.validate(E.project(s)).routes,original);
  Object.assign(v,{sourceA:'julia',layerB:true});
  assert.deepEqual(E.routed(s,signal),before);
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

test('both image channels can animate tunnels and route travel, vanishing point and geometry independently',()=>{
  const s=E.defaults();Object.assign(s.values,{sourceA:'spiral-tunnel',sourceB:'polygon-tunnel',layerB:true,tunnelTravel:-2,tunnelTravelB:3,tunnelDepth:1.6,tunnelDepthB:3,tunnelSidesB:8,tunnelTwistB:.75});
  for(const source of I.TUNNEL_SOURCES){assert.ok(E.schema.sourceA.options.includes(source));assert.ok(E.schema.sourceB.options.includes(source));}
  s.routes=[E.route('x','tunnelX'),E.route('bass','tunnelSidesB'),E.route('rms','tunnelTravelB')];
  const v=E.routed(s,{x:1,bass:0,rms:0}),visual=E.visualState(v,false);
  assert.equal(visual.a.tunnelX,.4);assert.equal(visual.a.tunnelDepth,1.6);assert.equal(visual.a.tunnelTravel,-2);assert.equal(visual.a.cycles,1);
  assert.equal(visual.b.tunnelDepth,3);assert.equal(visual.b.tunnelSides,3);assert.equal(visual.b.tunnelTravel,-4);assert.equal(visual.b.tunnelTwist,.75);assert.equal(visual.b.cycles,1);
  assert.deepEqual(E.validate(JSON.parse(JSON.stringify(E.project(s)))),s);
  const old=E.project(s);delete old.values.tunnelTravel;delete old.values.tunnelTravelB;assert.equal(E.validate(old).values.tunnelTravel,1);
  const draw=(cfg,phase)=>I.procedural(new Uint8ClampedArray(72*48*4),72,48,cfg,phase);
  for(const cfg of [visual.a,visual.b]){
    assert.notDeepEqual(draw(cfg,.125),draw(cfg,.1875));assert.deepEqual(draw(cfg,.1875),draw(cfg,1.1875));
  }
  assert.equal(E.visualState({...v,sourceA:'julia'},false).a.cycles,0);
  assert.equal(E.visualState({...v,sourceB:'radial'},false).b.cycles,0);
});
test('Julia seeds orbit independently of rotation and zoom, following the shared bar phase',()=>{
  const s=E.defaults(),v=s.values,at=beat=>E.visualState(E.routed(s,E.signals(s,beat)),false,E.timing(v,beat).phase).a;
  const first=at(0),quarter=at(v.bars),half=at(v.bars*2),end=at(v.bars*4);
  assert.equal(first.cycles,0);assert.equal(first.angle,quarter.angle);assert.equal(first.frequency,quarter.frequency);
  assert.ok(Math.abs(first.juliaReal-half.juliaReal-.36)<1e-9);
  assert.ok(Math.abs(quarter.juliaImag-first.juliaImag-.18)<1e-9);
  assert.deepEqual(first,end);
  const draw=cfg=>I.procedural(new Uint8ClampedArray(80*60*4),80,60,cfg,0);
  assert.notDeepEqual(draw(first),draw(quarter));assert.deepEqual(draw(first),draw(end));
  v.juliaOrbit=0;assert.deepEqual(at(0),at(v.bars));
  assert.equal(at(0).juliaReal,E.routed(s,E.signals(s,0)).juliaReal);
  Object.assign(v,{sourceB:'julia',layerB:true,juliaOrbit:.12,juliaCycles:2,juliaOrbitB:.3,juliaCyclesB:1});
  const a=E.visualState(v,false,0),b=E.visualState(v,false,.5),c=E.visualState(v,false,1);
  assert.deepEqual(a.a,b.a);assert.notEqual(a.b.juliaReal,b.b.juliaReal);assert.deepEqual(a,c);
  const targets=E.activeTargets(v);
  for(const key of ['juliaOrbit','juliaCycles','juliaOrbitB','juliaCyclesB'])assert.ok(targets.has(key));
  s.routes=[E.route('x','juliaOrbit'),E.route('y','juliaCyclesB')];
  const routed=E.routed(s,{x:1,y:1});assert.equal(routed.juliaOrbit,.6);assert.equal(routed.juliaCyclesB,8);
  const old=E.project(s);delete old.values.juliaOrbit;delete old.values.juliaCyclesB;
  assert.equal(E.validate(old).values.juliaOrbit,.18);assert.equal(E.validate(old).values.juliaCyclesB,1);
});
test('each additional procedural source evolves intrinsically with independent motion and a zero-amount hold',()=>{
  const v=E.defaults().values,draw=(cfg)=>I.procedural(new Uint8ClampedArray(96*64*4),96,64,cfg,0);
  Object.assign(v,{layerB:true,sourceMotion:65,sourceMotionB:0,angle:0,angleB:0,frequency:5,frequencyB:5,distortion:0,distortionB:0});
  for(const source of E.MOTION_SOURCES){
    Object.assign(v,{sourceA:source,sourceB:source});
    const first=E.visualState(v,false,0),phases=[.25,.5,.75].map(p=>E.visualState(v,false,p)),end=E.visualState(v,false,1);
    const frame=draw(first.a);
    assert.ok(phases.some(p=>draw(p.a).some((n,i)=>n!==frame[i])),source+' morph');
    if(source==='mandelbrot')assert.notDeepEqual(draw(phases[1].a),frame,'initial seed orbit changes across both halves');
    for(const p of phases){assert.equal(p.a.frequency,first.a.frequency);assert.equal(p.a.angle,first.a.angle);assert.deepEqual(draw(p.b),draw(first.b),source+' B freeze');}
    assert.deepEqual(draw(end.a),frame,source+' loop');
    assert.ok(E.activeTargets(v).has('sourceMotion')&&E.activeTargets(v).has('sourceMotionB'));
  }
  Object.assign(v,{sourceA:'grid',sourceB:'noise',sourceMotionCycles:2,sourceMotionB:65,sourceMotionCyclesB:1});
  const a=E.visualState(v,false,0),b=E.visualState(v,false,.5);
  assert.deepEqual(draw(a.a),draw(b.a));assert.notDeepEqual(draw(a.b),draw(b.b));
  v.sourceA='solid';assert.ok(!E.activeTargets(v).has('sourceMotion'));
});
test('noise and grain evolve through four deterministic seed fields with a smooth loop seam',()=>{
  const v=E.defaults().values,w=96,h=64;
  Object.assign(v,{sourceMotion:100,angle:0,frequency:5,distortion:0});
  const draw=phase=>I.procedural(new Uint8ClampedArray(w*h*4),w,h,E.visualState(v,false,phase).a,phase);
  for(const source of ['noise','grain']){
    v.sourceA=source;const frames=[0,.25,.5,.75].map(draw);
    for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)assert.notDeepEqual(frames[i],frames[j],source+' distinct seed slices');
    assert.deepEqual(draw(1),frames[0]);assert.deepEqual(draw(.5),frames[2]);
    const pre=draw(.9999),post=draw(.0001);
    const maxDiff=(a,b)=>a.reduce((max,value,i)=>Math.max(max,Math.abs(value-b[i])),0);
    assert.ok(maxDiff(pre,frames[0])<=1);assert.ok(maxDiff(post,frames[0])<=1);
    v.sourceMotion=0;assert.deepEqual(draw(.25),draw(.75));assert.deepEqual(draw(.25),frames[0]);v.sourceMotion=100;
  }
});
test('tunnel speed is an independently routable continuous rate, including hold and reversal',()=>{
  const s=E.defaults(),v=s.values,clock=E.tunnelClock(),step=b=>E.advanceTunnelClock(clock,v,b);
  Object.assign(v,{sourceA:'tunnel',sourceB:'polygon-tunnel',layerB:true,bars:2,tunnelTravel:1,tunnelSpeed:1,tunnelTravelB:-1,tunnelSpeedB:2});
  assert.deepEqual(step(0),{a:0,b:0});assert.deepEqual(step(1),{a:.125,b:.75});
  v.tunnelSpeed=4;assert.deepEqual(step(1),{a:.125,b:.75});assert.deepEqual(step(2),{a:.625,b:.5});
  v.tunnelSpeed=0;v.tunnelTravelB=1;assert.deepEqual(step(2),{a:.625,b:.5});
  assert.deepEqual(step(3),{a:.625,b:.75});
  v.layerB=false;step(3);assert.deepEqual(step(4),{a:.625,b:.75});
  v.tunnelSpeed=.5;step(4);const phase=step(5);assert.deepEqual(phase,{a:.6875,b:.75});
  const visual=E.visualState(v,false,.1,phase);
  assert.equal(visual.a.tunnelPhase,.6875);assert.equal(visual.a.tunnelSpeed,.5);
  const draw=(cfg,p)=>I.procedural(new Uint8ClampedArray(72*48*4),72,48,cfg,p);
  assert.deepEqual(draw(visual.a,.1),draw(visual.a,.9));assert.notDeepEqual(draw(visual.a,.1),draw({...visual.a,tunnelPhase:0},.1));
  s.routes=[E.route('x','tunnelSpeed'),E.route('y','tunnelRoundnessB')];v.layerB=true;
  const routed=E.routed(s,{x:.5,y:1});assert.equal(routed.tunnelSpeed,6);assert.equal(routed.tunnelRoundnessB,100);
  assert.ok(!E.activeTargets(v).has('tunnelRoundness')&&E.activeTargets(v).has('tunnelRoundnessB'));
  const old=E.project(s);delete old.values.tunnelSpeed;delete old.values.sourceMotion;assert.equal(E.validate(old).values.tunnelSpeed,1);assert.equal(E.validate(old).values.sourceMotion,65);
});
test('generated pitch remains key-constrained and note scheduling uses the existing arp',()=>{
  const s=E.defaults();for(let i=0;i<16;i++){const v={...s.values,key:'0:minor',octaves:4,steps:16};const n=E.noteFor(v,i);assert.ok([0,2,3,5,7,8,10].includes(n.midi%12));assert.ok(n.midi<=119);assert.ok(Number.isFinite(n.frequency));}
  assert.deepEqual(E.noteFor({...s.values,arp:false},0),P.padNote(s.values.pitch,P.manualKey(s.values.key),s.values.octave));
});

// Small deterministic DOM and audio harness for the page controller. Real
// canvas/MediaRecorder encoding still requires a browser; the harness checks
// the integration, event wiring and lifecycle without browser dependencies.
function harness(values=new Map(),crusherOptions={}){
  const datasetKey=k=>k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
  class Node{
    constructor(tag){this.tag=tag;this.attrs={};this.children=[];this.dataset={};this.style={};this.events={};this.classList={toggle(){},add(){},remove(){}};this.value='';this.checked=false;this.width=320;this.height=240;this.hidden=false;this.disabled=false;this.files=[];}
    setAttribute(k,v){this.attrs[k]=String(v);if(k.startsWith('data-'))this.dataset[datasetKey(k)]=String(v);if(k==='value')this.value=String(v);if(k==='checked')this.checked=true;if(k==='hidden')this.hidden=true;if(k==='width'||k==='height')this[k]=+v;}
    getAttribute(k){return this.attrs[k]??null;}
    append(...items){for(const n of items){if(typeof n==='string')continue;if(n.parent)n.remove();n.parent=this;this.children.push(n);}}
    get previousElementSibling(){return this.parent?.children[this.parent.children.indexOf(this)-1]||null;}
    get nextElementSibling(){return this.parent?.children[this.parent.children.indexOf(this)+1]||null;}
    insertBefore(node,before){if(node===before)return;if(node.parent)node.remove();const i=before?this.children.indexOf(before):this.children.length;this.children.splice(i,0,node);node.parent=this;}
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
    getContext(){const node=this;return {createImageData(w,h){return{width:w,height:h,data:new Uint8ClampedArray(w*h*4)};},putImageData(frame){this.frame=frame;node.lastFrame=frame;},fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}};}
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
  class Graph{constructor(c,mode){assert.equal(mode,'synth');this.context=c;this.analyser=analyser;this.destination={stream:{getAudioTracks:()=>[original]}};this.master={gain:{cancelScheduledValues(){},setValueAtTime(v){calls.push(['master',v]);}}};audioGraph=this;this.crusherNode=null;this.disposed=false;}
    settings(s){calls.push(['settings',s.volume]);}
    async prepareCrusher(env,url,onError){
      calls.push(['prepare-crusher',url]);this.crusherError=onError;
      if(crusherOptions.pending)await crusherOptions.pending;
      if(crusherOptions.failure)throw Error(crusherOptions.failure);
      if(this.disposed)return null;this.crusherNode={};return this.crusherNode;
    }
    setCrusher(enabled,params){calls.push(['crusher',!!enabled&&!!this.crusherNode,params.bits,params.reduction,params.mix]);}
    stopArp(){} release(){} playArpNote(n,s,when,duration){calls.push(['note',n.midi,when,duration]);} press(){calls.push('press');} dispose(){this.disposed=true;calls.push('disposed');}
  }
  let freeLayout;
  class FreeLayout{
    constructor(grid,env,onChange,onPersist){this.active=false;this.preferred=false;this.positions={};this.onChange=onChange;this.onPersist=onPersist;freeLayout=this;}
    setArranging(){}
    restore(saved){this.preferred=saved.preferred;this.active=saved.preferred;this.positions=saved.positions;this.onChange();}
    setPreferred(v){this.preferred=v;this.active=v;this.onChange();this.onPersist();}
    reset(){this.preferred=false;this.active=false;this.positions={};this.onChange();}
  }
  class Recorder{static isTypeSupported(){return true;}constructor(stream,{mimeType}){this.stream=stream;this.mimeType=mimeType;this.state='inactive';}start(){this.state='recording';calls.push('recording');}stop(){this.state='inactive';this.ondataavailable({data:new Blob(['av'])});this.onstop();}}
  class Stream{constructor(tracks){assert.deepEqual(tracks,[video,clone]);}}
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},consent=C.createConsent(storage);
  const env={localStorage:storage,HeketroceraCookies:consent,SignalToysEngine:E,ImageToysEngine:I,AudioToysPad:{...P,PadGraph:Graph},ImageToysWorkspace:{...W,FreeLayout},AudioContext:Audio,MediaRecorder:Recorder,performance:{now:()=>now},setInterval(fn){interval=fn;return 1;},clearInterval(){interval=null;},requestAnimationFrame(fn){frame=fn;return 1;},cancelAnimationFrame(){frame=null;},setTimeout(){return 1;},clearTimeout(){},URL:{createObjectURL(blob){downloads.push(blob);return 'blob:test';},revokeObjectURL(){}},addEventListener(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/signal-toys.js'),'utf8'),{window:env,document:doc,Blob,MediaStream:Stream,MediaRecorder:Recorder,console});
  const advance=ms=>{now+=ms;if(audioGraph)audioGraph.context.currentTime+=ms/1000;interval?.();const f=frame;frame=null;f?.(now);};
  return{q,action,advance,calls,downloads,consent,values,freeLayout,created:()=>created,graph:()=>audioGraph};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('Synaesthetic layout saves and restores only after separate consent and revoking keeps the live arrangement',()=>{
  const h=harness(),order=()=>h.q('[data-panels]').children.map(p=>p.dataset.panel);
  const original=order();h.action('arrange').click();const routePanel=h.q('[data-panel="routing"]');
  routePanel.querySelector('[data-move-order="-1"]').click();
  assert.notDeepEqual(order(),original);assert.ok(!h.values.has(W.SIGNAL_STORAGE));
  h.action('free').click();h.freeLayout.positions.preview={x:.2,y:100,w:.5,z:2};h.freeLayout.onPersist();
  assert.ok(!h.values.has(W.SIGNAL_STORAGE));
  h.consent.set({signalWorkspace:true});const saved=JSON.parse(h.values.get(W.SIGNAL_STORAGE));
  assert.deepEqual(saved.order,order());assert.equal(saved.preferred,true);assert.deepEqual(saved.positions.preview,{x:.2,y:100,w:.5,z:2});
  const restored=harness(h.values);assert.deepEqual(restored.q('[data-panels]').children.map(p=>p.dataset.panel),saved.order);
  assert.equal(restored.freeLayout.preferred,true);assert.equal(restored.freeLayout.positions.preview.y,100);
  restored.consent.set({signalWorkspace:false});assert.ok(!h.values.has(W.SIGNAL_STORAGE));
  assert.equal(restored.freeLayout.preferred,true);assert.deepEqual(restored.q('[data-panels]').children.map(p=>p.dataset.panel),saved.order);
  restored.action('reset-layout').click();assert.ok(!h.values.has(W.SIGNAL_STORAGE));
  restored.consent.set({signalWorkspace:true});const reset=JSON.parse(h.values.get(W.SIGNAL_STORAGE));
  assert.deepEqual(reset.order,original);assert.equal(reset.preferred,false);assert.deepEqual(reset.positions,{});
});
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

test('tunnel-specific controls follow the selected source and enabled channel in the Synaesthetic UI',()=>{
  const h=harness(),field=key=>h.q('[data-field="'+key+'"]'),choose=(key,value)=>{const input=field(key).querySelector('select');input.value=value;input.emit('input');};
  assert.equal(field('tunnelDepth').hidden,true);assert.equal(field('tunnelDepthB').hidden,true);
  choose('sourceA','polygon-tunnel');assert.equal(field('tunnelDepth').hidden,false);assert.equal(field('tunnelSides').hidden,false);
  choose('sourceA','spiral-tunnel');assert.equal(field('tunnelSides').hidden,true);assert.equal(field('tunnelTwist').hidden,false);
  const enable=field('layerB').querySelector('input');enable.checked=true;enable.emit('input');
  choose('sourceB','checker-tunnel');assert.equal(field('tunnelTravelB').hidden,false);assert.equal(field('tunnelSidesB').hidden,true);
  choose('sourceB','polygon-tunnel');assert.equal(field('tunnelSidesB').hidden,false);
  enable.checked=false;enable.emit('input');assert.equal(field('tunnelSidesB').hidden,true);
  choose('sourceA','julia');assert.equal(field('tunnelDepth').hidden,true);
});

test('routing matrix refreshes live, preserves paused routes across project saves and permits retargeting',async()=>{
  const h=harness(),field=k=>h.q('[data-field="'+k+'"]'),choose=(k,value)=>{const input=field(k).querySelector('select');input.value=value;input.emit('input');};
  const target=i=>h.q('[aria-label="Route '+i+' target"]'),options=i=>target(i).querySelectorAll('option').map(n=>n.value).filter(Boolean);
  const enable=field('layerB').querySelector('input');
  assert.equal(target(3).value,'juliaReal');assert.ok(options(3).includes('juliaImag'));assert.ok(!options(3).includes('mandelX')&&!options(3).includes('tunnelSides')&&!options(3).includes('angleB'));
  h.action('play').click();h.advance(30);
  choose('sourceA','polygon-tunnel');assert.equal(h.action('play').textContent,'Pause');
  assert.equal(target(3).value,'');assert.ok(!options(3).includes('juliaReal')&&options(3).includes('tunnelSides'));
  const paused=target(3).parent.querySelector('.st-route-paused');assert.equal(paused.hidden,false);assert.match(paused.textContent,/Paused.*julia real/i);
  assert.equal(target(3).querySelectorAll('option').find(o=>o.value==='').disabled,true);
  assert.equal(h.q('[aria-label="Route 3 Depth %"]').value,'80');
  enable.checked=true;enable.emit('input');choose('sourceB','mandelbrot');
  assert.ok(options(3).includes('mandelXB')&&options(3).includes('iterationsB')&&!options(3).includes('juliaRealB'));
  assert.equal(field('mandelXB').hidden,false);assert.equal(field('juliaRealB').hidden,true);
  const b=target(4);b.value='mandelXB';b.emit('input');assert.equal(b.parent.querySelector('.st-route-paused').hidden,true);
  enable.checked=false;enable.emit('input');assert.equal(target(4).value,'');assert.ok(!options(4).includes('mandelXB'));
  h.action('save').click();const saved=JSON.parse(await h.downloads.at(-1).text());
  assert.equal(saved.routes[2].target,'juliaReal');assert.equal(saved.routes[3].target,'mandelXB');
  choose('sourceA','julia');assert.equal(target(3).value,'juliaReal');
  enable.checked=true;enable.emit('input');assert.equal(target(4).value,'mandelXB');
  choose('sourceB','text');assert.ok(options(4).includes('textAmount')&&!options(4).includes('mandelXB'));
  choose('sourceA','solid');assert.ok(!options(4).includes('distortion')&&options(4).includes('rgb'));
  h.action('add-route').click();assert.equal(target(10).value,'rgb');
  h.q('[data-project-file]').files=[new Blob([JSON.stringify(saved)])];h.q('[data-project-file]').emit('change');await flush();
  assert.equal(target(3).value,'');assert.equal(target(4).value,'');assert.ok(options(3).includes('tunnelSides')&&!options(3).includes('mandelXB'));
});
test('Julia seed controls appear only when Julia is selected and the live preview morphs with a stationary pad',()=>{
  const h=harness(),field=k=>h.q('[data-field="'+k+'"]'),choose=(k,value)=>{const input=field(k).querySelector('select');input.value=value;input.emit('input');};
  assert.equal(field('juliaOrbit').hidden,false);assert.equal(field('juliaOrbitB').hidden,true);
  h.action('play').click();h.advance(50);
  const readout=h.q('[data-pad-readout]').textContent,first=h.q('[data-preview]').lastFrame.data.slice();
  h.advance(600);assert.notDeepEqual(h.q('[data-preview]').lastFrame.data,first);assert.equal(h.q('[data-pad-readout]').textContent,readout);assert.equal(h.action('play').textContent,'Pause');
  choose('sourceA','radial');assert.equal(field('juliaOrbit').hidden,true);
  const enable=field('layerB').querySelector('input');enable.checked=true;enable.emit('input');
  choose('sourceB','julia');assert.equal(field('juliaOrbitB').hidden,false);assert.equal(field('juliaCyclesB').hidden,false);
  const targets=h.q('[aria-label="Route 1 target"]').querySelectorAll('option').map(o=>o.value);
  assert.ok(targets.includes('juliaOrbitB')&&!targets.includes('juliaOrbit'));
});
test('motion, travel speed and polygon roundness controls follow sources and live speed zero holds the preview',()=>{
  const h=harness(),field=k=>h.q('[data-field="'+k+'"]'),choose=(k,value)=>{const input=field(k).querySelector('select');input.value=value;input.emit('input');},
    set=(k,value)=>{const input=field(k).querySelector('input');input.value=String(value);input.emit('input');};
  choose('sourceA','mandelbrot');assert.equal(field('sourceMotion').hidden,false);assert.equal(field('tunnelSpeed').hidden,true);
  choose('sourceA','polygon-tunnel');assert.equal(field('sourceMotion').hidden,true);assert.equal(field('tunnelSpeed').hidden,false);assert.equal(field('tunnelRoundness').hidden,false);
  set('tunnelSides',4);set('tunnelRoundness',30);set('tunnelSpeed',3);
  h.action('play').click();h.advance(100);const preview=h.q('[data-preview]'),first=preview.lastFrame.data.slice();h.advance(300);assert.notDeepEqual(preview.lastFrame.data,first);
  set('tunnelSpeed',0);h.advance(100);const held=preview.lastFrame.data.slice();h.advance(300);assert.deepEqual(preview.lastFrame.data,held);
  set('tunnelSpeed',2);h.advance(100);h.advance(300);assert.notDeepEqual(preview.lastFrame.data,held);
  choose('sourceA','tunnel');assert.equal(field('tunnelRoundness').hidden,true);assert.equal(field('tunnelTwist').hidden,true);
  const targets=h.q('[aria-label="Route 1 target"]').querySelectorAll('option').map(o=>o.value);
  assert.ok(targets.includes('tunnelSpeed')&&!targets.includes('tunnelRoundness')&&!targets.includes('sourceMotion'));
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
  for(const name of ['acoustic-cabinet','optical-cabinet','synaesthetic-cabinet']){
    const page=fs.readFileSync(require.resolve('../'+name+'/index.html'),'utf8');
    assert.match(page,/href="\.\.\/assets\/toy-graph\.css"/);assert.match(page,/<svg[^>]*class="[^"]*toy-graph[^"]*"/);
  }
  for(const file of ['kaoss-pad.js','image-toys.js','signal-toys.js']){
    const js=fs.readFileSync(require.resolve('../assets/'+file),'utf8');for(const style of ['path-point','path-point-selected','path-point-label','path-handle-line','path-handle'])assert.ok(js.includes(style),file+' '+style);
  }
  const css=fs.readFileSync(require.resolve('../assets/toy-graph.css'),'utf8');
  assert.match(css,/fill:#23170a;stroke:#ffc15d/);assert.match(css,/fill:#654219;stroke:#fff1bd/);assert.match(css,/text-anchor:middle;dominant-baseline:central;pointer-events:none/);
});

test('record plans follow the transport duration, reverse graph and note positions, and migrate legacy projects',()=>{
  const s=E.defaults(),v=s.values;Object.assign(v,{mode:'graph',bars:1,bpm:120,division:'8',recordMode:'pingpong',sourceA:'tunnel',tunnelTravel:1,tunnelSpeed:1});
  let plan=E.recordPlan(v);assert.equal(plan.totalBeats,8);assert.equal(plan.limitMs,4000);
  assert.equal(E.recordPosition(5,plan),3);assert.equal(E.recordPosition(8,plan),0);
  for(const b of [0.25,1.25,2.75,3.5]){
    const a=E.signals(s,b,{},plan),z=E.signals(s,8-b,{},plan);
    for(const k of ['x','y','lfoA','lfoB'])assert.ok(Math.abs(a[k]-z[k])<1e-8,k);
  }
  assert.deepEqual(Array.from({length:16},(_,i)=>E.recordNoteIndex(i,v.division,plan)),[0,1,2,3,4,5,6,7,7,6,5,4,3,2,1,0]);
  const clock=E.tunnelClock();E.advanceTunnelClock(clock,v,0,plan);
  const forward=E.advanceTunnelClock(clock,v,1,plan);
  E.advanceTunnelClock(clock,v,4,plan);
  assert.deepEqual(E.advanceTunnelClock(clock,v,7,plan),forward);
  assert.ok(Math.abs(E.advanceTunnelClock(clock,v,8,plan).a)<1e-8);
  v.recordMode='linked';assert.equal(E.recordPlan(v).limitMs,2000);
  v.recordMode='continuous';assert.equal(E.recordPlan(v).limitMs,120000);
  const old=E.project(s);delete old.values.recordMode;assert.equal(E.validate(old).values.recordMode,'continuous');
});
test('recording timer advances, stops automatically for linked and ping-pong, and retains the measured take',async()=>{
  const h=harness(),choose=(key,value)=>{const control=h.q('[data-field="'+key+'"]').querySelector(key==='bpm'||key==='bars'?'input':'select');control.value=String(value);control.emit('input');};
  h.action('sound').click();await flush();
  choose('bpm',120);choose('bars',1);choose('recordMode','linked');
  assert.equal(h.q('[data-record-limit]').textContent,'/ 0:02');
  assert.equal(h.action('record').disabled,false);
  h.action('record').click();assert.equal(h.q('[data-record-meter]').dataset.recordState,'recording');
  assert.equal(h.action('restart').disabled,true);assert.equal(h.action('play').textContent,'Pause');
  h.advance(1000);assert.equal(h.q('[data-record-time]').textContent,'0:01.0');assert.equal(h.q('[data-record-progress]').value,1);
  h.advance(1000);assert.equal(h.action('play').textContent,'Play');assert.equal(h.q('[data-record-meter]').dataset.recordState,'ready');assert.equal(h.q('[data-record-time]').textContent,'0:02.0');
  choose('recordMode','pingpong');h.action('record').click();h.advance(2000);
  assert.equal(h.action('play').textContent,'Pause');assert.equal(h.q('[data-record-time]').textContent,'0:02.0');assert.equal(h.q('[data-record-progress]').max,4);assert.match(h.q('[data-record-label]').textContent,/reverse/);
  h.advance(2000);assert.equal(h.action('download').disabled,false);assert.equal(h.action('play').textContent,'Play');assert.equal(h.q('[data-record-time]').textContent,'0:04.0');
  choose('recordMode','continuous');h.action('play').click();h.action('record').click();h.advance(1250);h.action('stop-record').click();assert.equal(h.q('[data-record-time]').textContent,'0:01.2');assert.equal(h.action('play').textContent,'Pause');
  h.advance(800);assert.equal(h.q('[data-record-time]').textContent,'0:01.2');
});

test('Remember layout toolbar opts in independently, saves every arrangement and reflects cookie withdrawal',()=>{
  const h=harness(),button=h.action('remember-layout'),order=()=>h.q('[data-panels]').children.map(p=>p.dataset.panel);
  assert.equal(button.getAttribute('aria-pressed'),'false');assert.ok(!h.values.has(W.SIGNAL_STORAGE));
  h.consent.set({workspace:true,imageWorkspace:true,youtube:true,googleFonts:false,adobe:false});
  h.action('arrange').click();
  h.q('[data-panel="routing"]').querySelector('[data-move-order="-1"]').click();
  h.action('free').click();h.freeLayout.positions.preview={x:.17,y:160,w:.6,z:3};
  h.freeLayout.onPersist();assert.ok(!h.values.has(W.SIGNAL_STORAGE));
  button.click();
  assert.equal(button.getAttribute('aria-pressed'),'true');
  for(const key of ['workspace','imageWorkspace','youtube'])assert.equal(h.consent.allows(key),true);
  for(const key of ['adobe','googleFonts'])assert.equal(h.consent.allows(key),false);
  assert.equal(h.consent.allows('signalWorkspace'),true);
  const initial=JSON.parse(h.values.get(W.SIGNAL_STORAGE));assert.deepEqual(initial.order,order());assert.equal(initial.positions.preview.y,160);
  h.freeLayout.positions.preview={x:.19,y:270,w:.7,z:4};h.freeLayout.onPersist();
  const restored=harness(h.values),restoredButton=restored.action('remember-layout');
  assert.equal(restoredButton.getAttribute('aria-pressed'),'true');assert.equal(restored.freeLayout.preferred,true);
  assert.deepEqual(restored.freeLayout.positions.preview,{x:.19,y:270,w:.7,z:4});
  restoredButton.click();
  assert.equal(restoredButton.getAttribute('aria-pressed'),'false');assert.ok(!h.values.has(W.SIGNAL_STORAGE));
  assert.equal(restored.freeLayout.positions.preview.y,270);assert.equal(restored.consent.allows('workspace'),true);
  restored.consent.set({...restored.consent.get(),signalWorkspace:true});
  assert.equal(restoredButton.getAttribute('aria-pressed'),'true');assert.ok(h.values.has(W.SIGNAL_STORAGE));
});
test('an opt-in in another tab does not overwrite its saved Synaesthetic layout on a consent notification',()=>{
  const h=harness(),other=harness(h.values);
  other.action('free').click();other.freeLayout.positions.preview={x:.2,y:420,w:.5,z:4};other.action('remember-layout').click();
  const saved=h.values.get(W.SIGNAL_STORAGE);assert.ok(saved);
  for(const key of C.CATEGORIES.filter(k=>k!=='signalWorkspace'))assert.equal(other.consent.allows(key),false);
  h.consent.refresh(true);
  assert.equal(h.action('remember-layout').getAttribute('aria-pressed'),'true');
  assert.equal(h.values.get(W.SIGNAL_STORAGE),saved);
});

test('bitcrusher settings are backwards compatible, bounded, independently routable and saved in recipes',()=>{
  const s=E.defaults(),old=E.project(s);for(const key of ['crusherEnabled','crusherBits','crusherReduction','crusherMix','pixelBits'])delete old.values[key];
  const restored=E.validate(old);assert.equal(restored.values.crusherEnabled,false);assert.equal(restored.values.pixelBits,8);
  assert.deepEqual(E.crusherSettings(restored.values),{bits:8,reduction:4,mix:1});
  const p=E.project(restored);Object.assign(p.values,{crusherEnabled:true,crusherBits:-7,crusherReduction:999,crusherMix:4,pixelBits:0});
  const v=E.validate(p).values;assert.deepEqual(E.crusherSettings(v),{bits:2,reduction:64,mix:1});assert.equal(v.pixelBits,1);
  const state=E.defaults();state.routes=[E.route('x','crusherBits'),E.route('y','crusherReduction'),E.route('lfo','crusherMix'),E.route('x','pixelBits')];
  const input={x:.5,y:1,lfo:.25};
  assert.ok(!E.activeTargets(state.values).has('crusherBits'));assert.equal(E.routed(state,input).crusherBits,8);assert.equal(E.routed(state,input).pixelBits,5);
  state.values.crusherEnabled=true;
  const effective=E.routed(state,input);assert.deepEqual(E.crusherSettings(effective),{bits:9,reduction:64,mix:.25});assert.ok(E.activeTargets(effective).has('crusherMix'));
  assert.deepEqual(E.validate(E.project(state)),state);
  const image=E.visualState({...state.values,pixelBits:3,pixel:1},false);assert.equal(image.effects.bitcrusher.enabled,true);assert.equal(image.effects.bitcrusher.bits,3);assert.equal(image.effects.bitcrusher.block,1);
  assert.equal(E.visualState({...state.values,pixelBits:8,pixel:1},false).effects.bitcrusher.enabled,false);
});
test('audio crusher lazily loads on explicit sound enable, changes live, bypasses and is retained in JSON',async()=>{
  const h=harness(),field=key=>h.q('[data-field="'+key+'"]').querySelector('input'),change=(key,value)=>{const e=field(key);if(key==='crusherEnabled')e.checked=value;else e.value=String(value);e.emit('input');};
  const prepare=()=>h.calls.filter(c=>Array.isArray(c)&&c[0]==='prepare-crusher'),lastCrusher=()=>h.calls.filter(c=>Array.isArray(c)&&c[0]==='crusher').at(-1);
  assert.match(h.q('[data-crusher-status]').textContent,/Bypassed/);
  change('crusherEnabled',true);change('crusherBits',5);change('crusherReduction',12);change('crusherMix',.6);
  assert.equal(h.created(),0);assert.equal(prepare().length,0);assert.match(h.q('[data-crusher-status]').textContent,/Queued/);
  h.action('sound').click();await flush();assert.equal(prepare().length,1);assert.equal(prepare()[0][1],'../assets/bitcrusher-worklet.js');assert.deepEqual(lastCrusher(),['crusher',true,5,12,.6]);assert.match(h.q('[data-crusher-status]').textContent,/Active/);
  h.action('play').click();h.advance(30);change('crusherBits',3);change('crusherMix',.3);assert.deepEqual(lastCrusher(),['crusher',true,3,12,.3]);
  change('crusherEnabled',false);assert.equal(lastCrusher()[1],false);assert.match(h.q('[data-crusher-status]').textContent,/Bypassed/);
  change('crusherEnabled',true);assert.equal(prepare().length,1);assert.equal(lastCrusher()[1],true);
  h.action('save').click();const project=JSON.parse(await h.downloads.at(-1).text());assert.equal(project.values.crusherEnabled,true);assert.equal(project.values.crusherBits,3);
  h.action('sound').click();await flush();assert.match(h.q('[data-crusher-status]').textContent,/Queued/);
  h.action('sound').click();await flush();assert.equal(prepare().length,2);assert.equal(lastCrusher()[1],true);
});
test('bitcrusher load failure stays dry without repeated preparation and can retry',async()=>{
  const options={failure:'Unsupported worklet'},h=harness(new Map(),options),enable=h.q('[data-field="crusherEnabled"]').querySelector('input');
  enable.checked=true;enable.emit('input');h.action('sound').click();await flush();assert.match(h.q('[data-crusher-status]').textContent,/dry output retained/);assert.equal(h.action('sound').textContent,'Disable sound');
  h.action('play').click();h.advance(100);const loadCalls=()=>h.calls.filter(c=>Array.isArray(c)&&c[0]==='prepare-crusher').length;
  assert.equal(loadCalls(),1);assert.ok(h.calls.some(c=>Array.isArray(c)&&c[0]==='note'));
  options.failure=null;enable.checked=false;enable.emit('input');enable.checked=true;enable.emit('input');await flush();
  assert.equal(loadCalls(),2);assert.match(h.q('[data-crusher-status]').textContent,/Active/);
  const g=h.graph();g.crusherNode=null;g.crusherError();assert.match(h.q('[data-crusher-status]').textContent,/dry output restored/);
});
test('turning off or disabling sound while a crusher loads never activates a stale graph',async()=>{
  let resolve;const pending=new Promise(r=>resolve=r),h=harness(new Map(),{pending}),enable=h.q('[data-field="crusherEnabled"]').querySelector('input');
  enable.checked=true;enable.emit('input');h.action('sound').click();await flush();assert.match(h.q('[data-crusher-status]').textContent,/Preparing/);
  enable.checked=false;enable.emit('input');h.action('sound').click();await flush();resolve();await flush();
  assert.match(h.q('[data-crusher-status]').textContent,/Bypassed/);assert.ok(!h.calls.some(c=>Array.isArray(c)&&c[0]==='crusher'&&c[1]===true));assert.ok(h.graph().disposed);
});
test('all visual cabinets share the same arranging-only free-position grid as Acoustic Cabinet',()=>{
  const acoustic=fs.readFileSync(require.resolve('../assets/audio-toys.css'),'utf8'),visual=fs.readFileSync(require.resolve('../assets/image-toys.css'),'utf8');
  const a=acoustic.match(/\.audio-dock-workspace\[data-arranging="true"\] \.audio-free-board\s*\{([^}]+)\}/)[1],b=visual.match(/\.it-grid\[data-layout-mode="free"\]\[data-arranging="true"\]\s*\{([^}]+)\}/)[1];
  assert.equal(a.replace(/\s/g,''),b.replace(/\s/g,''));
  for(const cabinet of ['optical','synaesthetic','compression'])assert.match(fs.readFileSync(require.resolve('../'+cabinet+'-cabinet/index.html'),'utf8'),/assets\/image-toys\.css/);
});

test('Synaesthetic upload explains incompatible media and size limits beside the picker',()=>{
  const h=harness(),input=h.q('[data-upload]'),feedback=h.q('[data-upload-note]');
  input.files=[{name:'clip.webm',type:'video/webm',size:150}];input.value='clip.webm';input.emit('change');
  assert.match(feedback.textContent,/clip\.webm.*still images.*not audio or video/);assert.equal(input.value,'');
  input.files=[{name:'huge.png',type:'image/png',size:21*1024*1024}];input.emit('change');
  assert.match(feedback.textContent,/huge\.png.*21\.0 MiB.*20 MiB/);
});
