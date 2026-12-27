const test=require('node:test'),assert=require('node:assert/strict');
const C=require('../assets/compression-engine.js'),V=require('../assets/compression-visuals.js'),A=require('../assets/compression-audio.js'),S=require('../assets/signal-toys-engine.js');
test('direct long-run format choices are independent, validated and persisted',()=>{
  const s=C.validateSettings({...C.defaults(),batchImageCodec:'jpeg',batchQuality:37,batchAudioCodec:'ima',stages:[{codec:'none',quality:100}],audioStage1:'none'});
  assert.deepEqual(C.batchStages(s,'image'),[{codec:'jpeg',quality:37}]);assert.deepEqual(C.batchStages(s,'audio'),['ima']);
  assert.deepEqual(C.readRecipe(C.project(s)),s);
  const animated={...s,mod:true,target:'batchQuality',shapeA:'saw',modLow:0,modHigh:100};
  assert.equal(C.batchStages(C.effective(animated,.25),'image')[0].quality,25);
  const rejected=C.validateSettings({batchImageCodec:'flif',batchAudioCodec:'opus',batchQuality:200});
  assert.equal(rejected.batchImageCodec,'chain');assert.equal(rejected.batchAudioCodec,'chain');assert.equal(rejected.batchQuality,100);
  assert.deepEqual(C.batchStages({...s,batchImageCodec:'chain'},'image'),[]);
});
test('YCoCg packing preserves signed chroma, arbitrary alpha and exact odd raster geometry',()=>{
  const f=C.pattern('noise',37,19,.4,100);for(let i=3;i<f.data.length;i+=4)f.data[i]=i%256;
  const data=C.packYCoCg(f);assert.equal(data.width,74);assert.equal(data.height,19);assert.ok(data.data.every((v,i)=>i%4!==3||v===255));
  const encoded=C.encodeQoi(data),restored=C.unpackYCoCg(C.decodeQoi(encoded));
  assert.deepEqual(restored,f);
  assert.throws(()=>C.unpackYCoCg(f),/width/);
  data.data[5]=4;assert.throws(()=>C.unpackYCoCg(data),/packed YCoCg/);
});
test('ADSR profile matches the rendered retrigger envelope, with exact override sustain and clamped timing',()=>{
  const patch={format:'heketrocera-audio-toys',controls:{'data-pad-arp':true,'data-pad-arp-bpm':60,'data-pad-arp-division':4,'data-pad-arp-gate':65,'data-pad-attack':.1,'data-pad-decay':.2,'data-pad-sustain':40,'data-pad-release':.2},pad:{position:{x:.5,y:.5}}};
  const base=C.defaults(),e=C.patchProfile(patch,base);assert.equal(e.step,1);assert.equal(e.attack,.1);assert.equal(e.decay,.2);assert.equal(e.sustain,.4);assert.equal(e.release,.2);
  assert.ok(Math.abs(C.patchEnvelopeValue(e,.05)-.5)<1e-9);assert.equal(C.patchEnvelopeValue(e,.1),1);assert.ok(Math.abs(C.patchEnvelopeValue(e,.2)-.7)<1e-9);assert.equal(C.patchEnvelopeValue(e,.5),.4);assert.ok(Math.abs(C.patchEnvelopeValue(e,.75)-.2)<1e-9);assert.equal(C.patchEnvelopeValue(e,.9),0);
  const over={...base,patchEnvelopeOverride:true,patchAttack:10,patchDecay:10,patchSustain:0,patchRelease:30};
  const a=C.renderPatch(patch,1,8000,base),b=C.renderPatch(patch,1,8000,over);assert.notDeepEqual(a.channels,b.channels);assert.ok(b.channels[0].slice(200,7000).every(v=>v===0));
  const fast=C.patchProfile(S.project(S.defaults()),{...over,patchAttack:1000,patchDecay:1500,patchRelease:2000,patchSpeed:200});
  assert.ok(fast.attack+fast.decay<=fast.gateOff+1e-9);assert.ok(fast.gateOff+fast.release<=fast.step+1e-9);
});
test('all parameter diagrams produce finite paths, accurate labels and react to their associated sliders',()=>{
  const s=C.defaults(),p=S.project(S.defaults()),draw=(k,settings=s)=>V.parameterChart(k,settings,p,A);
  const changes={adsr:{patchEnvelopeOverride:true,patchAttack:1,patchSustain:10},filter:{patchCutoff:10},quantisation:{audioBits:2},spectrum:{spectralOn:true,spectralHigh:3000},compressor:{dynamicsOn:true},'dynamics-time':{dynamicsOn:true},chroma:{c1x:4,c2y:2},'colour-quant':{bits:3,lumaQuant:40}};
  for(const [k,change] of Object.entries(changes)){const a=draw(k),b=draw(k,{...s,...change});assert.ok(a.main&&a.caption&&a.left&&a.right,k);assert.doesNotMatch([a.main,a.aux,a.reference,a.markers,b.main,b.aux,b.reference,b.markers].join(' '),/NaN|Infinity/);assert.notEqual(a.main,b.main,k);}
});

test('magnified comparison uses identical bounded source-pixel crops without interpolation',()=>{
  const f=C.frame(9,7);for(let i=0;i<f.data.length;i++)f.data[i]=i%256;
  const a=C.detailRegion(9,7,{x:.5,y:.5},3);assert.deepEqual(a,{x:3,y:2,width:3,height:2});
  const detail=C.cropFrame(f,a);assert.equal(detail.width,3);assert.equal(detail.height,2);
  assert.deepEqual(detail.data.slice(0,12),f.data.slice((2*9+3)*4,(2*9+6)*4));
  assert.deepEqual(detail.data.slice(12),f.data.slice((3*9+3)*4,(3*9+6)*4));
  assert.deepEqual(C.detailRegion(9,7,{x:1,y:1},8),{x:8,y:6,width:1,height:1});
  assert.deepEqual(C.detailRegion(9,7,{x:0,y:0},4),{x:0,y:0,width:2,height:2});
  assert.deepEqual(C.detailRegion(9,7,{x:1,y:1},1),{x:0,y:0,width:9,height:7});
  assert.deepEqual(C.detailRegion(1,1,{x:.9,y:.1},32),{x:0,y:0,width:1,height:1});
  const s=C.readRecipe(C.project({...C.defaults(),detailEnabled:false,detailZoom:99}));assert.equal(s.detailEnabled,false);assert.equal(s.detailZoom,32);
});
test('inspection coordinates match contained raster geometry, excluding letterbox bars',()=>{
  const square={left:10,top:20,width:300,height:300};
  assert.deepEqual(C.monitorPoint(160,90,square,160,170),{x:.5,y:.5});
  assert.equal(C.monitorPoint(160,90,square,160,21),null);
  assert.equal(C.monitorPoint(90,160,square,11,170),null);
  assert.deepEqual(C.monitorPoint(90,160,square,160,170),{x:.5,y:.5});
});
