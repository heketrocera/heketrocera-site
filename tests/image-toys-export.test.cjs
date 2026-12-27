const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),zlib=require('node:zlib');
const E=require('../assets/image-toys-engine.js'),X=require('../assets/image-toys-export.js');
const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8');
const pixels=(...values)=>Uint8ClampedArray.from(values);
const ab=async blob=>Buffer.from(await blob.arrayBuffer());
function pngChunks(bytes){
  assert.deepEqual(Array.from(bytes.subarray(0,8)),[137,80,78,71,13,10,26,10]);
  const chunks=[];
  for(let i=8;i<bytes.length;){
    const n=bytes.readUInt32BE(i),type=bytes.toString('ascii',i+4,i+8),data=bytes.subarray(i+8,i+8+n);
    assert.equal(bytes.readUInt32BE(i+8+n),X.crc32(bytes.subarray(i+4,i+8),data));
    chunks.push({type,data});i+=12+n;
  }
  return chunks;
}
function unfilter(data,w,h){
  const rows=zlib.inflateSync(data),stride=w*4,out=new Uint8Array(stride*h);
  for(let y=0;y<h;y++){
    assert.equal(rows[y*(stride+1)],1);
    for(let x=0;x<stride;x++){const i=y*stride+x;out[i]=rows[y*(stride+1)+x+1]+(x>=4?out[i-4]:0);}
  }
  return Array.from(out);
}
const a=pixels(255,80,10,128,0,0,0,0,10,20,30,255,45,100,220,200),b=pixels(0,0,0,0,255,20,5,255,10,20,30,100,45,100,220,255);
test('PNG and APNG preserve exact RGBA and write valid chunk CRCs, frame sequence and loop timing',async()=>{
  const png=Buffer.from(await X.pngFrame(a,2,2)),chunks=pngChunks(png);
  assert.deepEqual(chunks.map(c=>c.type),['IHDR','IDAT','IEND']);
  assert.equal(chunks[0].data[9],6);assert.deepEqual(unfilter(chunks[1].data,2,2),Array.from(a));
  const writer=new X.ApngWriter(2,2,2,24);await writer.add(a);await writer.add(b);
  const blob=writer.finish();assert.equal(blob.type,'image/apng');
  const list=pngChunks(await ab(blob));assert.deepEqual(list.map(c=>c.type),['IHDR','acTL','fcTL','IDAT','fcTL','fdAT','IEND']);
  assert.equal(list[1].data.readUInt32BE(0),2);assert.equal(list[1].data.readUInt32BE(4),0);
  for(const i of [2,4]){assert.equal(list[i].data.readUInt16BE(20),1);assert.equal(list[i].data.readUInt16BE(22),24);assert.equal(list[i].data[25],0);}
  assert.equal(list[2].data.readUInt32BE(0),0);assert.equal(list[4].data.readUInt32BE(0),1);assert.equal(list[5].data.readUInt32BE(0),2);
  assert.deepEqual(unfilter(list[3].data,2,2),Array.from(a));assert.deepEqual(unfilter(list[5].data.subarray(4),2,2),Array.from(b));
  assert.throws(()=>new X.ApngWriter(1,1,1,24).finish(),/frame count/);
});
test('PNG sequence ZIP contains sequential images with valid checksums and a central directory',async()=>{
  const zip=new X.ZipWriter();zip.add('frame-00001.png',await X.pngFrame(a,2,2));zip.add('frame-00002.png',await X.pngFrame(b,2,2));
  const blob=zip.finish();assert.equal(blob.type,'application/zip');const bytes=await ab(blob);let i=0;
  for(const [index,frame] of [a,b].entries()){
    assert.equal(bytes.readUInt32LE(i),0x04034b50);assert.equal(bytes.readUInt16LE(i+8),0);
    const n=bytes.readUInt32LE(i+18),nameLen=bytes.readUInt16LE(i+26),name=bytes.toString('ascii',i+30,i+30+nameLen),data=bytes.subarray(i+30+nameLen,i+30+nameLen+n);
    assert.equal(name,'frame-0000'+(index+1)+'.png');assert.equal(bytes.readUInt32LE(i+14),X.crc32(data));
    assert.deepEqual(unfilter(pngChunks(data)[1].data,2,2),Array.from(frame));i+=30+nameLen+n;
  }
  assert.equal(bytes.readUInt32LE(i),0x02014b50);assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length-12),2);assert.equal(bytes.readUInt32LE(bytes.length-6),i);
});
function riff(bytes,start=12){
  const chunks=[];for(let i=start;i<bytes.length;){const type=bytes.toString('ascii',i,i+4),n=bytes.readUInt32LE(i+4);chunks.push({type,data:bytes.subarray(i+8,i+8+n)});i+=8+n+(n&1);}return chunks;
}
test('animated WebP assembles full-size encoded frames with alpha, millisecond delays and independent blending',async()=>{
  // Original 2 x 2 orange/transparent image, encoded once using a native canvas.
  const fixture=Buffer.from('UklGRl4AAABXRUJQVlA4WAoAAAAQAAAAAQAAAQAAQUxQSAUAAAAAAP8A/wBWUDggMgAAABACAJ0BKgIAAgAAgA4loAJ0ugH4AfoAA8gA/vPCZ/81zuQiN/5rt/+wzUmPzz/sFgAA','base64');
  assert.equal(X.webpParts(fixture,2,2).alpha,true);
  const writer=new X.AnimatedWebpWriter(2,2);writer.add(fixture,42,true);writer.add(fixture,41,true);
  const blob=writer.finish();assert.equal(blob.type,'image/webp');
  const bytes=await ab(blob);assert.equal(bytes.toString('ascii',0,4),'RIFF');assert.equal(bytes.toString('ascii',8,12),'WEBP');assert.equal(bytes.readUInt32LE(4),bytes.length-8);
  const chunks=riff(bytes);assert.deepEqual(chunks.map(c=>c.type),['VP8X','ANIM','ANMF','ANMF']);
  assert.equal(chunks[0].data[0]&18,18);assert.equal(chunks[1].data.readUInt16LE(4),0);
  for(const [n,c] of chunks.slice(2).entries()){assert.equal(c.data.readUIntLE(12,3),n?41:42);assert.equal(c.data[15],2);assert.deepEqual(riff(c.data,16).map(c=>c.type),['ALPH','VP8 ']);}
  assert.throws(()=>writer.add(Buffer.from('bad'),42),/did not encode WebP/);
  assert.throws(()=>new X.AnimatedWebpWriter(4,4).add(fixture,10),/dimensions/);
});
function attributes(markup){
  return Object.fromEntries(Array.from(markup.matchAll(/([\w-]+)="([^"]*)"/g),m=>[m[1],m[2]]));
}
function pageRules(){
  const elements=[];
  for(const m of html.matchAll(/<input\b[^>]*data-key="[^"]+"[^>]*>/g)){
    const a=attributes(m[0]);elements.push({tagName:'INPUT',dataset:{key:a['data-key']},...a});
  }
  for(const m of html.matchAll(/<select\b[^>]*data-key="[^"]+"[^>]*>[\s\S]*?<\/select>/g)){
    const a=attributes(m[0]);elements.push({tagName:'SELECT',dataset:{key:a['data-key']},options:Array.from(m[0].matchAll(/<option value="([^"]+)"/g),x=>({value:x[1]}))});
  }
  for(const m of html.matchAll(/<textarea\b[^>]*data-key="[^"]+"[^>]*>/g)){
    const a=attributes(m[0]);elements.push({tagName:'TEXTAREA',dataset:{key:a['data-key']},maxLength:Number(a.maxlength)});
  }
  return X.rulesFromControls(elements);
}
test('project JSON round-trips editable channels, output, typography, graph handles and modulation settings',()=>{
  const s=E.defaults();E.addLayer(s);s.a.source='julia';s.a.juliaReal=-.467;s.c.source='image';s.c.transparent=true;s.text.mode='slice';s.text.font=E.FONTS[9];
  s.text.word='My local project';s.output.background='transparent';s.output.quality=72;s.output.gifThreshold=30;
  s.xy.points=[{x:.2,y:.7,handle:{x:.2,y:-.3}},{x:.9,y:.1}];s.xy.enabled=true;s.xy.targetX='a.juliaReal';s.xy.latched=true;s.xy.held=true;s.xy.arp.startPhase=.5;s.mod.target='a.iterations';s.order.reverse();
  const data=X.projectData(s,{c:'local.png'}),reopened=X.readProject(JSON.parse(JSON.stringify(data)),pageRules());
  assert.deepEqual(reopened.state,{...s,xy:{...s.xy,held:false}});assert.deepEqual(reopened.assets,{c:'local.png'});
  assert.equal(s.xy.held,true);
});
test('project import ignores unknown fields, clamps ranges, validates inputs and repairs orphaned targets',()=>{
  const s=E.defaults(),data=X.projectData(s);data.state.a.source='not-a-source';data.state.a.opacity=420;data.state.b.high='not-a-colour';
  data.state.output.quality=-1;data.state.text.font='remote evil font';data.state.xy.points=Array.from({length:60},()=>({x:-3,y:2,handle:{x:7,y:-7}}));
  data.state.layerOrder=['d','d','bad'];data.state.order=['rgb','bogus','rgb'];data.state.mod.target='a.angle';data.state.resolution='99999x99999';data.state.unknown={bad:true};
  const {state}=X.readProject(data,pageRules());assert.equal(state.a.source,s.a.source);assert.equal(state.a.opacity,100);assert.equal(state.b.high,s.b.high);
  assert.equal(state.output.quality,10);assert.equal(state.text.font,s.text.font);assert.equal(state.xy.points.length,32);assert.deepEqual(state.xy.points[0],{x:0,y:1,handle:{x:1,y:-1}});
  assert.deepEqual(state.layerOrder,['d']);assert.equal(state.order.length,8);assert.equal(state.order[0],'rgb');assert.ok(E.activeTargets(state)[state.mod.target]);
  assert.equal(state.resolution,s.resolution);assert.equal(state.unknown,undefined);
  assert.throws(()=>X.readProject({...data,version:99},pageRules()),/supported Optical Cabinet project/);
});
test('every requested export and project control is present without MP4',()=>{
  for(const action of ['png','jpeg','webp','gif','webm','animated-webp','apng','png-sequence','save-project','load-project'])assert.ok(html.includes('data-action="'+action+'"'));
  assert.doesNotMatch(html,/data-action="mp4"/);assert.match(html,/data-key="output.background"/);assert.match(html,/data-project-file/);
});
test('workspace exports the new offline loops through the real render/encode pipeline and uses correct extensions',async()=>{
  const UI=require('../assets/image-toys.js'),s=E.defaults();s.resolution='2x2';s.duration=1;s.fps=2;s.layerOrder=['a'];s.a.source='solid';s.a.opacity=50;s.a.blendMode='normal';s.output.background='transparent';
  const fixture=Buffer.from('UklGRl4AAABXRUJQVlA4WAoAAAAQAAAAAQAAAQAAQUxQSAUAAAAAAP8A/wBWUDggMgAAABACAJ0BKgIAAgAAgA4loAJ0ugH4AfoAA8gA/vPCZ/81zuQiN/5rt/+wzUmPzz/sFgAA','base64');
  function canvas(){
    const ctx={createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(im){this.frame=im;},getImageData(){return this.frame;}};
    return {width:2,height:2,getContext:()=>ctx,toBlob(fn,type){fn(new Blob([fixture],{type}));}};
  }
  const results=[],status=[],locks=[],progress={};
  const ws=Object.assign(Object.create(UI.Workspace.prototype),{state:s,canvas:canvas(),dirty:false,uploads:{},fontBusy:false,exporting:null,
    doc:{createElement:canvas},env:{setTimeout:fn=>fn(),performance:{now:()=>0}},q:()=>progress,lockExport:v=>locks.push(v),status:m=>status.push(m),
    mark(){},download:(blob,ext)=>results.push({blob,ext})});
  for(const type of ['apng','png-sequence','animated-webp'])await ws.export(type);
  assert.deepEqual(results.map(r=>r.ext),['apng','zip','webp']);
  assert.deepEqual(results.map(r=>r.blob.type),['image/apng','application/zip','image/webp']);
  assert.deepEqual(locks,[true,false,true,false,true,false]);assert.equal(ws.exporting,null);assert.ok(status.every(m=>!m.startsWith('Export failed')));
  ws.state.recordMode='pingpong';await ws.export('apng');
  const ping=Buffer.from(await results.at(-1).blob.arrayBuffer()),control=ping.indexOf('acTL');
  assert.equal(ping.readUInt32BE(control+4),4);
  ws.state.recordMode='linked';results.pop();
  ws.canvas.toBlob=fn=>fn(new Blob(['not JPEG'],{type:'image/png'}));ws.state.output.background='black';await ws.export('jpeg');
  assert.equal(results.length,3);assert.match(status.at(-1),/encoding unavailable/);
});

test('Optical loop plans double ping-pong duration and frame budget, with mirrored phase and monotonic history',()=>{
  const UI=require('../assets/image-toys.js'),s=E.defaults();s.resolution='320x240';s.duration=1;s.fps=8;
  let p=UI.gifPlan(s);assert.equal(p.count,8);
  s.recordMode='pingpong';p=UI.gifPlan(s);assert.equal(p.count,16);assert.equal(p.legCount,8);
  assert.deepEqual(Array.from({length:16},(_,i)=>UI.exportPhase(i,p)),[0,.125,.25,.375,.5,.625,.75,.875,0,.875,.75,.625,.5,.375,.25,.125]);
  assert.equal(UI.exportPhase(-1,p),.125);
  s.resolution='640x480';s.duration=4;s.fps=12;s.recordMode='linked';assert.equal(UI.gifPlan(s).allowed,true);
  s.recordMode='pingpong';assert.equal(UI.gifPlan(s).allowed,false);
  const data=X.projectData(s,{});assert.equal(X.readProject(data,pageRules()).state.recordMode,'pingpong');delete data.state.recordMode;assert.equal(X.readProject(data,pageRules()).state.recordMode,'linked');
});

test('Optical manual WebM records the live canvas, stops and downloads, and releases capture tracks',async()=>{
  const UI=require('../assets/image-toys.js'),state=E.defaults();state.recordMode='continuous';
  const results=[],statuses=[],stops=[],readout={},calls=[];let now=0,timeout;
  class Recorder{
    constructor(stream,options){this.stream=stream;this.mimeType=options.mimeType;this.state='inactive';}
    start(){this.state='recording';calls.push('start');}
    stop(){this.state='inactive';this.ondataavailable({data:new Blob(['live frames'])});this.onstop();}
  }
  const ws=Object.assign(Object.create(UI.Workspace.prototype),{state,canvas:{captureStream(fps){assert.equal(fps,state.fps);return {getTracks:()=>[{stop:()=>stops.push('track')}]};}},playing:false,
    webmMime:'video/webm',env:{MediaRecorder:Recorder,performance:{now:()=>now},setTimeout:fn=>{timeout=fn;return 1;},clearTimeout:()=>{}},
    q:()=>readout,sync(){},render(){calls.push('render');},status:m=>statuses.push(m),download:(blob,ext)=>results.push({blob,ext})});
  await ws.export('gif');assert.match(statuses.at(-1),/Choose Linked or Ping-pong/);
  await ws.export('webm');assert.equal(ws.playing,true);assert.deepEqual(calls,['render','start']);assert.ok(ws.liveRecording);
  now=1250;ws.updateLiveReadout();assert.match(readout.textContent,/0:01/);
  ws.stopLiveWebm();assert.equal(ws.liveRecording,null);assert.deepEqual(stops,['track']);assert.equal(results[0].ext,'webm');
  await ws.startLiveWebm();timeout();assert.equal(ws.liveRecording,null);assert.equal(results.length,2);
});
