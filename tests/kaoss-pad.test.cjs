const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {PadGraph,padNote,cutoff,encodeWav,Recorder}=require('../assets/kaoss-pad.js');
function harness(){
  const n=[],captured=[],edges=[];
  function param(){return {value:0,events:[],setTargetAtTime(v,t){this.value=v;this.events.push(['target',v,t]);},setValueAtTime(v,t){this.value=v;this.events.push(['set',v,t]);},linearRampToValueAtTime(v,t){this.value=v;this.events.push(['ramp',v,t]);},cancelScheduledValues(){}};}
  function node(kind){const obj={kind,connect(to){edges.push([this,to]);return to;},disconnect(to){for(let i=edges.length-1;i>=0;i--)if(edges[i][0]===this&&(to===undefined||edges[i][1]===to))edges.splice(i,1);},start(...args){this.started=args;},stop(...args){this.stopped=args;},gain:param(),playbackRate:param(),frequency:param(),detune:param(),Q:param(),delayTime:param(),threshold:param(),knee:param(),ratio:param(),stream:{getTracks:()=>[]}};n.push(obj);return obj;}
  const context={currentTime:0,sampleRate:48000,state:'running',
    createBuffer(channels,length,sampleRate){const samples=Array.from({length:channels},()=>new Float32Array(length));return {length,sampleRate,numberOfChannels:channels,duration:length/sampleRate,getChannelData:i=>samples[i]};},
    createMediaStreamSource(stream){captured.push(stream);return node('capture');}};
  for(const type of ['Gain','BiquadFilter','Delay','Oscillator','DynamicsCompressor','Analyser','MediaStreamDestination','BufferSource'])context['create'+type]=()=>node(type);
  return {context,n,captured,edges};
}
const settings={wave:'triangle',filter:'lowpass',effect:'delay',resonance:.7,feedback:.25,wet:.4,volume:.3,attack:.02,decay:.1,sustain:.6,release:.2};
test('synth graph never creates a capture source, even if tab session is accidentally supplied',()=>{
  const h=harness(),tab={mode:'tab',stream:{secret:'tab samples'}};
  const graph=new PadGraph(h.context,'synth',tab);
  const note=padNote(.4,{tonic:7,mode:'major'});
  graph.settings(settings,.4,.6);graph.press(note,settings);graph.release(settings);
  assert.deepEqual(h.captured,[]);
  assert.equal(h.edges.some(([a,b])=>a===graph.analyser&&b===graph.destination),true);
  assert.equal(h.edges.some(([a,b])=>a===graph.master&&b===graph.outputBus),true);
  graph.dispose();
});
test('microphone mode rejects a tab session before constructing any audio nodes',()=>{
  const h=harness();assert.throws(()=>new PadGraph(h.context,'microphone',{mode:'tab',stream:{}}),/Only microphone/);
  assert.equal(h.n.length,0);assert.equal(h.captured.length,0);
});
test('explicit microphone route is gated, filtered, limited and recordable',()=>{
  const h=harness(),stream={};const graph=new PadGraph(h.context,'microphone',{mode:'microphone',stream});
  assert.deepEqual(h.captured,[stream]);assert.equal(graph.micGate.gain.value,0);
  assert.ok(h.edges.some(([a,b])=>a===graph.mic&&b===graph.micGate));
  assert.ok(h.edges.some(([a,b])=>a===graph.micGate&&b===graph.bus));
  assert.ok(h.edges.some(([a,b])=>a===graph.bus&&b===graph.filter));
  graph.press(null,settings);assert.equal(graph.micGate.gain.value,1);
  graph.release(settings);assert.equal(graph.micGate.gain.value,0);
  graph.dispose();
});
test('key-constrained pitch positions span three octaves without copying a melody',()=>{
  for(const mode of ['major','minor']){
    const key={tonic:9,mode};const valid=mode==='major'?[0,2,4,5,7,9,11]:[0,2,3,5,7,8,10];
    for(let i=0;i<=21;i++){const n=padNote(i/21,key);assert.ok(valid.includes((n.midi-9)%12));}
    assert.equal(padNote(1,key).midi-padNote(0,key).midi,36);
  }
  assert.equal(padNote(0,{tonic:9,mode:'major'},4).frequency,440);
  assert.equal(cutoff(0),80);assert.equal(cutoff(1),12000);
});
test('WAV contains valid 16-bit stereo PCM and preserves signed samples',()=>{
  const wav=encodeWav([Int16Array.from([-32768,32767,0,123]),Int16Array.from([100,-100])],48000);
  const b=Buffer.from(wav);assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,12),'WAVE');
  assert.equal(b.readUInt16LE(22),2);assert.equal(b.readUInt32LE(24),48000);
  assert.equal(b.readUInt16LE(34),16);assert.equal(b.readUInt32LE(40),12);
  assert.equal(b.readInt16LE(44),-32768);assert.equal(b.readInt16LE(46),32767);assert.equal(b.length,56);
});
test('worklet interleaves stereo PCM, enforces duration cap and emits no audio',()=>{
  let Processor;const messages=[];
  class Base{constructor(){this.port={postMessage(d){messages.push(d);}};}}
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/kaoss-recorder-worklet.js'),'utf8'),{
    AudioWorkletProcessor:Base,registerProcessor(name,p){Processor=p;},Int16Array,Math,currentFrame:0});
  const p=new Processor({processorOptions:{maxFrames:2}});
  assert.equal(p.process([[Float32Array.from([1,-1,0]),Float32Array.from([.5,-.5,0])]]),false);
  assert.deepEqual(Array.from(new Int16Array(messages[0].samples)),[32767,16384,-32768,-16384]);
  assert.equal(messages[1].type,'done');assert.equal(p.process([[]]),false);
});
test('recorder branches only from limited pad analyser and WAV survives stopping',async()=>{
  const h=harness();const graph=new PadGraph(h.context,'synth');
  h.context.audioWorklet={async addModule(){}};
  const connections=[];
  class Worklet{
    constructor(){this.port={postMessage:()=>{this.port.onmessage({data:{type:'done'}});},close(){}};}
    connect(n){connections.push(n);}disconnect(){}
  }
  const r=new Recorder(graph,{AudioWorkletNode:Worklet,setTimeout,clearTimeout},'local-worklet.js');
  assert.equal(await r.start(()=>{},()=>{}),true);
  assert.ok(h.edges.some(([a,b])=>a===graph.analyser&&b===r.node));assert.deepEqual(connections,[graph.destination]);
  r.node.port.onmessage({data:{type:'pcm',samples:Int16Array.from([3,-3]).buffer}});
  const blob=await r.stop();assert.equal(blob.type,'audio/wav');assert.equal(blob.size,48);
  assert.deepEqual(h.captured,[]);
});

test('pad UI enables synth without input permission; tab key-follow is input only and recording stays separate',async()=>{
  const {Pad}=require('../assets/kaoss-pad.js');
  const h=harness();
  function el(value=''){return {value,checked:false,disabled:false,textContent:'',dataset:{},attributes:{},style:{setProperty(name,value){this[name]=value;}},events:{},addEventListener(n,f){this.events[n]=f;},setAttribute(n,v){this.attributes[n]=v;},setPointerCapture(){},getBoundingClientRect(){return {left:0,top:0,width:100,height:100};}};}
  const values={'pitch-amount':'0','pitch-decay':'.15','path-beats':'4','path-motion':'trace','env-a-shape':'flat','env-a-rate':'2','env-b-shape':'triangle','env-b-rate':'2','env-mix':'0','fm-wave':'sine','fm-ratio':'2','fm-index':'2','fm-high':'0','fm-low':'100','fm-trim':'6','arp-steps':'0','arp-pattern':'triad','metronome-volume':'40','loop-rate':'1','loop-seek':'0','grid-bpm':'120','grid-bars':'1','grid-division':'16','record-boundary':'grid','crusher-bits':'8','crusher-rate':'4','crusher-mix':'100',mode:'synth','manual-key':'0:major',wave:'sine',filter:'lowpass',effect:'none',resonance:'.7',feedback:'25',wet:'45',volume:'30',attack:'.04',decay:'.18',sustain:'65',release:'.3',octave:'3','arp-bpm':'120','arp-division':'8','arp-direction':'up','arp-octaves':'2','arp-gate':'75','loop-volume':'100'};
  const fields={};for(const name of ['pitch-amount','pitch-amount-value','pitch-decay','pitch-decay-value','adsr-curve','attack-value','decay-value','sustain-value','release-value','surface-pad','surface-graph','path-plot','path-line','path-close','path-points','path-edit-cursor','path-controls','path-play','path-undo','path-clear','path-beats','path-motion','path-count','path-help','env-a-shape','env-a-rate','env-a-rate-value','env-b-shape','env-b-rate','env-b-rate-value','env-mix','env-mix-value','fm-controls','fm-wave','fm-ratio','fm-ratio-value','fm-index','fm-index-value','fm-high','fm-high-value','fm-low','fm-low-value','fm-trim','fm-trim-value','arp-steps','arp-pattern','metronome','metronome-volume','metronome-volume-value','loop-rate','loop-rate-value','loop-reverse','loop-seek','loop-position-value','loop-restart','loop-fit','loop-tempo-value','record-phase','snap-record','record-boundary','quantise','grid-bpm','grid-bars','grid-duration','grid-division','note-grid','grid-source','grid-position','grid-bar','grid-target','grid-progress','grid-fill','align-overdub','overdub-quantise','crusher-toggle','crusher-bits','crusher-rate','crusher-mix','crusher-bits-value','crusher-rate-value','crusher-mix-value','crusher-status','manual-key','mode','enable','stop','follow','surface','cursor','pitch','key','status','audio','record','record-stop','download','timer','wave','filter','effect','resonance','feedback','wet','volume','attack','decay','sustain','release','octave','consent','arp','arp-bpm','arp-division','arp-direction','arp-octaves','arp-gate','loop-play','loop-stop','loop-fx','loop-volume','loop-only','loop-status','overdub','undo','latch'])fields[name]=el(values[name]);
  const svgGroup=fields['path-points'];
  svgGroup.children=[];svgGroup.replaceChildren=()=>{svgGroup.children=[];};svgGroup.append=node=>svgGroup.children.push(node);
  fields.surface.ownerDocument={createElementNS(namespace,tag){assert.equal(namespace,'http://www.w3.org/2000/svg');return {...el(),tag};}};
  const gridCells=Array.from({length:32},()=>el());
  fields['note-grid'].querySelectorAll=()=>gridCells;
  Object.assign(fields.audio,{play:async()=>{},pause(){},setSinkId:async()=>{}});
  fields["align-overdub"].checked=true;fields["overdub-quantise"].checked=true;
  const root={dataset:{},querySelector:s=>fields[s.slice(10,-1)]};
  let acquisitions=0,releases=0,shown;
  const sourceAnalyser={fftSize:8192,frequencyBinCount:4096,getFloatTimeDomainData(a){a.fill(0);}};
  const input={mode:'tab',async acquire(){acquisitions++;return {mode:'tab',stream:{},analyser:sourceAnalyser,context:{sampleRate:48000}};},release(){releases++;}};
  function Context(){return Object.assign(h.context,{async close(){this.state='closed';},audioWorklet:{async addModule(){}},async decodeAudioData(data){return h.context.createBuffer(2,(data.byteLength-44)/4,48000);}});}
  class Worklet{
    constructor(c,n,o){this.name=n;this.options=o;this.messages=[];this.port={postMessage:d=>{this.messages.push(d);if(d.type==='stop')this.port.onmessage({data:{type:'done'}});},close(){}};this.parameters=new Map(['bits','reduction'].map(k=>[k,{value:0,setValueAtTime(v){this.value=v;}}]));}
    connect(){}disconnect(){}
  }
  const env={AudioContext:Context,AudioWorkletNode:Worklet,location:{href:'http://localhost/acoustic-cabinet/'},setTimeout,clearTimeout,setInterval,clearInterval,AudioToysAnalysis:require('../assets/audio-toys-analysis.js'),performance:{now:()=>0},requestAnimationFrame:()=>1,cancelAnimationFrame(){},addEventListener(){}};
  const pad=new Pad(root,input,{...env,setInterval(fn,ms){const id=setInterval(fn,ms);id.unref();return id;}},{sink:'',subscribeOutput(){}},{showPad:s=>shown=s,clearPad(){}});
  // Graph can be plotted before the audio context is enabled. Clicks add
  // in sequence; dragging a nearby point edits rather than duplicating it.
  fields['surface-graph'].events.click();
  assert.equal(root.dataset.padSurfaceMode,'graph');assert.equal(fields['path-controls'].hidden,false);
  const plot=(type,x,y,altKey=false)=>fields.surface.events[type]({pointerId:3,clientX:x,clientY:y,button:0,isPrimary:true,altKey,preventDefault(){}});
  plot('pointerdown',10,10);plot('pointerup',10,10);
  plot('pointerdown',90,90);plot('pointerup',90,90);
  assert.equal(pad.pathPoints.length,2);assert.equal(fields['path-count'].textContent,'2 points');
  assert.equal(fields['path-play'].disabled,true);
  plot('pointerdown',10,10);plot('pointermove',20,20);plot('pointerup',20,20);
  assert.deepEqual(pad.pathPoints.map(p=>[p.x,Number(p.y.toFixed(2))]),[[.2,.8],[.9,.1]]);
  assert.equal(fields['path-line'].attributes.d,'M20.00,20.00 L90.00,90.00');
  assert.equal(fields['path-close'].attributes.visibility,'visible');
  // Alt-drag bends the tangent while keeping the anchor in place.
  plot('pointerdown',20,20,true);plot('pointermove',25,40,true);plot('pointerup',25,40,true);
  const anchor=pad.pathPoints[0];
  assert.equal(anchor.x,.2);assert.equal(anchor.y,.8);
  assert.ok(Math.abs(anchor.handle.x-.05)<1e-9);assert.ok(Math.abs(anchor.handle.y+.2)<1e-9);
  assert.equal(fields['path-line'].attributes.d,'M20.00,20.00 C25.00,40.00 66.67,66.67 90.00,90.00');
  assert.match(fields['path-close'].attributes.d,/ C/);
  assert.equal(svgGroup.children.filter(n=>n.attributes.class==='path-handle').length,2);
  assert.equal(svgGroup.children.filter(n=>n.attributes.class==='path-handle-line').length,2);
  // The visible control tips are draggable, and ordinary anchor dragging
  // preserves the tangent rather than deleting it.
  plot('pointerdown',25,40);plot('pointermove',35,35);plot('pointerup',35,35);
  assert.ok(Math.abs(anchor.handle.x-.15)<1e-9);assert.ok(Math.abs(anchor.handle.y+.15)<1e-9);
  const oldHandle={...anchor.handle};
  plot('pointerdown',20,20);plot('pointermove',30,25);plot('pointerup',30,25);
  assert.equal(anchor.x,.3);assert.equal(anchor.y,.75);assert.deepEqual(anchor.handle,oldHandle);
  plot('pointerdown',30,25);plot('pointermove',20,20);plot('pointerup',20,20);
  assert.deepEqual(anchor.handle,oldHandle);
  // Alt-click restores the corner; then create a curve for the playback test.
  plot('pointerdown',20,20,true);plot('pointerup',20,20,true);
  assert.equal(anchor.handle,undefined);assert.equal(fields['path-line'].attributes.d,'M20.00,20.00 L90.00,90.00');
  plot('pointerdown',20,20,true);plot('pointermove',20,50,true);plot('pointerup',20,50,true);
  assert.equal(anchor.x,.2);assert.equal(anchor.y,.8);assert.ok(Math.abs(anchor.handle.y+.3)<1e-9);
  await pad.start();
  assert.equal(fields['path-play'].disabled,false);
  fields['path-play'].events.click();
  assert.equal(root.dataset.padPathPlaying,'true');assert.equal(pad.held,true);
  assert.equal(svgGroup.children.filter(n=>n.attributes.class==='path-handle').length,2);
  assert.equal(fields['path-undo'].disabled,false);assert.equal(fields['path-clear'].disabled,false);assert.equal(pad.x,.2);
  pad.context.currentTime=.5;pad.tickPath();
  const curvePoint=require('../assets/kaoss-pad.js').pathPosition(pad.pathPoints,.25);
  assert.ok(Math.abs(pad.x-curvePoint.x)<1e-7);assert.ok(Math.abs(pad.y-curvePoint.y)<1e-7);
  assert.ok(Math.abs(pad.x-.55)>.01,'Trace follows the cubic rather than a straight chord');
  // Live editing must not seize the moving audio playhead, cancel the note,
  // restart the timer or reset the cycle phase.
  const runningTimer=pad.pathTimer,liveVoice=pad.graph.voice,phase=pad.pathPhase;
  const playhead=[pad.x,pad.y];
  plot('pointerdown',20,20,true);plot('pointermove',30,50,true);plot('pointerup',30,50,true);
  assert.ok(Math.abs(anchor.handle.x-.1)<1e-9);
  assert.deepEqual([pad.x,pad.y],playhead);
  assert.equal(pad.pathPhase,phase);assert.equal(pad.pathTimer,runningTimer);assert.equal(pad.graph.voice,liveVoice);
  pad.context.currentTime=.6;pad.tickPath();
  const editedPoint=require('../assets/kaoss-pad.js').pathPosition(pad.pathPoints,.3);
  assert.ok(Math.abs(pad.x-editedPoint.x)<1e-7);assert.ok(Math.abs(pad.y-editedPoint.y)<1e-7);
  const nextPlayhead=[pad.x,pad.y],nextPhase=pad.pathPhase;
  plot('pointerdown',20,20);plot('pointermove',25,20);plot('pointerup',25,20);
  assert.equal(anchor.x,.25);assert.deepEqual([pad.x,pad.y],nextPlayhead);
  plot('pointerdown',25,20);plot('pointermove',20,20);plot('pointerup',20,20);
  assert.equal(anchor.x,.2);
  plot('pointerdown',50,90);plot('pointerup',50,90);
  assert.equal(pad.pathPoints.length,3);assert.equal(pad.pathPhase,nextPhase);
  assert.equal(fields['path-count'].textContent,'3 points · looping');
  fields['path-undo'].events.click();assert.equal(pad.pathPoints.length,2);
  fields.surface.events.keydown({key:'ArrowRight',preventDefault(){}});
  assert.equal(fields['path-edit-cursor'].attributes.visibility,'visible');
  assert.deepEqual([pad.x,pad.y],nextPlayhead);
  fields.surface.events.keydown({key:'Enter',preventDefault(){}});
  assert.equal(pad.pathPoints.length,3);assert.ok(Math.abs(pad.pathPoints[2].x-.55)<1e-9);
  fields.surface.events.keydown({key:'Delete',preventDefault(){}});assert.equal(pad.pathPoints.length,2);
  // Re-select point one so subsequent keyboard curve checks retain their target.
  plot('pointerdown',20,20);plot('pointerup',20,20);
  assert.equal(fields['path-edit-cursor'].attributes.visibility,'hidden');
  assert.equal(pad.pathTimer,runningTimer);assert.equal(pad.pathPhase,nextPhase);assert.equal(pad.graph.voice,liveVoice);
  const tracedVoice=pad.graph.voice;fields['path-motion'].value='step';
  pad.context.currentTime=1.01;pad.tickPath();assert.equal(pad.pathIndex,1);assert.equal(pad.x,.9);
  assert.notEqual(pad.graph.voice,tracedVoice,'Stepped playback retriggers the voice');
  pad.context.currentTime=2.01;pad.tickPath();assert.equal(pad.pathIndex,0);assert.equal(pad.x,.2);
  fields['path-play'].events.click();assert.equal(pad.pathTimer,null);assert.equal(pad.held,false);assert.equal(fields['path-undo'].disabled,false);
  // Quantised paths start from the exact scheduled note onset.
  fields.quantise.checked=true;fields.quantise.events.change();
  pad.context.currentTime=.05;fields['path-motion'].value='trace';fields['path-play'].events.click();
  assert.ok(Math.abs(pad.pathLastTime-.125)<1e-7);assert.equal(pad.graph.voice.when,pad.pathLastTime);
  pad.context.currentTime=.07;pad.tickPath();assert.equal(pad.x,.2);
  fields['surface-pad'].events.click();assert.equal(pad.pathTimer,null);assert.equal(pad.pathPoints.length,2);
  assert.equal(fields['path-controls'].hidden,true);assert.equal(pad.latched,false);assert.equal(pad.held,false);
  fields.quantise.checked=false;fields.quantise.events.change();
  pad.context.currentTime=0;pad.updateNoteGrid();
  fields['surface-graph'].events.click();
  assert.ok(pad.pathPoints[0].handle,'Curvature survives switching modes');
  fields.surface.events.keydown({key:'ArrowRight',altKey:true,preventDefault(){}});
  assert.ok(pad.pathPoints[0].handle.x>.04,'Alt-arrow adjusts the selected tangent');
  fields.surface.events.keydown({key:'Delete',altKey:true,preventDefault(){}});
  assert.equal(pad.pathPoints[0].handle,undefined);
  fields['path-undo'].events.click();assert.equal(pad.pathPoints.length,1);
  fields.surface.events.keydown({key:'Enter',preventDefault(){}});assert.equal(pad.pathPoints.length,2);
  fields['path-play'].events.click();
  assert.equal(pad.pathPlaying,true);
  fields['path-undo'].events.click();assert.equal(pad.pathPoints.length,1);assert.equal(pad.pathPlaying,true);
  assert.equal(fields['path-count'].textContent,'1 point · holding');
  pad.context.currentTime=.75;pad.tickPath();assert.equal(pad.x,pad.pathPoints[0].x);
  fields['path-clear'].events.click();assert.equal(fields['path-count'].textContent,'0 points');
  assert.equal(pad.pathPlaying,false);assert.equal(pad.pathTimer,null);assert.equal(pad.held,false);
  pad.context.currentTime=0;pad.updateNoteGrid();
  fields['surface-pad'].events.click();
  assert.equal(acquisitions,0);assert.equal(pad.active,true);assert.equal(root.dataset.padActive,'true');
  assert.equal(shown.analyser,pad.graph.analyser);
  assert.equal(fields['grid-source'].textContent,'Session · 120 BPM');
  assert.equal(gridCells.filter(cell=>!cell.hidden).length,16);
  assert.equal(gridCells[0].dataset.active,'true');
  assert.equal(pad.noteGridFrame,1);
  fields['grid-division'].value='32';fields['grid-division'].events.change();
  assert.equal(gridCells.filter(cell=>!cell.hidden).length,32);
  pad.context.currentTime=.07;pad.updateNoteGrid();
  assert.equal(gridCells[1].dataset.active,'true');
  assert.equal(fields['grid-position'].textContent,'Beat 1 · 2/32');
  fields['grid-division'].value='4';fields['grid-division'].events.change();
  pad.context.currentTime=.6;pad.updateNoteGrid();
  assert.equal(gridCells.filter(cell=>!cell.hidden).length,4);
  assert.equal(gridCells[8].dataset.active,'true');
  assert.equal(gridCells[1].dataset.active,'false');
  assert.equal(fields['grid-position'].textContent,'Beat 2 · 2/4');
  fields['grid-division'].value='16';pad.context.currentTime=0;fields['grid-division'].events.change();
  assert.equal(fields['fm-controls'].hidden,true);
  const beforeCurve=fields['adsr-curve'].attributes.d;fields.attack.value='.20';fields.attack.events.input();
  assert.notEqual(fields['adsr-curve'].attributes.d,beforeCurve);assert.equal(fields['attack-value'].textContent,'0.2 s');
  fields.attack.value='.04';fields.attack.events.input();
  fields['pitch-amount'].value='12';fields['pitch-amount'].events.input();
  fields['pitch-decay'].value='.3';fields['pitch-decay'].events.input();
  assert.equal(fields['pitch-amount-value'].textContent,'+12 st');assert.equal(fields['pitch-decay-value'].textContent,'0.3 s');
  pad.trigger();assert.deepEqual(pad.graph.voice.osc.detune.events,[['set',1200,0],['ramp',0,.3]]);
  pad.releaseNote();fields['pitch-amount'].value='0';fields['pitch-amount'].events.input();
  assert.equal(fields['arp-steps'].disabled,true);
  assert.equal(fields['env-a-rate'].disabled,true);
  assert.equal(fields['env-mix-value'].textContent,'100% A / 0% B');
  fields['env-a-shape'].value='square';fields['env-a-shape'].events.input();
  fields['env-mix'].value='50';fields['env-mix'].events.input();
  assert.equal(fields['env-a-rate'].disabled,false);assert.equal(fields['env-mix-value'].textContent,'50% A / 50% B');
  assert.equal(pad.graph.envelopeLfos[0].depth.gain.value,.25);assert.equal(pad.graph.envelopeLfos[1].depth.gain.value,.25);
  fields['env-a-shape'].value='flat';fields['env-a-shape'].events.input();fields['env-mix'].value='0';fields['env-mix'].events.input();
  fields.wave.value='fm';fields.wave.events.input();assert.equal(fields['fm-controls'].hidden,false);
  fields['fm-ratio'].value='3';fields['fm-ratio'].events.input();assert.equal(fields['fm-ratio-value'].textContent,'3.00×');
  pad.trigger();assert.equal(pad.graph.voice.wave,'fm');assert.equal(pad.graph.voice.modulator.frequency.value,pad.graph.voice.osc.frequency.value*3);
  assert.equal(pad.graph.voice.fmGain.gain.value,Math.pow(10,6/20));
  fields['fm-trim'].value='9';fields['fm-trim'].events.input();assert.equal(fields['fm-trim-value'].textContent,'+9 dB');
  assert.equal(pad.graph.voice.fmGain.gain.value,Math.pow(10,9/20));
  fields.wave.value='pink-noise';fields.wave.events.input();assert.equal(fields.pitch.textContent,'Pink noise');
  assert.equal(fields['fm-controls'].hidden,true);assert.equal(fields.octave.disabled,true);assert.equal(pad.graph.voice.wave,'pink-noise');assert.equal(fields['pitch-amount'].disabled,true);assert.equal(fields['pitch-decay'].disabled,true);
  pad.releaseNote();fields.wave.value='sine';fields.wave.events.input();
  fields.arp.checked=true;fields.arp.events.change();assert.equal(fields['arp-steps'].disabled,false);
  fields['arp-pattern'].value='scale';fields['arp-pattern'].events.change();
  fields['arp-steps'].value='4';fields['arp-steps'].events.change();assert.equal(pad.arpSettings().steps,4);assert.equal(pad.arpSettings().pattern,'scale');
  fields.arp.checked=false;fields.arp.events.change();fields['arp-steps'].value='0';fields['arp-pattern'].value='triad';
  fields.metronome.checked=true;fields.metronome.events.change();assert.ok(pad.metronome&&pad.metronome.timer!==null);
  fields['metronome-volume'].value='25';fields['metronome-volume'].events.input();
  assert.equal(fields['metronome-volume-value'].textContent,'25%');assert.equal(pad.graph.metronomeBus.gain.value,.0325);
  fields.metronome.checked=false;fields.metronome.events.change();assert.equal(pad.metronome,null);assert.equal(pad.graph.metronomeBus.gain.value,0);
  assert.equal(fields['crusher-toggle'].disabled,false);
  await fields['crusher-toggle'].events.click();
  assert.equal(root.dataset.crusherActive,'true');assert.equal(pad.graph.crusherWet.gain.value,1);
  assert.match(fields['crusher-status'].textContent,/pad output only/);
  fields['loop-fx'].checked=true;fields['loop-fx'].events.change();
  assert.match(fields['crusher-status'].textContent,/processed loop/);
  fields['loop-fx'].checked=false;fields['loop-fx'].events.change();
  assert.match(fields['crusher-status'].textContent,/pad output only/);
  fields['crusher-mix'].value='25';fields['crusher-mix'].events.input();
  assert.equal(pad.graph.crusherWet.gain.value,.25);assert.equal(pad.graph.crusherDry.gain.value,.75);
  fields['crusher-bits'].value='4';fields['crusher-bits'].events.input();
  assert.equal(pad.graph.crusherNode.parameters.get('bits').value,4);
  await fields['crusher-toggle'].events.click();
  assert.equal(root.dataset.crusherActive,'false');assert.equal(pad.graph.crusherDry.gain.value,1);
  pad.trigger();assert.equal(root.dataset.padPlaying,'true');assert.ok(pad.graph.voice);
  pad.releaseNote();assert.equal(root.dataset.padPlaying,'false');
  // The first click is momentary; the second click latches before release.
  const gesture=(type,at,x=50,y=50,pointerType='mouse')=>fields.surface.events[type]({pointerId:1,clientX:x,clientY:y,timeStamp:at,pointerType,button:0,isPrimary:true,preventDefault(){}});
  const tap=(at,x=50,y=50,pointerType='mouse')=>{gesture('pointerdown',at,x,y,pointerType);gesture('pointerup',at+30,x,y,pointerType);};
  tap(100);assert.equal(pad.held,false);tap(220);assert.equal(pad.latched,true);assert.equal(pad.held,true);
  assert.equal(fields.latch.textContent,'Latch on');assert.equal(root.dataset.padLatched,'true');
  // A browser's native double-click must not toggle a second time.
  fields.surface.events.dblclick({timeStamp:251,preventDefault(){}});assert.equal(pad.latched,true);
  const voice=pad.graph.voice;gesture('pointerdown',1000);gesture('pointermove',1030,80,70);gesture('pointerup',1060,80,70);
  assert.equal(pad.latched,true);assert.equal(pad.graph.voice,voice);assert.equal(pad.x,.8);
  fields.surface.events.blur();assert.equal(pad.latched,true);
  tap(1500,80,70);tap(1680,80,70);assert.equal(pad.latched,false);assert.equal(pad.held,false);
  assert.equal(root.dataset.padLatched,'false');assert.equal(pad.graph.voice,null);
  // Touch uses the same gesture logic without relying on native dblclick.
  tap(2200,30,40,'touch');tap(2390,30,40,'touch');assert.equal(pad.latched,true);
  fields.arp.checked=true;fields.arp.events.change();assert.ok(pad.arpeggiator);assert.equal(pad.held,true);
  fields.latch.events.click();assert.equal(pad.latched,false);assert.equal(pad.arpeggiator.timer,null);
  fields.arp.checked=false;fields.arp.events.change();
  // A drag followed by a single click must not activate the latch.
  gesture('pointerdown',3000);gesture('pointermove',3020,90,90);gesture('pointerup',3050,90,90);tap(3100,90,90);
  assert.equal(pad.latched,false);
  fields.latch.events.click();assert.equal(pad.latched,true);pad.releaseNote();assert.equal(pad.latched,false);
  await pad.startFollow();assert.equal(acquisitions,1);assert.equal(pad.followSession.analyser,sourceAnalyser);
  fields['manual-key'].value='9:minor';fields['manual-key'].events.change();
  assert.equal(pad.following,false);assert.equal(pad.keyValue.tonic,9);assert.equal(pad.keyValue.mode,'minor');
  assert.equal(fields.key.textContent,'A minor');
  pad.x=0;assert.equal(pad.note().midi%12,9);
  fields.wave.value='noise';fields.wave.events.input();assert.equal(fields.pitch.textContent,'White noise');
  assert.equal(fields.octave.disabled,true);pad.trigger();assert.equal(pad.graph.voice.osc.kind,'BufferSource');
  fields.wave.value='sine';fields.wave.events.input();assert.equal(pad.graph.voice.osc.kind,'Oscillator');assert.equal(pad.held,true);
  pad.releaseNote();assert.equal(fields.octave.disabled,false);
  assert.deepEqual(h.captured,[]);
  // Record, replay, add FX without notes, overdub and undo. The original
  // tab capture remains outside the playback/recording graph throughout.
  await pad.startRecording();
  const firstRecorder=pad.recorder;
  firstRecorder.node.port.onmessage({data:{type:'pcm',samples:new Int16Array(48000*2).buffer}});
  await pad.stopRecording();
  const firstTake=pad.blob;assert.ok(firstTake);assert.equal(pad.takeDuration,1);
  await pad.playLoop();assert.equal(pad.loopPlaying,true);assert.ok(pad.graph.loopSource.loop);
  pad.context.currentTime=.215;
  pad.updateNoteGrid();
  assert.equal(fields['grid-source'].textContent,'Loop · 240 BPM');
  assert.equal(fields['grid-bar'].textContent,'Loop · bar 1 / 1');
  assert.equal(gridCells[3].dataset.active,'true');
  assert.match(fields['grid-fill'].style.transform,/^scaleX\(0\.2/);

  pad.pauseLoop();assert.equal(pad.loopPaused,true);assert.ok(Math.abs(pad.loopOffset-.2)<1e-8);
  assert.equal(fields['grid-source'].textContent,'Session · 120 BPM');
  await pad.playLoop();assert.equal(pad.loopPaused,false);
  assert.ok(Math.abs(pad.graph.loopTransport.offset-.2)<1e-8);
  fields['loop-rate'].value='1.5';fields['loop-rate'].events.input();
  assert.equal(pad.graph.loopTransport.rate,1.5);assert.equal(pad.graph.loopSource.playbackRate.value,1.5);
  await pad.restartLoop();assert.equal(pad.graph.loopTransport.offset,0);
  fields['loop-seek'].value='500';fields['loop-seek'].events.change();assert.equal(pad.graph.loopTransport.offset,.5);
  fields['loop-reverse'].checked=true;await fields['loop-reverse'].events.change();
  assert.equal(pad.graph.loopTransport.buffer,pad.loopBuffer.reversed);
  fields['loop-reverse'].checked=false;await fields['loop-reverse'].events.change();
  assert.equal(pad.graph.loopTransport.buffer,pad.loopBuffer.buffer);
  fields['loop-fit'].events.click();assert.equal(pad.graph.loopTransport.rate,.5);
  fields['loop-rate'].value='1';fields['loop-rate'].events.input();
  await pad.restartLoop();
  fields['loop-fx'].checked=true;fields['loop-fx'].events.change();
  fields['loop-only'].checked=true;fields['loop-only'].events.change();pad.trigger();
  assert.equal(pad.graph.voice,null);assert.equal(root.dataset.loopOnly,'true');pad.releaseNote();
  const playingSource=pad.graph.loopSource;
  const nextBoundary=pad.graph.nextLoopBoundary(pad.context.currentTime+.10);
  await pad.startRecording('overdub');
  assert.equal(pad.blob,firstTake);assert.equal(pad.recorder.node.options.processorOptions.maxFrames,48000);
  assert.equal(pad.graph.loopSource,playingSource);
  assert.ok(Math.abs(pad.recorder.startFrame/48000-nextBoundary)<1/48000);
  assert.equal(pad.snapNotes(),true);
  const clock=pad.gridClock(),start=pad.noteStart();
  assert.ok(Math.abs((start-clock.origin)/clock.step-Math.round((start-clock.origin)/clock.step))<1e-7);
  pad.recorder.node.port.onmessage({data:{type:'pcm',samples:new Int16Array(48000*2).fill(100).buffer}});
  pad.recorder.node.port.onmessage({data:{type:'done'}});
  await pad.recordingStop;
  assert.equal(pad.loopPlaying,false);assert.notEqual(pad.blob,firstTake);assert.equal(pad.previousBlob,firstTake);
  pad.undoTake();assert.equal(pad.blob,firstTake);assert.equal(pad.previousBlob,null);
  fields['loop-rate'].value='.5';fields['loop-rate'].events.input();
  await pad.startRecording('overdub');assert.equal(pad.recorder.maxFrames,96000);
  await pad.stopRecording(false);assert.equal(pad.blob,firstTake);
  await pad.startRecording('overdub');const slowed=pad.recorder;
  slowed.node.port.onmessage({data:{type:'pcm',samples:new Int16Array(96000*2).buffer}});
  slowed.node.port.onmessage({data:{type:'done'}});await pad.recordingStop;
  assert.equal(pad.takeDuration,2);assert.equal(Number(fields['loop-rate'].value),1);
  pad.undoTake();assert.equal(pad.blob,firstTake);
  fields.quantise.checked=true;fields.quantise.events.change();
  await pad.startRecording();assert.equal(pad.recorder.maxFrames,96000);
  const armed=pad.recorder;
  assert.ok(armed.startFrame>0);assert.equal(pad.fixedRecording,true);
  armed.node.port.onmessage({data:{type:'pcm',samples:new Int16Array(96000*2).buffer}});
  armed.node.port.onmessage({data:{type:'done'}});
  await pad.recordingStop;
  assert.equal(pad.takeDuration,2);assert.equal(pad.fixedRecording,false);assert.equal(pad.previousBlob,firstTake);
  // Long fixed takes use the selected number of bars, not the former 8-bar cap.
  fields['grid-bars'].value='128';fields['grid-bars'].events.change();
  assert.equal(pad.tempoSettings().bars,128);assert.equal(fields['grid-duration'].textContent,'Take length: 04:16');
  await pad.startRecording();assert.equal(pad.recorder.maxFrames,256*48000);
  const beforeLongTime=pad.context.currentTime;
  pad.context.currentTime=pad.recordStart+14.3;pad.updateNoteGrid();
  assert.equal(fields['grid-bar'].textContent,'Take · bar 8 / 128');
  assert.equal(fields['grid-progress'].style['--grid-segments'],32);
  pad.context.currentTime=beforeLongTime;
  await pad.stopRecording(false);assert.equal(pad.takeDuration,2);
  // At slower tempi, reject over-limit takes without affecting the snap mode.
  fields['grid-bpm'].value='40';fields['grid-bpm'].events.change();
  assert.equal(fields.record.disabled,true);assert.match(fields['grid-duration'].textContent,/exceeds five-minute limit/);
  await pad.startRecording();assert.equal(pad.recorder,null);assert.match(fields.status.textContent,/selected bar count exceeds/);
  fields['snap-record'].checked=true;fields['snap-record'].events.change();
  assert.equal(fields.record.disabled,false);assert.equal(fields['grid-duration'].hidden,true);
  fields['snap-record'].checked=false;fields['grid-bpm'].value='120';fields['grid-bars'].value='1';fields['grid-bars'].events.change();
  // Snap start/stop overrides fixed bars, but leaves note quantisation intact.
  fields['snap-record'].checked=true;fields['snap-record'].events.change();
  assert.equal(fields['record-boundary'].disabled,false);
  fields['record-boundary'].value='grid';assert.equal(pad.recordClock().step,.125);
  fields['record-boundary'].value='bar';assert.equal(pad.recordClock().step,2);
  fields['record-boundary'].value='beat';assert.equal(pad.recordClock().step,.5);
  pad.context.currentTime=2.1;
  const expectedStart=pad.recordClock();
  await pad.startRecording();const snapped=pad.recorder;
  assert.equal(pad.snapRecording,true);assert.equal(pad.fixedRecording,false);
  assert.equal(snapped.maxFrames,48000*300);assert.equal(pad.snapNotes(),true);
  assert.equal(fields['record-boundary'].disabled,true);
  assert.equal(fields['record-stop'].textContent,'Cancel armed recording');
  assert.ok(pad.recordStart>2.1);
  assert.equal(fields['grid-target'].textContent,'Start queued');
  assert.equal(gridCells[0].dataset.target,'true');

  assert.ok(Math.abs((pad.recordStart-expectedStart.origin)/.5-Math.round((pad.recordStart-expectedStart.origin)/.5))<1e-4);
  pad.context.currentTime=pad.recordStart+.63;pad.updateTransport();
  assert.equal(fields['record-stop'].textContent,'■ Stop on grid');
  fields['record-stop'].events.click();
  assert.equal(pad.recorder,snapped);
  assert.equal(fields['grid-target'].textContent,'Stop queued');
  assert.equal(gridCells[16].dataset.target,'true');
  assert.equal(gridCells[0].dataset.target,'false');

  assert.equal(snapped.stopFrame-snapped.startFrame,48000);
  assert.deepEqual(snapped.node.messages, [{type:'stop-at',frame:snapped.stopFrame}]);
  assert.equal(fields['record-stop'].disabled,true);assert.match(fields['record-phase'].textContent,/Stopping in/);
  // Late worklet delivery is trimmed to the precise scheduled boundary.
  snapped.node.port.onmessage({data:{type:'pcm',samples:new Int16Array(48005*2).buffer}});
  snapped.node.port.onmessage({data:{type:'done'}});await pad.recordingStop;
  assert.equal(pad.takeDuration,1);assert.equal(pad.blob.size,44+48000*4);
  assert.equal(pad.takeBeats,2);assert.equal(fields['loop-tempo-value'].textContent,'120.0 BPM');
  await pad.playLoop();assert.ok(Math.abs(pad.gridClock().bar-2)<1e-8);pad.stopLoop();
  const snappedTake=pad.blob;
  // Stop before the armed start cancels without replacing the saved take.
  fields.quantise.checked=false;fields['record-boundary'].value='bar';
  pad.context.currentTime+=.03;await pad.startRecording();
  assert.equal(pad.snapRecording,true);assert.equal(pad.snapNotes(),false);
  await fields['record-stop'].events.click();assert.equal(pad.blob,snappedTake);
  assert.equal(pad.recordStopAt,null);assert.equal(pad.snapRecording,false);
  assert.deepEqual(h.captured,[]);
  await pad.shutdown();assert.equal(pad.active,false);assert.equal(pad.graph,null);assert.ok(releases>0);
  assert.equal(pad.noteGridFrame,null);assert.equal(fields['grid-position'].textContent,'Waiting');
  assert.ok(gridCells.every(cell=>cell.dataset.active!=='true'&&cell.dataset.target!=='true'));

  fields.mode.value='microphone';await pad.start();assert.match(fields.status.textContent,/Select Microphone/);assert.equal(h.captured.length,0);
});

test('arpeggiator builds diatonic triads across octaves and supports reverse and bounce patterns',()=>{
  const {arpNote,arpInterval}=require('../assets/kaoss-pad.js');
  const key={tonic:0,mode:'major'},base=padNote(0,key,4);
  const pattern=(direction,octaves,length)=>Array.from({length},(_,i)=>arpNote(base,key,i,octaves,direction).midi);
  assert.deepEqual(pattern('up',2,6),[60,64,67,72,76,79]);
  assert.deepEqual(pattern('down',1,3),[67,64,60]);
  assert.deepEqual(pattern('updown',1,6),[60,64,67,64,60,64]);
  const minor={tonic:9,mode:'minor'},a=padNote(0,minor,3);
  assert.deepEqual(Array.from({length:3},(_,i)=>arpNote(a,minor,i,1,'up').midi),[57,60,64]);
  assert.equal(arpInterval(120,8),.25);assert.equal(arpInterval(120,16),.125);
});
test('audio-clock arp schedules future notes and stops its timer and all queued notes',()=>{
  const {Arpeggiator}=require('../assets/kaoss-pad.js');
  const scheduled=[];let callback,cleared=false,stops=0;
  const graph={context:{currentTime:1},playArpNote(n,s,t,d){scheduled.push({n,t,d});},stopArp(){stops++;}};
  const clock={setInterval(fn){callback=fn;return 7;},clearInterval(id){assert.equal(id,7);cleared=true;}};
  const arp=new Arpeggiator(graph,clock,()=>({base:padNote(0,null,3),key:null,settings,arp:{bpm:120,division:8,gate:.8,octaves:1,direction:'up'}}));
  arp.start();assert.equal(scheduled.length,1);assert.ok(scheduled[0].t>1);
  graph.context.currentTime=1.2;callback();assert.equal(scheduled.length,2);
  assert.ok(Math.abs(scheduled[1].t-scheduled[0].t-.25)<1e-9);assert.equal(scheduled[0].d,.2);
  arp.stop();assert.equal(cleared,true);assert.ok(stops>=2);
});
test('loop buffer is internal, repeats and can bypass pad volume or route through separate FX rack',()=>{
  const h=harness(),g=new PadGraph(h.context,'synth'),buf={duration:1,length:48000};
  g.setLoopControls(false,1);g.playLoop(buf,.5);
  const first=g.loopSource;assert.equal(first.buffer,buf);assert.equal(first.loop,true);
  assert.ok(h.edges.some(([a,b])=>a===first&&b===g.loopRack.input));
  assert.ok(h.edges.some(([a,b])=>a===g.loopRack.input&&b===g.loopRack.output));
  assert.ok(h.edges.some(([a,b])=>a===g.loopRack.output&&b===g.limiter));
  assert.ok(!h.edges.some(([a,b])=>a===g.loopRack.output&&b===g.outputBus));
  g.setLoopControls(true,.75);
  assert.ok(h.edges.some(([a,b])=>a===g.loopRack.output&&b===g.outputBus));
  assert.ok(!h.edges.some(([a,b])=>a===g.loopRack.output&&b===g.limiter));
  assert.ok(h.edges.some(([a,b])=>a===g.loopRack.input&&b===g.loopRack.filter));
  assert.equal(g.loopRack.fxReturn.gain.value,1);assert.equal(g.loopRack.input.gain.value,.75);
  g.playLoop(buf,1);assert.notEqual(g.loopSource,first);
  g.stopLoop();assert.equal(g.loopSource,null);assert.equal(g.loopRack.output.gain.value,0);
  assert.deepEqual(h.captured,[]);g.dispose();
});
test('overdub worklet waits for scheduled audio frame and captures precisely one requested cycle',()=>{
  let Processor;const messages=[];
  class Base{constructor(){this.port={postMessage(d){messages.push(d);}};}}
  const sandbox={AudioWorkletProcessor:Base,registerProcessor(n,p){Processor=p;},Int16Array,Math,currentFrame:100};
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/kaoss-recorder-worklet.js'),'utf8'),sandbox);
  const p=new Processor({processorOptions:{maxFrames:3,startFrame:102}});
  assert.equal(p.process([[Float32Array.from([0,0,.5,.5])]]),true);
  sandbox.currentFrame=104;
  assert.equal(p.process([[Float32Array.from([1,1,1,1])]]),false);
  assert.equal(messages[0].samples.byteLength,12);
  assert.deepEqual(Array.from(new Int16Array(messages[0].samples)),[16384,16384,16384,16384,32767,32767]);
});
test('overdub recorder schedules the loop and recorder on the same audio frame',async()=>{
  const h=harness(),graph=new PadGraph(h.context,'synth');h.context.currentTime=3;
  h.context.audioWorklet={async addModule(){}};
  let opts,scheduled;
  class Worklet{constructor(c,n,o){opts=o;this.port={postMessage:()=>this.port.onmessage({data:{type:'done'}}),close(){}};}connect(){}disconnect(){}}
  const r=new Recorder(graph,{AudioWorkletNode:Worklet,setTimeout,clearTimeout},'local-worklet.js');
  await r.start(()=>{},()=>{},{frames:48000,schedule:t=>{scheduled=t;graph.playLoop({length:48000},t);}});
  assert.equal(opts.processorOptions.maxFrames,48000);
  assert.equal(scheduled,opts.processorOptions.startFrame/48000);
  assert.ok(scheduled>3);assert.ok(graph.loopSource);await r.stop();
});

test('white noise uses a locally generated buffer and the same envelope, FX and arpeggiator signal path',()=>{
  const h=harness(),g=new PadGraph(h.context,'synth'),s={...settings,wave:'noise'},note=padNote(.3,null);
  g.press(note,s);
  const voice=g.voice;
  assert.equal(voice.osc.kind,'BufferSource');assert.equal(voice.osc.loop,true);
  const samples=voice.osc.buffer.getChannelData(0);
  assert.equal(samples.length,96000);
  assert.ok(samples.some(x=>x>0.5)&&samples.some(x=>x<-.5));
  assert.ok(h.edges.some(([a,b])=>a===voice.osc&&b===voice.env));
  assert.ok(h.edges.some(([a,b])=>a===voice.env&&b===g.bus));
  g.move(padNote(.9,null),s);assert.equal(g.voice,voice);
  g.playArpNote(note,s,1,.1);
  assert.equal([...g.arpVoices][0].osc.kind,'BufferSource');
  g.move(note,settings);assert.equal(g.voice.osc.kind,'Oscillator');
  g.dispose();assert.deepEqual(h.captured,[]);
});
test('all 24 manual keys are valid and malformed choices are ignored',()=>{
  const {manualKey}=require('../assets/kaoss-pad.js');
  for(const mode of ['major','minor'])for(let tonic=0;tonic<12;tonic++)assert.deepEqual([manualKey(tonic+':'+mode).tonic,manualKey(tonic+':'+mode).mode],[tonic,mode]);
  assert.equal(manualKey('12:major'),null);
});

test('bitcrusher graph is fail-open, processes pad and FX-enabled loops before limiter, and blends wet/dry',async()=>{
  const h=harness(),g=new PadGraph(h.context,'synth');
  const edge=(a,b)=>h.edges.some(([from,to])=>from===a&&to===b);
  assert.ok(edge(g.master,g.outputBus)&&edge(g.loopRack.output,g.limiter));
  assert.ok(!edge(g.loopRack.output,g.outputBus));
  assert.ok(edge(g.outputBus,g.crusherDry)&&edge(g.crusherDry,g.limiter));
  assert.equal(g.crusherDry.gain.value,1);assert.equal(g.crusherWet.gain.value,0);
  await assert.rejects(g.prepareCrusher({},'bitcrusher-worklet.js'),/AudioWorklet/);
  assert.equal(g.crusherDry.gain.value,1);
  let loads=0,errors=0;
  h.context.audioWorklet={async addModule(url){loads++;assert.equal(url,'bitcrusher-worklet.js');}};
  class Crusher{
    constructor(context,name,options){assert.equal(name,'heketrocera-bitcrusher');assert.deepEqual(options.outputChannelCount,[2]);
      this.parameters=new Map(['bits','reduction'].map(k=>[k,{value:0,setValueAtTime(v){this.value=v;}}]));
      this.port={close(){}};}
    connect(to){h.edges.push([this,to]);}disconnect(){}
  }
  const node=await g.prepareCrusher({AudioWorkletNode:Crusher},'bitcrusher-worklet.js',()=>errors++);
  assert.equal(loads,1);assert.ok(edge(g.outputBus,node)&&edge(node,g.crusherWet)&&edge(g.crusherWet,g.limiter));
  assert.equal(g.crusherDry.gain.value,1);
  g.setCrusher(true,{bits:3,reduction:8,mix:.6});
  assert.equal(node.parameters.get('bits').value,3);assert.equal(node.parameters.get('reduction').value,8);
  assert.equal(g.crusherWet.gain.value,.6);assert.equal(g.crusherDry.gain.value,.4);
  assert.ok(edge(g.limiter,g.analyser)&&edge(g.analyser,g.destination));
  // Toggle loop processing while a take is playing, with the crusher enabled.
  g.playLoop({duration:1,length:48000});
  const source=g.loopSource;
  const reaches=(start,end,seen=new Set())=>{
    if(start===end)return true;
    if(seen.has(start))return false;
    seen.add(start);
    return h.edges.some(([from,to])=>from===start&&reaches(to,end,seen));
  };
  assert.ok(reaches(g.master,node)&&reaches(source,g.analyser));
  assert.ok(!reaches(source,node));
  g.setLoopControls(true,.8);
  assert.ok(reaches(source,node)&&reaches(source,g.analyser));
  assert.equal(g.loopSource,source);
  g.setLoopControls(false,.8);
  assert.ok(!reaches(source,node)&&reaches(source,g.analyser));
  assert.equal(g.loopSource,source);
  assert.ok(reaches(g.master,node));
  node.onprocessorerror();assert.equal(errors,1);assert.equal(g.crusherNode,null);
  assert.equal(g.crusherWet.gain.value,0);assert.equal(g.crusherDry.gain.value,1);
  g.dispose();assert.deepEqual(h.captured,[]);
});
test('bitcrusher sample-hold preserves stereo, quantises and handles silence in the worklet',()=>{
  let Processor;
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/bitcrusher-worklet.js'),'utf8'),{
    AudioWorkletProcessor:class{},registerProcessor(n,p){assert.equal(n,'heketrocera-bitcrusher');Processor=p;},Float32Array,Math
  });
  const p=new Processor(),out=Array.from({length:2},()=>new Float32Array(4));
  const parameters={bits:Float32Array.of(3),reduction:Float32Array.of(2)};
  assert.equal(p.process([[Float32Array.of(.28,.8,-.62,0),Float32Array.of(-.28,-.8,.62,0)]],[out],parameters),true);
  assert.deepEqual(Array.from(out[0]),[.25,.25,-.5,-.5]);assert.deepEqual(Array.from(out[1]),[-.25,-.25,.5,.5]);
  p.process([[]],[out],parameters);assert.deepEqual(Array.from(out[0]),[0,0,0,0]);assert.deepEqual(Array.from(out[1]),[0,0,0,0]);
  // Hold crosses render-quantum boundaries, and a rate change resets it.
  parameters.reduction=Float32Array.of(3);
  p.process([[Float32Array.of(.4,0,0,-.4),Float32Array.of(-.4,0,0,.4)]],[out],parameters);
  assert.deepEqual(Array.from(out[0]),[.5,.5,.5,-.5]);
  p.process([[Float32Array.of(.4,.4,.4,.4),Float32Array.of(-.4,-.4,-.4,-.4)]],[out],parameters);
  assert.deepEqual(Array.from(out[0]),[-.5,-.5,.5,.5]);
  parameters.reduction=Float32Array.of(1);
  p.process([[Float32Array.of(.3,-.3,0,.7),Float32Array.of(-.3,.3,0,-.7)]],[out],parameters);
  assert.deepEqual(Array.from(out[0]),[.25,-.25,0,.75]);
});
test('shutdown while the bitcrusher worklet loads does not reconnect disposed audio',async()=>{
  const h=harness(),g=new PadGraph(h.context,'synth');let unlock,constructed=0;
  h.context.audioWorklet={addModule(){return new Promise(resolve=>unlock=resolve);}};
  const pending=g.prepareCrusher({AudioWorkletNode:class{constructor(){constructed++;}}},'worklet.js');
  g.dispose();unlock();assert.equal(await pending,null);assert.equal(constructed,0);
});

test('audio-clock grid, playback position, and loop boundaries follow the exact loop rate and phase',()=>{
  const {tempoGrid,barLength,gridTime,loopPosition,loopBoundary}=require('../assets/kaoss-pad.js');
  assert.equal(tempoGrid(120,16),.125);assert.equal(barLength(120,2),4);assert.equal(barLength(120,32),64);assert.equal(barLength(120,128),256);assert.equal(barLength(40,48),288);
  assert.equal(gridTime(.13,0,.125),.25);
  const t={buffer:{duration:4},when:1,offset:1,rate:2};
  assert.equal(loopPosition(t,1.5),2);assert.equal(loopPosition(t,3),1);
  assert.equal(loopBoundary(t,1.1),2.5);assert.equal(loopBoundary(t,2.6),4.5);
  const h=harness(),g=new PadGraph(h.context,'synth');
  g.playLoop(t.buffer,1,{rate:2,offset:1});
  h.context.currentTime=1.5;assert.equal(g.loopPosition(),2);
  g.setLoopRate(.5);assert.equal(g.loopTransport.offset,2);assert.equal(g.loopPosition(),2);
  h.context.currentTime=2.5;assert.equal(g.loopPosition(),2.5);
  assert.equal(g.nextLoopBoundary(2.6),5.5);
  g.dispose();
});
test('reverse playback allocates a new stereo buffer and keeps the saved source intact',()=>{
  const {reverseAudioBuffer}=require('../assets/kaoss-pad.js');
  const h=harness(),buffer=h.context.createBuffer(2,3,48000);
  buffer.getChannelData(0).set([.1,.2,.3]);buffer.getChannelData(1).set([-1,0,1]);
  const out=reverseAudioBuffer(h.context,buffer);
  assert.deepEqual(Array.from(out.getChannelData(0)),Array.from(buffer.getChannelData(0)).reverse());
  assert.deepEqual(Array.from(out.getChannelData(1)),[1,0,-1]);
  assert.deepEqual(Array.from(buffer.getChannelData(1)),[-1,0,1]);assert.notEqual(out,buffer);
});
test('quantised synth tap schedules on audio clock and short release does not cancel onset',()=>{
  const h=harness(),g=new PadGraph(h.context,'synth');
  h.context.currentTime=.1;
  g.press(padNote(0,null),settings,.25);
  const voice=g.voice;assert.deepEqual(voice.osc.started,[.25]);
  g.release(settings);assert.equal(g.voice,null);assert.ok(voice.osc.stopped[0]>.25);
  g.press(padNote(.4,null),settings,.5);
  const pending=g.voice;g.release(settings,true);assert.equal(pending.osc.stopped[0],.1);
  g.dispose();
});
test('a scheduled silent recording counts render frames and closes at its exact length',()=>{
  let Processor;const messages=[];
  class Base{constructor(){this.port={postMessage(d){messages.push(d);}};}}
  const sandbox={AudioWorkletProcessor:Base,registerProcessor(name,p){Processor=p;},Int16Array,Math,currentFrame:100};
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/kaoss-recorder-worklet.js'),'utf8'),sandbox);
  const p=new Processor({processorOptions:{maxFrames:3,startFrame:102}});
  assert.equal(p.process([[]],[[new Float32Array(4)]]),true);
  sandbox.currentFrame=104;
  assert.equal(p.process([[]],[[new Float32Array(4)]]),false);
  assert.deepEqual(Array.from(new Int16Array(messages[0].samples)),[0,0,0,0,0,0]);
  assert.equal(messages[1].type,'done');
});

test('scheduled recorder stop captures only samples before the exact stop frame',()=>{
  let Processor;const messages=[];
  class Base{constructor(){this.port={postMessage(d){messages.push(d);}};}}
  const sandbox={AudioWorkletProcessor:Base,registerProcessor(name,p){Processor=p;},Int16Array,Math,currentFrame:100};
  vm.runInNewContext(fs.readFileSync(require.resolve('../assets/kaoss-recorder-worklet.js'),'utf8'),sandbox);
  const p=new Processor({processorOptions:{maxFrames:100,startFrame:102}});
  assert.equal(p.process([[Float32Array.of(0,0,.5,.5)]]),true);
  p.port.onmessage({data:{type:'stop-at',frame:106}});
  sandbox.currentFrame=104;
  assert.equal(p.process([[Float32Array.of(1,-1,.8,.8)]]),false);
  assert.deepEqual(Array.from(new Int16Array(messages[0].samples)),[16384,16384,16384,16384,32767,32767,-32768,-32768]);
  assert.equal(messages[1].type,'done');
  assert.equal(p.process([[]]),false);
});

test('visual grid phase is derived from the audio clock at all note divisions and tempo changes',()=>{
  const {gridPosition,gridTime}=require('../assets/kaoss-pad.js');
  for(const division of [4,8,16,32]){
    for(const bar of [1,2,3.75]){
      const clock={origin:3.125,bar,step:bar/division};
      for(let i=0;i<division*3;i++){
        const boundary=clock.origin+i*clock.step;
        const point=gridPosition(boundary,clock,division);
        assert.equal(point.step,i%division);
        assert.equal(point.beat,Math.floor((i%division)/(division/4)));
        assert.equal(point.bar,Math.floor(i/division));
        const next=gridTime(boundary+clock.step*.1,clock.origin,clock.step);
        assert.equal(gridPosition(next,clock,division).step,(i+1)%division);
      }
    }
  }
  assert.equal(gridPosition(3, {origin:3.125,bar:2,step:.125},16).step,15);
});

test('dual envelopes crossfade unipolar amplitude shapes without changing microphone or loop gain',()=>{
  const h=harness(),g=new PadGraph(h.context,'synth');
  g.settings({...settings,envAShape:'square',envARate:3,envBShape:'triangle',envBRate:5,envMix:.25},.5,.5);
  const [a,b]=g.envelopeLfos;
  assert.equal(a.osc.type,'square');assert.equal(a.osc.frequency.value,3);
  assert.equal(b.osc.type,'triangle');assert.equal(b.osc.frequency.value,5);
  assert.equal(a.depth.gain.value,.375);assert.equal(b.depth.gain.value,.125);
  assert.equal(g.bus.gain.value,.5);
  assert.ok(h.edges.some(([from,to])=>from===a.depth&&to===g.bus.gain));
  assert.ok(h.edges.some(([from,to])=>from===b.depth&&to===g.bus.gain));
  g.setEnvelopes({envAShape:'flat',envBShape:'triangle',envMix:.5});
  assert.equal(a.depth.gain.value,0);assert.equal(b.depth.gain.value,.25);
  assert.equal(g.bus.gain.value,.75);
  g.setEnvelopes({envAShape:'flat',envMix:0});
  assert.equal(g.bus.gain.value,1);assert.equal(b.depth.gain.value,0);
  g.dispose();assert.ok(a.osc.stopped&&b.osc.stopped);
  const mic=new PadGraph(h.context,'microphone',{mode:'microphone',stream:{}});
  assert.equal(mic.envelopeLfos.length,0);mic.dispose();
});

test('pink noise is locally generated with correlated adjacent samples and a distinct cached buffer',()=>{
  const {pinkNoise}=require('../assets/kaoss-pad.js');
  let seed=12345;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
  const pink=pinkNoise(new Float32Array(48000),rng);
  let power=0,delta=0;
  for(let i=2001;i<pink.length;i++){assert.ok(Number.isFinite(pink[i])&&Math.abs(pink[i])<=1);power+=pink[i]**2;delta+=(pink[i]-pink[i-1])**2;}
  assert.ok(power>1);assert.ok(delta/power<1,'Pink noise should have substantially less high-frequency power than white noise');
  const h=harness(),g=new PadGraph(h.context,'synth'),note=padNote(.3,null),s={...settings,wave:'pink-noise'};
  g.press(note,s);const pinkVoice=g.voice;
  assert.equal(pinkVoice.osc.buffer,g.pinkNoiseBuffer);assert.equal(pinkVoice.osc.loop,true);
  g.move(note,{...s,wave:'noise'});
  assert.notEqual(g.voice.osc.buffer,pinkVoice.osc.buffer);
  g.move(note,s);assert.equal(g.voice.osc.buffer,pinkVoice.osc.buffer);
  g.playArpNote(note,s,1,.2);assert.equal([...g.arpVoices][0].osc.buffer,g.pinkNoiseBuffer);
  g.dispose();
});

test('FM voices use carrier pitch, modulator, independent cutoff pair and coordinated lifecycle',()=>{
  const h=harness(),g=new PadGraph(h.context,'synth'),note={frequency:220},
    s={...settings,wave:'fm',fmWave:'triangle',fmRatio:2,fmIndex:3,fmHigh:200,fmLow:5000};
  const edge=(a,b)=>h.edges.some(([from,to])=>from===a&&to===b);
  g.press(note,s);const v=g.voice;
  assert.equal(v.osc.type,'sine');assert.equal(v.osc.frequency.value,220);
  assert.equal(v.modulator.type,'triangle');assert.equal(v.modulator.frequency.value,440);
  assert.equal(v.modDepth.gain.value,1320);
  assert.ok(edge(v.modulator,v.modDepth)&&edge(v.modDepth,v.osc.frequency));
  assert.equal(v.highpass.type,'highpass');assert.equal(v.highpass.frequency.value,200);
  assert.equal(v.lowpass.type,'lowpass');assert.equal(v.lowpass.frequency.value,5000);
  assert.equal(v.fmGain.gain.value,Math.pow(10,6/20));
  assert.ok(edge(v.osc,v.highpass)&&edge(v.highpass,v.lowpass)&&edge(v.lowpass,v.fmGain)&&edge(v.fmGain,v.env)&&edge(v.env,g.bus));
  assert.deepEqual(v.osc.started,v.modulator.started);
  g.move({frequency:330},{...s,fmWave:'square',fmIndex:0,fmHigh:100,fmTrimDb:0});
  assert.equal(g.voice,v);assert.equal(v.modulator.type,'square');assert.equal(v.modulator.frequency.value,660);
  assert.equal(v.modDepth.gain.value,0);assert.equal(v.highpass.frequency.value,100);assert.equal(v.fmGain.gain.value,1);
  g.move(note,settings);assert.notEqual(g.voice,v);assert.deepEqual(v.osc.stopped,v.modulator.stopped);
  v.osc.onended();assert.ok(!edge(v.modulator,v.modDepth));assert.ok(!edge(v.fmGain,v.env));
  g.playArpNote(note,s,1,.2);const arp=[...g.arpVoices][0];
  assert.equal(arp.fmGain.gain.value,Math.pow(10,6/20));
  assert.deepEqual(arp.osc.started,arp.modulator.started);assert.deepEqual(arp.osc.stopped,arp.modulator.stopped);
  g.stopArp();assert.equal(arp.modulator.stopped[0],0);
  g.dispose();
});

test('metronome follows beat and downbeat of the audio grid and is excluded from recording',()=>{
  const {Metronome}=require('../assets/kaoss-pad.js'),h=harness(),g=new PadGraph(h.context,'synth');
  let clock={origin:0,bar:2};let callback,cleared;
  const met=new Metronome(g,{setInterval(fn){callback=fn;return 1;},clearInterval(id){cleared=id;}},()=>clock);
  g.setMetronomeVolume(.4);assert.equal(g.metronomeBus.gain.value,.052000000000000005);
  h.context.currentTime=.41;met.start();
  const first=[...met.clicks][0];assert.deepEqual(first.osc.started,[.5]);assert.equal(first.osc.frequency.value,880);
  assert.ok(h.edges.some(([a,b])=>a===first.gain&&b===g.metronomeBus));
  assert.ok(h.edges.some(([a,b])=>a===g.metronomeBus&&b===g.destination));
  assert.ok(!h.edges.some(([a,b])=>a===g.metronomeBus&&b===g.analyser));
  // Seek/rebase before the queued click: cancel it and align to the new downbeat.
  clock={origin:.5,bar:1};callback();
  assert.equal(first.osc.stopped[0],.41);
  const accented=[...met.clicks][0];assert.equal(accented.when,.5);assert.equal(accented.osc.frequency.value,1320);
  met.stop();assert.equal(cleared,1);assert.equal(met.clicks.size,0);g.dispose();
});

test('arpeggiator supports step counts, scale/fifth/octave patterns and wider divisions',()=>{
  const {arpNote,arpInterval}=require('../assets/kaoss-pad.js'),base=padNote(0,null,3);
  const seq=(pattern,steps,count=7,octaves=1,direction='up')=>Array.from({length:count},(_,i)=>arpNote(base,null,i,octaves,direction,pattern,steps).midi-base.midi);
  assert.deepEqual(seq('scale',4,8),[0,2,4,5,0,2,4,5]);
  assert.deepEqual(seq('fifths',0,5),[0,7,0,7,0]);
  assert.deepEqual(seq('octaves',0,4,2),[0,12,0,12]);
  assert.deepEqual(seq('triad',0,4,1,'updown'),[0,4,7,4]);
  assert.equal(arpInterval(120,2),1);assert.equal(arpInterval(120,32),.0625);
});

test('arpeggiator exposes one to eight octaves, preserving the default and complete patterns',()=>{
  const {arpNote}=require('../assets/kaoss-pad.js');
  const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../acoustic-cabinet/index.html'),'utf8');
  const select=html.match(/<select data-pad-arp-octaves\b[^>]*>(.*?)<\/select>/s)[1];
  assert.deepEqual([...select.matchAll(/<option value="(\d+)"/g)].map(m=>Number(m[1])),[1,2,3,4,5,6,7,8]);
  assert.match(select,/<option value="2" selected>/);
  const base=padNote(0,null,2);
  for(let octaves=1;octaves<=8;octaves++){
    const seq=Array.from({length:octaves+1},(_,i)=>arpNote(base,null,i,octaves,'up','octaves').midi);
    assert.equal(seq.at(-1),seq[0]);
    assert.equal(seq.at(-2)-seq[0],12*(octaves-1));
  }
  const triad=Array.from({length:25},(_,i)=>arpNote(base,null,i,8,'up','triad').midi);
  assert.equal(triad[24],triad[0]);assert.equal(triad[21]-triad[0],84);
  const steps=Array.from({length:5},(_,i)=>arpNote(base,null,i,8,'up','octaves',4).midi);
  assert.deepEqual(steps,[triad[0],triad[0]+12,triad[0]+24,triad[0]+36,triad[0]]);
});

test('wide arpeggios fit the existing pitch ceiling without folding high notes or reversing direction',()=>{
  const {arpNote}=require('../assets/kaoss-pad.js');
  for(const mode of ['major','minor'])for(let tonic=0;tonic<12;tonic++){
    const key={tonic,mode};
    for(const x of [0,.2,.5,.9,1])for(const [pattern,size] of [['triad',3],['scale',7],['fifths',2],['octaves',1]]){
      const base=padNote(x,key,5),count=8*size;
      const seq=direction=>Array.from({length:direction==='updown'?2*count-2:count},(_,i)=>arpNote(base,key,i,8,direction,pattern).midi);
      const up=seq('up');
      assert.ok(up.every((n,i)=>n>=0&&n<=119&&(i===0||n>up[i-1])));
      assert.equal((base.midi-up[0])%12,0);
      assert.equal(up[count-size]-up[0],84);
      assert.deepEqual(seq('down'),[...up].reverse());
      assert.deepEqual(seq('updown'),[...up,...up.slice(1,-1).reverse()]);
    }
  }
});

test('ADSR preview uses relative durations and a fixed illustrative sustain hold',()=>{
  const {adsrCurve}=require('../assets/kaoss-pad.js');
  const curve=adsrCurve({attack:.1,decay:.2,sustain:.5,release:.35});
  assert.equal(curve,'M4 58 L27.20 8 L73.60 33.00 L154.80 33.00 L236 58');
  assert.notEqual(adsrCurve({attack:.4,decay:.2,sustain:.5,release:.35}),curve);
});

test('pitch envelope schedules a signed cents decay on new oscillator and FM voices, not noise',()=>{
  const h=harness(),g=new PadGraph(h.context,'synth'),note={frequency:440};
  const s={...settings,pitchAmount:-12,pitchDecay:.25};
  g.press(note,s,.5);const ordinary=g.voice;
  assert.deepEqual(ordinary.osc.detune.events,[['set',-1200,.5],['ramp',0,.75]]);
  g.move({frequency:660},s);assert.equal(ordinary.osc.frequency.value,660);
  assert.deepEqual(ordinary.osc.detune.events,[['set',-1200,.5],['ramp',0,.75]]);
  g.move(note,{...s,wave:'fm',pitchAmount:7});
  const fm=g.voice;
  assert.deepEqual(fm.osc.detune.events,[['set',700,.5],['ramp',0,.75]]);
  assert.deepEqual(fm.modulator.detune.events,fm.osc.detune.events);
  g.playArpNote(note,{...s,wave:'fm'},1,.2);
  const arp=[...g.arpVoices][0];assert.deepEqual(arp.osc.detune.events,[['set',-1200,1],['ramp',0,1.25]]);
  assert.deepEqual(arp.modulator.detune.events,arp.osc.detune.events);
  g.move(note,{...s,wave:'pink-noise'});assert.equal(g.voice.osc.detune.events.length,0);
  g.dispose();
});

test('graph path interpolates equal-time segments, loops back to first and holds discrete steps',()=>{
  const {pathPosition}=require('../assets/kaoss-pad.js'),points=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
  assert.equal(pathPosition([],0),null);
  assert.deepEqual(pathPosition([{x:.3,y:.6,handle:{x:.2,y:.1}}],.7),{x:.3,y:.6,index:0});
  assert.deepEqual(pathPosition(points,.125),{x:.5,y:0,index:0});
  assert.deepEqual(pathPosition(points,.375),{x:1,y:.5,index:1});
  assert.deepEqual(pathPosition(points,.875),{x:0,y:.5,index:3});
  assert.deepEqual(pathPosition(points,1.125),{x:.5,y:0,index:0});
  assert.deepEqual(pathPosition(points,.375,'step'),{x:1,y:0,index:1});
});

test('Bézier graph geometry drives the same closed path during trace playback; stepped anchors are unchanged',()=>{
  const {pathPosition,pathSegment,pathSegmentCommand,pathHandle}=require('../assets/kaoss-pad.js');
  const a={x:.2,y:.2,handle:{x:0,y:.4}},b={x:.8,y:.2,handle:{x:0,y:-.4}},points=[a,b];
  const [out,incoming]=pathSegment(a,b);
  assert.ok(Math.abs(out.y-.6)<1e-9);assert.ok(Math.abs(incoming.y-.6)<1e-9);
  assert.equal(pathSegmentCommand(a,b),'C20.00,40.00 80.00,40.00 80.00,80.00');
  const mid=pathPosition(points,.25);
  assert.ok(Math.abs(mid.x-.5)<1e-9);assert.ok(Math.abs(mid.y-.5)<1e-9);
  const closing=pathPosition(points,.75);
  assert.ok(Math.abs(closing.x-.5)<1e-9);assert.ok(Math.abs(closing.y-.05)<1e-9);
  assert.deepEqual(pathPosition(points,.25,'step'),{x:.2,y:.2,index:0});
  assert.deepEqual(pathPosition(points,.75,'step'),{x:.8,y:.2,index:1});
  const clipped=pathHandle({x:.95,y:.5,handle:{x:.2,y:.2}},1);
  assert.ok(Math.abs(clipped.x-1)<1e-9);assert.ok(Math.abs(clipped.y-.55)<1e-9);
  // Moving a curved anchor to a boundary must not allow the path to leave
  // the usable pitch/cutoff grid, including the return segment.
  for(let i=0;i<100;i++){
    const p=pathPosition([{x:0,y:1,handle:{x:-1,y:.8}},{x:1,y:0,handle:{x:-.4,y:-1}}],i/100);
    assert.ok(p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1);
  }
});
