const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const P=require('../assets/audio-toys-project.js'),Pad=require('../assets/kaoss-pad.js');
const html=fs.readFileSync(require.resolve('../acoustic-cabinet/index.html'),'utf8');
function attrs(markup){return Object.fromEntries([...markup.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(m=>[m[1],m[2]??true]));}
function page(){
  const controls={};
  const key=a=>Object.keys(a).find(k=>k.startsWith('data-'));
  for(const m of html.matchAll(/<input\b[^>]*>/g)){
    const a=attrs(m[0]),name=key(a);if(!name)continue;
    controls[name]={tagName:'INPUT',type:a.type,value:a.value??'',defaultValue:a.value??'',min:a.min??'',max:a.max??'',step:a.step??'',
      checked:!!a.checked,defaultChecked:!!a.checked,events:{},addEventListener(n,f){this.events[n]=f;}};
  }
  for(const m of html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)){
    const a=attrs(m[1]),name=key(a);if(!name)continue;
    const options=[...m[2].matchAll(/<option\b([^>]*)>/g)].map(o=>{const a=attrs(o[1]);return {value:a.value??'',defaultSelected:!!a.selected};});
    controls[name]={tagName:'SELECT',type:'select-one',options,value:options.find(o=>o.defaultSelected)?.value??options[0]?.value};
  }
  for(const name of ['save','open','status'])controls['data-audio-project-'+name]={events:{},textContent:'',addEventListener(n,f){this.events[n]=f;}};
  const root={querySelector(s){return controls[s.slice(1,-1)];}};
  return {controls,root,el:name=>controls['data-pad-'+name]};
}
function harness(){
  const h=page(),calls=[],pad={active:false,context:null,mode:h.el('mode'),manualKeySelect:h.el('manual-key'),loopReverse:h.el('loop-reverse'),consent:h.el('consent'),
    'loop-only':h.el('loop-only'),status:{},surfaceMode:'pad',x:.5,y:.55,pathPoints:[],crusherEnabled:false,projectCrusherRequested:false,
    releaseNote(){calls.push('release');this.held=false;this.latched=false;},renderPath(){calls.push('path');},apply(){calls.push('apply');},updateUI(){calls.push('ui');},
    start(){throw Error('Project must not start the pad');},startFollow(){throw Error('Project must not start key capture');}};
  const key={mode:'chromatic',selectMode(mode){this.mode=mode;}},spectrum={holding:false,setPeakHold(v){this.holding=v;}},scope={updateHistoryInfo(){calls.push('scopeInfo');},render(){calls.push('scope');}},
    monitor={phase:'idle',updateVolume(){calls.push('volume');},start(){throw Error('Project must not start monitor');}},
    input={mode:'microphone',select:h.controls['data-audio-input'],clients:new Set(),refreshControls(){calls.push('input');},acquire(){throw Error('Project must not acquire input');}};
  return {...h,calls,pad,key,spectrum,scope,monitor,input};
}
test('audio project controls cover every editable synthesis/tempo/effect setting while omitting permission and device controls',()=>{
  const h=harness(),fields=P.fields(h.root);
  assert.equal(fields.length,P.ATTRIBUTES.length);
  for(const name of ['wave','manual-key','pitch-amount','fm-index','env-mix','arp-octaves','arp-steps','metronome','crusher-bits','grid-bpm','loop-rate','loop-reverse','loop-fx'])
    assert.ok(P.ATTRIBUTES.includes('data-pad-'+name));
  for(const name of ['data-pad-consent','data-pad-loop-only','data-pad-loop-seek','data-audio-output','data-pad-latch','data-key-source'])
    assert.ok(!P.ATTRIBUTES.includes(name));
  assert.match(html,/data-audio-project-save/);assert.match(html,/data-audio-project-open/);assert.match(html,/audio-toys-project\.js/);
});
test('Acoustic Cabinet JSON round-trips all controls and the curved graph, retains current WAV, and restores with no audio or permission',()=>{
  const h=harness(),{pad,key,spectrum,input}=h;
  h.el('wave').value='fm';h.el('fm-index').value='7.3';h.el('manual-key').value='4:minor';h.el('arp').checked=true;h.el('arp-octaves').value='8';
  h.el('grid-bpm').value='130';h.el('loop-reverse').checked=true;h.el('loop-rate').value='1.27';h.el('metronome').checked=true;
  h.el('env-a-shape').value='square';h.el('env-mix').value='47';pad.surfaceMode='graph';pad.pathPoints=[{x:.1,y:.8,handle:{x:.2,y:-.3}},{x:.9,y:.2}];pad.x=.3;pad.y=.7;pad.crusherEnabled=true;
  key.mode='camelot';spectrum.holding=true;input.select.value='tab';h.controls['data-monitor-volume'].value='22';
  const project=P.projectData(h.root,pad,key,spectrum),fresh=harness(),blob=new Blob(['wav'],{type:'audio/wav'});fresh.pad.blob=blob;
  fresh.pad.consent.checked=true;fresh.pad['loop-only'].checked=true;fresh.pad.held=true;fresh.pad.latched=true;
  const valid=P.readProject(JSON.parse(JSON.stringify(project)),fresh.root);P.applyProject(valid,fresh);
  assert.deepEqual(P.projectData(fresh.root,fresh.pad,fresh.key,fresh.spectrum),project);
  assert.equal(fresh.pad.blob,blob);assert.equal(fresh.pad.active,false);assert.equal(fresh.pad.context,null);
  assert.equal(fresh.pad.consent.checked,false);assert.equal(fresh.pad['loop-only'].checked,false);
  assert.equal(fresh.pad.held,false);assert.equal(fresh.pad.latched,false);assert.equal(fresh.pad.pathPlaying,false);assert.equal(fresh.pad.crusherEnabled,false);assert.equal(fresh.pad.projectCrusherRequested,true);
  assert.equal(fresh.pad.manualKey.tonic,4);assert.equal(fresh.pad.manualKey.mode,'minor');assert.equal(fresh.input.mode,'tab');assert.equal(fresh.pad.loopReversed,true);
  assert.match(fresh.pad.status.textContent,/existing WAV take retained/);
});
test('project reading validates untrusted settings, caps graph length, ignores injected permissions and rejects the wrong format',()=>{
  const h=harness(),data=P.projectData(h.root,h.pad,h.key,h.spectrum);
  Object.assign(data.controls,{'data-pad-volume':999,'data-pad-arp-bpm':-1,'data-pad-wave':'bad-wave','data-pad-fm-ratio':3.13,'data-pad-consent':true,'data-audio-output':'private-device','data-pad-metronome':'yes'});
  data.pad.surfaceMode='invalid';data.pad.position={x:10,y:-5};data.pad.pathPoints=Array.from({length:50},()=>({x:5,y:-1,handle:{x:10,y:-10}}));data.pad.crusherEnabled='yes';data.pad.held=true;
  const p=P.readProject(data,h.root);assert.equal(p.controls['data-pad-volume'],60);assert.equal(p.controls['data-pad-arp-bpm'],40);assert.equal(p.controls['data-pad-wave'],'sine');assert.equal(p.controls['data-pad-fm-ratio'],3.25);
  assert.equal(p.controls['data-pad-consent'],undefined);assert.equal(p.controls['data-audio-output'],undefined);assert.equal(p.controls['data-pad-metronome'],false);
  assert.equal(p.pad.surfaceMode,'pad');assert.deepEqual(p.pad.position,{x:1,y:0});assert.equal(p.pad.pathPoints.length,32);assert.deepEqual(p.pad.pathPoints[0],{x:1,y:0,handle:{x:1,y:-1}});assert.equal(p.pad.crusherEnabled,false);assert.equal(p.pad.held,undefined);
  assert.throws(()=>P.readProject({...data,format:'heketrocera-image-toys'},h.root),/supported Acoustic Cabinet/);
  assert.throws(()=>P.readProject({...data,version:99},h.root),/supported Acoustic Cabinet/);
});
test('opening refuses active audio, ongoing recording and pending capture without changing any settings',()=>{
  const h=harness(),doc=P.projectData(h.root,h.pad);doc.controls['data-pad-wave']='fm';
  for(const [object,key,value] of [[h.pad,'active',true],[h.pad,'context',{}],[h.pad,'recordPreparing',true],[h.pad,'following',true],[h.monitor,'phase','playing'],[h.input,'pending',{}],[h.scope,'running',true]]){
    const original=object[key];object[key]=value;
    assert.equal(P.audioBusy(h),true);assert.throws(()=>P.applyProject(doc,h),/Stop the pad/);assert.equal(h.el('wave').value,'sine');object[key]=original;
  }
  assert.equal(P.audioBusy(h),false);
});
test('versioned project files are downloaded locally; opening JSON restores settings with audio off',async()=>{
  const h=harness(),file=h.controls['data-audio-project-file'],status=h.controls['data-audio-project-status'],urls=[],anchors=[];
  const env={URL:{createObjectURL(blob){urls.push(blob);return 'blob:test';},revokeObjectURL(){}},document:{createElement(){const a={click(){anchors.push(this);}};return a;}},setTimeout(fn){fn();}};
  const controller=new P.ProjectController({...h,env});
  h.el('wave').value='pink-noise';controller.save();
  assert.equal(urls[0].type,'application/json');assert.match(anchors[0].download,/\.json$/);assert.match(status.textContent,/settings saved/);
  const saved=await urls[0].text();h.el('wave').value='triangle';file.files=[{size:saved.length,text:async()=>saved}];await controller.open();
  assert.equal(h.el('wave').value,'pink-noise');assert.match(status.textContent,/Audio remains off/);
  h.pad.active=true;h.el('wave').value='triangle';file.files=[{size:saved.length,text:async()=>saved}];await controller.open();
  assert.equal(h.el('wave').value,'triangle');assert.match(status.textContent,/Stop the pad/);
});
test('saved bitcrusher preference is queued until an explicit Pad enable succeeds',async()=>{
  let requested=0;
  const fake={generation:1,active:false,projectCrusherRequested:true,audio:{muted:true,async play(){},async setSinkId(){}},context:{state:'running'},graph:{analyser:{}},mode:{value:'synth'},status:{},updateUI(){},async toggleCrusher(){requested++;this.projectCrusherRequested=false;}};
  await Pad.Pad.prototype.play.call(fake,1);assert.equal(fake.active,true);assert.equal(requested,1);
  await Pad.Pad.prototype.play.call(fake,1);assert.equal(requested,1);
});
