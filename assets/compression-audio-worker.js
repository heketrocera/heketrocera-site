/* Processing runs off the UI thread; the page may terminate an obsolete job. */
importScripts("kaoss-pad.js","image-toys-engine.js","signal-toys-engine.js","compression-engine.js","compression-audio.js");
self.onmessage=async ({data})=>{
  try{
    const result=await self.CompressionAudio.process(data.audio,data.settings);
    const buffers=new Set(),visited=new Set();
    const collect=value=>{
      if(!value||typeof value!=="object"||visited.has(value))return;visited.add(value);
      if(ArrayBuffer.isView(value))buffers.add(value.buffer);else for(const v of Object.values(value))collect(v);
    };
    collect(result);self.postMessage({result},Array.from(buffers));
  }catch(error){self.postMessage({error:error?.message||String(error)});}
};
