// PCM capture of the pad bus only. Output is always silent.
class HeketroceraPCM extends AudioWorkletProcessor {
  constructor(options){
    super();this.max=options.processorOptions.maxFrames;this.startFrame=options.processorOptions.startFrame||0;this.stopFrame=Infinity;this.count=0;this.buf=new Int16Array(8192);this.used=0;this.done=false;
    this.port.onmessage=e=>{
      if(e.data.type==="stop")this.finish();
      if(e.data.type==="stop-at"&&Number.isFinite(e.data.frame)){
        this.stopFrame=Math.min(this.stopFrame,Math.max(this.startFrame+1,Math.floor(e.data.frame)));
      }
    };
  }
  flush(){if(!this.used)return;const samples=this.buf.slice(0,this.used).buffer;this.port.postMessage({type:"pcm",samples},[samples]);this.used=0;}
  finish(){if(this.done)return;this.done=true;this.flush();this.port.postMessage({type:"done"});}
  process(inputs,outputs){
    if(this.done)return false;
    const bus=inputs[0],left=bus?.[0],right=bus?.[1]||left;
    // A fixed-length take advances through silent render quanta as well.
    const length=left?.length||outputs?.[0]?.[0]?.length||128;
    const first=this.startFrame?Math.max(0,this.startFrame-currentFrame):0;
    const end=Math.min(length,Math.max(0,this.stopFrame-currentFrame));
    for(let i=first;i<end&&this.count<this.max;i++){
      for(const sample of [left?.[i]||0,right?.[i]||0]){
        const s=Math.max(-1,Math.min(1,sample));this.buf[this.used++]=Math.round(s*(s<0?32768:32767));
      }
      this.count++;if(this.used===this.buf.length)this.flush();
    }
    if(this.count>=this.max||currentFrame+length>=this.stopFrame)this.finish();
    return !this.done;
  }
}
registerProcessor("heketrocera-pcm",HeketroceraPCM);
