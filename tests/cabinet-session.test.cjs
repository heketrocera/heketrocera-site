const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../assets/cabinet-session.js'),P=require('../assets/kaoss-pad.js'),C=require('../assets/cookie-consent.js');
function storage(){const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),map};}
function fixture(store,kind){
  const callbacks=new Map(),node=()=>({children:[],attrs:{},checked:false,value:'',addEventListener(k,fn){this[k]=fn;},append(...children){this.children.push(...children);},setAttribute(k,v){this.attrs[k]=v;}});
  const controls=Object.fromEntries(['remember','layout','reset','randomise','status','locks'].map(k=>[k,node()]));
  controls.locks.querySelectorAll=()=>controls.locks.children.map(n=>n.children[0]);
  const toolbar={ownerDocument:{createElement:node,createTextNode:t=>t},querySelector(s){return controls[Object.keys(controls).find(k=>s.includes(k))];},contains:n=>Boolean(n.inToolbar)};
  let current={a:1,b:2},busy=false;
  const env={localStorage:store,HeketroceraCookies:C.createConsent(store),addEventListener:(k,fn)=>callbacks.set(k,fn),setTimeout(fn){callbacks.set('timeout',fn);return 1;},clearTimeout(){}};
  const root={querySelector:()=>toolbar,addEventListener:(k,fn)=>callbacks.set(k,fn)};
  const session=S.attach({root,env,kind,groups:['A','B'],capture:()=>({...current}),restore:p=>{current={...p};},reset:p=>{current={...p};},busy:()=>busy,
    randomise:locks=>{for(const [key,group] of [['a','A'],['b','B']])if(!locks.has(group))current[key]++;}});
  return {session,controls,callbacks,env,get:()=>current,change:v=>{current=v;callbacks.get('input')({target:{}});},setBusy:v=>busy=v};
}
test('sessions are consent gated, independent, restored and reset with locks',()=>{
  const store=storage(),a=fixture(store,'acoustic');
  a.change({a:4,b:6});a.callbacks.get('pagehide')();assert.equal(store.getItem(S.key('acoustic')),null);
  a.controls.remember.click();assert.equal(a.env.HeketroceraCookies.allows('cabinetSessions'),true);
  assert.deepEqual(S.read(store,'acoustic',['A','B']).project,{a:4,b:6});
  const lock=a.controls.locks.querySelectorAll()[0];lock.checked=true;lock.change();
  a.controls.randomise.click();assert.deepEqual(a.get(),{a:4,b:7});
  const reopened=fixture(store,'acoustic');assert.deepEqual(reopened.get(),{a:4,b:7});assert(reopened.session.locks.has('A'));
  assert.equal(store.getItem(S.key('optical')),null);
  const optical=fixture(store,'optical');assert.deepEqual(optical.get(),{a:1,b:2});
  reopened.controls.reset.click();assert.deepEqual(reopened.get(),{a:1,b:2});assert.equal(reopened.session.locks.size,0);
  assert.deepEqual(S.read(store,'acoustic',['A','B']).project,{a:1,b:2});
  reopened.controls.remember.click();for(const kind of S.kinds)assert.equal(store.getItem(S.key(kind)),null);
});
test('layout permission remains independent and operations respect busy state',()=>{
  const f=fixture(storage(),'compression');f.controls.layout.click();
  assert(f.env.HeketroceraCookies.allows('compressionWorkspace'));assert(!f.env.HeketroceraCookies.allows('cabinetSessions'));
  f.setBusy(true);f.controls.randomise.click();f.controls.reset.click();assert.deepEqual(f.get(),{a:1,b:2});
});
test('randomisation uses bounds, valid options and locks; preserves imported sources',()=>{
  const state={a:8,b:2,mode:'image',colour:'#abcdef',toggle:false,choice:1};
  const rules=[{key:'a',min:0,max:10,step:2},{key:'b',min:0,max:10,step:2},{key:'mode',options:['image','noise']},{key:'colour',color:true},{key:'toggle',boolean:true},{key:'choice',options:['1','2']}];
  S.randomise(state,rules,k=>k==='a'?'locked':'unlocked',new Set(['locked']),undefined,undefined,()=>.75);
  assert.equal(state.a,8);assert.equal(state.b,6);assert.equal(state.mode,'image');assert.match(state.colour,/^#[0-9a-f]{6}$/);assert.equal(state.choice,2);
});
test('legacy v4 layout consent does not opt into saving sessions; expiry and refusal remove snapshots',()=>{
  const store=storage(),old={version:4,expiresAt:1000+C.TTL,youtube:true,adobe:false,workspace:true,imageWorkspace:true,signalWorkspace:true,compressionWorkspace:true,googleFonts:true};
  store.setItem(C.KEY,JSON.stringify(old));store.setItem(S.key('optical'),'orphan');
  let now=2000;const c=C.createConsent(store,()=>now);assert(c.allows('workspace'));assert(!c.allows('cabinetSessions'));assert.equal(store.getItem(S.key('optical')),null);
  c.set({...c.get(),cabinetSessions:true});store.setItem(S.key('optical'),'saved');now+=C.TTL+1;c.refresh();assert.equal(store.getItem(S.key('optical')),null);
});
function mediaEnv(duration,decoded,error=false){
 let revoked=0,decodedCount=0;
 const media={duration,removeAttribute(){},load(){if(this.src&&this.onloadedmetadata)this.onloadedmetadata();}};
 const env={document:{createElement:()=>media},URL:{createObjectURL:()=>'blob:fixture',revokeObjectURL(){revoked++;}},setTimeout:()=>1,clearTimeout(){},OfflineAudioContext:class{async decodeAudioData(){decodedCount++;if(error)throw Error('unsupported');return decoded;}}};
 return {env,stats:()=>({revoked,decodedCount})};
}
test('audio and video tracks decode without an active audio context; duration and failures are guarded',async()=>{
 const buffer={length:3,numberOfChannels:2,sampleRate:44100,duration:3/44100,getChannelData:i=>Float32Array.from(i?[0,.5,1]:[-1,0,.5])};
 const file={size:64,type:'video/webm',arrayBuffer:async()=>new ArrayBuffer(64)};
 const valid=mediaEnv(1,buffer);assert.equal(await P.decodeLocalAudio(file,valid.env,30),buffer);assert.deepEqual(valid.stats(),{revoked:1,decodedCount:1});
 const tooLong=mediaEnv(31,buffer);await assert.rejects(P.decodeLocalAudio(file,tooLong.env,30),/31\.00 seconds long.*30 seconds/);assert.equal(tooLong.stats().decodedCount,0);
 const unsupported=mediaEnv(1,buffer,true);await assert.rejects(P.decodeLocalAudio(file,unsupported.env,30),/could not be decoded/);assert.equal(unsupported.stats().revoked,1);
 const wav=await P.decodedWav(buffer).arrayBuffer(),v=new DataView(wav);assert.equal(v.getUint16(22,true),2);assert.equal(v.getUint32(24,true),44100);assert.equal(v.getInt16(44,true),-32768);assert.equal(v.getInt16(54,true),32767);
});
test('all four cabinet pages include the shared session controls before their controllers',()=>{
 const fs=require('node:fs'),path=require('node:path');
 for(const kind of S.kinds){
  const html=fs.readFileSync(path.join(__dirname,'..',kind+'-cabinet','index.html'),'utf8');
  assert.match(html,/data-cabinet-session/);for(const action of ['remember','reset','randomise'])assert(html.includes('data-session-action="'+action+'"'));
  assert.match(html,/data-session-locks/);assert.match(html,/cabinet-session\.css/);
  const script=kind==='acoustic'?'audio-toys.js':kind==='optical'?'image-toys.js':kind==='synaesthetic'?'signal-toys.js':'compression-cabinet.js';
  assert(html.indexOf('cabinet-session.js')>=0&&html.indexOf('cabinet-session.js')<html.indexOf(script));
 }
 const acoustic=fs.readFileSync(path.join(__dirname,'../acoustic-cabinet/index.html'),'utf8');
 assert.match(acoustic,/data-pad-import-file accept="audio\/\*,video\/\*/);
 const compression=fs.readFileSync(path.join(__dirname,'../compression-cabinet/index.html'),'utf8');
 assert.match(compression,/data-action="video-audio"/);assert.match(compression,/data-action="return-video"/);
});

test('Acoustic loop deck reports a rejected import beside the file picker and keeps the previous take',async()=>{
 const previous=new Blob(['sentinel']),pad={importEpoch:0,loopBusy:false,blob:previous,status:{},importStatus:{},updateUI(){}};
 await P.Pad.prototype.importTake.call(pad,{name:'empty.mp3',size:0,type:'audio/mpeg'});
 assert.match(pad.importStatus.textContent,/empty\.mp3.*empty.*Previous take retained/);assert.equal(pad.blob,previous);assert.equal(pad.loopBusy,false);
});
