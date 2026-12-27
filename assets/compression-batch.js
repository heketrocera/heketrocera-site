/* Bounded-memory long-run encoder. No skipped or extrapolated encodings:
   completed is incremented only after an actual encode/decode callback succeeds. */
(function(root,factory){
  const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.CompressionBatch=api;
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const MAX_COUNT=1000000,MAX_SNAPSHOT_BYTES=32*1024*1024;
  const count=n=>Math.min(MAX_COUNT,Math.max(1,Math.round(Number(n)||1)));
  function checkpoints(total){
    total=count(total);const result=new Set([total]);
    for(let p=1;p<=total;p*=10)for(const m of [1,2,5])if(p*m<=total)result.add(p*m);
    return [...result].sort((a,b)=>a-b);
  }
  function snapshotSize(item){return (item.bytes?.length||0)+(item.frame?.data.length||0);}
  function keepSnapshot(list,item,limit=MAX_SNAPSHOT_BYTES){
    list.push(item);let used=list.reduce((n,x)=>n+snapshotSize(x),0);
    // Preserve the newest snapshot. Older metadata remains available in the
    // report even when its raster/stream has been released.
    for(let i=0;i<list.length-1&&used>limit;i++){const x=list[i];used-=snapshotSize(x);x.bytes=null;x.frame=null;x.evicted=true;}
    if(used>limit){item.bytes=null;item.frame=null;item.evicted=true;}
    return used;
  }
  async function run({target,initial,iterate,token={},onCheckpoint=()=>{},onProgress=()=>{},yieldStep=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>performance.now()}){
    target=count(target);const milestones=new Set(checkpoints(target)),start=now();
    let completed=0,last=null,output=initial,pausedMs=0,lastYield=start,lastProgress=start,error=null,lastSaved=0;
    const progress=()=>({target,completed,elapsedMs:Math.max(0,now()-start-pausedMs),wallMs:Math.max(0,now()-start),output,last,paused:!!token.paused,cancelled:!!token.cancelled,error});
    async function save(){if(completed>lastSaved&&last){lastSaved=completed;await onCheckpoint({...progress()});}}
    while(completed<target&&!token.cancelled){
      if(token.paused){
        const pausedAt=now();onProgress(progress());
        while(token.paused&&!token.cancelled)await yieldStep(80);
        pausedMs+=Math.max(0,now()-pausedAt);lastYield=now();lastProgress=now();if(token.cancelled)break;
      }
      try{const step=await iterate(output,completed,target);if(!step||!step.output||!step.bytes)throw Error("Encoding did not return a decoded output and encoded bytes.");output=step.output;last=step;completed++;}
      catch(e){error=e?.message||String(e);break;}
      if(milestones.has(completed)){await save();onProgress(progress());}
      const t=now();if(t-lastProgress>=300){lastProgress=t;onProgress(progress());}
      if(t-lastYield>=20||completed%256===0){await yieldStep(0);lastYield=now();}
    }
    await save();const result=progress();onProgress(result);return result;
  }
  return {MAX_COUNT,MAX_SNAPSHOT_BYTES,count,checkpoints,keepSnapshot,run};
});
