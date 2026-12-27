const test=require('node:test'),assert=require('node:assert/strict'),C=require('../assets/compression-engine.js'),A=require('../assets/compression-audio.js'),B=require('../assets/compression-batch.js');
test('million-pass target is validated and has only logarithmic checkpoint metadata',()=>{
 const s=C.validateSettings({...C.defaults(),batchCount:12345678,batchResolution:16,batchAudioMs:20,batchEffects:true});
 assert.equal(s.batchCount,1000000);assert.equal(s.batchResolution,16);assert.equal(s.batchAudioMs,20);assert.equal(s.batchEffects,true);
 assert.deepEqual(B.checkpoints(12),[1,2,5,10,12]);assert.equal(B.checkpoints(1000000).length,19);assert.equal(B.checkpoints(1000000).at(-1),1000000);
});
test('one million completed callbacks are counted individually, without extrapolation',async()=>{
 let calls=0,clock=0;const saved=[],initial={value:0},bytes=Uint8Array.of(1);
 const out=await B.run({target:1000000,initial,iterate:(v,i)=>{assert.equal(v.value,i);calls++;return {output:{value:i+1},bytes,codec:'fixture'};},onCheckpoint:p=>saved.push(p.completed),yieldStep:async()=>{},now:()=>++clock});
 assert.equal(calls,1000000);assert.equal(out.completed,1000000);assert.equal(out.output.value,1000000);assert.equal(saved.length,19);
});
test('run actually round-trips portable codecs and checkpoints the last completed count',async()=>{
 const f=C.pattern('gradient',4,3);let count=0;const save=[];
 const result=await B.run({target:1000,initial:f,iterate:(prev,i)=>{const codec=i%2?'qoi':'pcx',bytes=C.encodePortable(prev,codec);count++;return {output:C.decodePortable(bytes,codec),bytes,codec};},onCheckpoint:r=>save.push(r.completed),yieldStep:async()=>{}});
 assert.equal(count,1000);assert.equal(result.completed,1000);assert.deepEqual(result.output.data,f.data);assert.equal(save.at(-1),1000);
});
test('audio batch counts real IMA and μ-law encodings, retains bounded stream and sample count',async()=>{
 const input=C.tone('tone',.25,8000),res=await B.run({target:12,initial:input,iterate:(a,i)=>{const codec=i%2?'ima':'mulaw',bytes=A.encode(a,codec);return {output:A.decode(bytes,codec,a),bytes,codec};},yieldStep:async()=>{}});
 assert.equal(res.completed,12);assert.equal(res.output.channels[0].length,input.channels[0].length);assert.equal(res.last.codec,'ima');assert.ok(A.metrics(input,res.output).err>0);
});
test('pause/resume and cancellation stop actual work and retain the final checkpoint',async()=>{
 const token={},indices=[],saved=[];let pausedTicks=0,clock=0;
 const res=await B.run({target:500,initial:{n:0},token,iterate:(a,i)=>{indices.push(i);if(i===4)token.paused=true;if(i===10)token.cancelled=true;return {output:{n:i+1},bytes:Uint8Array.of(i),codec:'fixture'};},
 onCheckpoint:p=>saved.push(p.completed),yieldStep:async()=>{if(token.paused){pausedTicks++;if(pausedTicks===3)token.paused=false;}},now:()=>++clock});
 assert.equal(pausedTicks,3);assert.equal(res.completed,11);assert.equal(indices.length,11);assert.equal(res.cancelled,true);assert.equal(saved.at(-1),11);
});
test('codec failure stops the run without counting a failed round-trip',async()=>{
 const saved=[],res=await B.run({target:20,initial:{n:0},iterate:(a,i)=>{if(i===6)throw Error('codec failed');return {output:{n:i+1},bytes:Uint8Array.of(i),codec:'fixture'};},onCheckpoint:p=>saved.push(p.completed),yieldStep:async()=>{}});
 assert.equal(res.completed,6);assert.equal(res.error,'codec failed');assert.equal(saved.at(-1),6);assert.equal(res.output.n,6);
});
test('snapshot memory never grows with count; newest stream stays and older metadata remains',()=>{
 const list=[];for(let i=0;i<10;i++)B.keepSnapshot(list,{index:i,bytes:new Uint8Array(16),frame:{data:new Uint8Array(8)}},50);
 assert.equal(list.length,10);assert.ok(list[0].evicted);assert.equal(list.at(-1).bytes.length,16);assert.ok(list.reduce((n,x)=>n+(x.bytes?.length||0)+(x.frame?.data.length||0),0)<=50);
});
