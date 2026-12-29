/* Browser controller for the Compression Cabinet. Uploaded media is never
   sent to a codec service; native encoders and our portable codecs run locally. */
(function(root,factory){
  const common=typeof module==="object"&&module.exports,api=factory(common?require("./compression-engine.js"):root.CompressionEngine,common?require("./image-toys-engine.js"):root.ImageToysEngine,common?require("./image-toys-export.js"):root.ImageToysExport,common?require("./signal-toys-engine.js"):root.SignalToysEngine,common?require("./audio-toys-project.js"):root.AudioToysProject,common?require("./image-workspace.js"):root.ImageToysWorkspace,common?require("./compression-audio.js"):root.CompressionAudio,common?require("./compression-visuals.js"):root.CompressionVisuals,common?require("./compression-batch.js"):root.CompressionBatch);
  if(common)module.exports=api;else if(root.document.querySelector("[data-compression-cabinet]"))new api.Workspace(root.document.querySelector("[data-compression-cabinet]"),root);
})(typeof window==="object"?window:globalThis,function(C,I,X,S,A,W,CA,V,Batch){
  "use strict";
  const delay=(env,ms=0)=>new Promise(resolve=>env.setTimeout(resolve,ms)),clamp=C.clamp,clone=s=>JSON.parse(JSON.stringify(s)),SVG="http://www.w3.org/2000/svg";
  const bytesLabel=n=>n>=1024*1024?(n/1024/1024).toFixed(2)+" MiB":n>=1024?(n/1024).toFixed(1)+" KiB":n+" B";
  const names={none:"No encoding",...C.imageFormats,"ycocg-png":"YCoCg-R packed PNG"};
  const audioNames={wav:"PCM WAV",mulaw:"G.711 μ-law WAV",alaw:"G.711 A-law WAV",ima:"IMA ADPCM WAV","opus-webm":"Opus / WebM","opus-ogg":"Opus / Ogg","aac-mp4":"AAC / MP4"};
  const patternNames={bars:"Colour bars",gradient:"Colour gradient",chroma:"Chroma resolution",zone:"Zone plate",noise:"Seeded noise",alpha:"Transparency ramp",tone:"440 Hz test tone",sweep:"Frequency sweep",synth:"Synth patch"};
  const mimeCandidates={vp8:["video/webm;codecs=vp8"],vp9:["video/webm;codecs=vp9"],avc:["video/mp4;codecs=avc1.42001f"],"opus-webm":["audio/webm;codecs=opus"],"opus-ogg":["audio/ogg;codecs=opus"],"aac-mp4":["audio/mp4;codecs=mp4a.40.2"]};
  const imageExt=codec=>codec==="jpeg"?"jpg":codec==="rgbe"?"hdr":codec==="ycocg-png"?"png":codec;
  const mediaExtension=codec=>({"opus-webm":"webm","opus-ogg":"ogg","aac-mp4":"m4a"})[codec]||codec;
  const isVisual=source=>source?.kind!=="audio";
  const fits=(w,h,edge)=>{const scale=edge/Math.max(w,h);return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))];};
  const cancelError=()=>Error("Cancelled");
  function abort(token){if(token?.cancelled)throw cancelError();}
  // This pipeline is used by both the preview and export. Every encoded
  // stage, even a lossless stage, is decoded before the next generation.
  async function processGenerations(original,settings,phase,codec,token={},prior=null,progress=()=>{},history={},frameIndex=0){
    const s=C.effective(settings,phase),temporal=V.temporal(original,s,history,frameIndex),log=[];let previous=null,stream=null;
    for(let i=0;i<s.generations;i++){
      abort(token);
      const stage=s.stages[i%s.stages.length],input=C.generationInput(temporal.frame,previous,s.genMode,s.feedback);
      let processed=C.artefact(C.bitplaneImage(C.colourProcess(input,s),s),s,phase,i,prior),bytes=null,warning="";
      if(stage.codec!=="none"){
        const valid=await codec.encode(processed,stage.codec,stage.quality);abort(token);
        bytes=valid;
        if(s.corruption){const [from,to]=C.mutationBounds(valid,stage.codec);bytes=C.mutate(valid,s.corruption,s.seed+i*37+Math.round(phase*1000),from,to);}
        try{const decoded=await codec.decode(bytes,stage.codec);if(decoded.width!==original.width||decoded.height!==original.height)throw Error("Decoded dimensions changed");processed=decoded;}
        catch(error){
          if(!s.corruption)throw error;
          warning="Mutated stream rejected · showing clean decode";
          processed=await codec.decode(valid,stage.codec);if(processed.width!==original.width||processed.height!==original.height)throw Error("Decoded dimensions changed");
        }
        stream={bytes,clean:valid,codec:stage.codec,warning};
      }
      previous=processed;
      log.push({index:i+1,codec:stage.codec,quality:stage.quality,bytes:bytes?.length??null,warning,err:Math.sqrt(C.metrics(original,processed).mse)});
      progress(i+1,s.generations);
    }
    return {original,processed:previous,stream,log,effective:s,temporal};
  }
  class Workspace{
    constructor(root,env){
      this.root=root;this.env=env;this.doc=root.ownerDocument;this.q=s=>root.querySelector(s);this.all=s=>Array.from(root.querySelectorAll(s));this.action=s=>this.q('[data-action="'+s+'"]');
      this.state=C.defaults();this.batchRun=null;this.batchResult=null;this.measurements={};this.mediumTargets={audio:"audioBits",image:"quality1"};this.temporalHistory={};this.temporalIndex=0;this.audioDetail=null;this.audioProcessingError="";this.loopPlayback=null;this.monitorMode=null;this.audioWorker=null;this.audioDirtyAt=0;this.lastAudioVisual=-Infinity;this.source={kind:"pattern",pattern:"bars",name:"Colour bars",width:16,height:9,info:{Type:"Generated image"}};this.projectSource=null;this.phase=0;this.playing=false;this.last=env.performance.now();this.lastRender=-Infinity;this.dirty=true;this.revision=0;this.rendering=false;this.loading=false;this.loadEpoch=0;this.exporting=null;this.live=null;this.take=null;this.pixel={x:.5,y:.5};
      this.rawCanvas=this.doc.createElement("canvas");this.encodeCanvas=this.doc.createElement("canvas");this.decodeCanvas=this.doc.createElement("canvas");this.captureCanvas=this.doc.createElement("canvas");this.originalCanvas=this.q("[data-original]");this.processedCanvas=this.q("[data-processed]");
      this.stageList=this.q("[data-stage-list]");this.grid=this.q("[data-panels]");this.panels=Array.from(this.grid.children);this.panelIds=this.panels.map(p=>p.dataset.panel);this.arranging=false;
      this.stageList.addEventListener("input",e=>this.stageInput(e));
      root.addEventListener("input",e=>this.input(e));root.addEventListener("click",e=>this.click(e));
      this.q("[data-source-file]").addEventListener("change",e=>{const file=e.target.files?.[0];e.target.value="";if(file)this.loadFile(file);});
      this.q("[data-attach-file]").addEventListener("change",e=>{const file=e.target.files?.[0];e.target.value="";if(file)this.attach(file);});
      const player=this.q("[data-audio-player]");
      player.addEventListener("ended",()=>{if(this.monitorMode&&!this.loopPlayback){this.audioStop();this.syncAudioTransport();}});
      player.addEventListener("error",()=>{if(this.monitorMode&&this.audioURL)this.playbackStatus("Audio player could not play this decoded WAV. Try Listen again or export WAV.");});
      for(const canvas of [this.originalCanvas,this.processedCanvas]){
        canvas.addEventListener("pointerdown",e=>{
          if(!this.result?.original||!isVisual(this.source)||e.button>0)return;
          const f=this.result.original,p=C.monitorPoint(f.width,f.height,canvas.getBoundingClientRect(),e.clientX,e.clientY);if(p)this.inspectPoint(p);
        });
        canvas.addEventListener("keydown",e=>{
          const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!direction||!this.result?.original||!isVisual(this.source))return;
          e.preventDefault();const f=this.result.original,n=e.shiftKey?10:1,x=clamp(Math.min(f.width-1,Math.floor(this.pixel.x*f.width))+direction[0]*n,0,f.width-1),y=clamp(Math.min(f.height-1,Math.floor(this.pixel.y*f.height))+direction[1]*n,0,f.height-1);
          this.inspectPoint({x:(x+.5)/f.width,y:(y+.5)/f.height});
        });
      }
      this.setupGraph();this.setupLayout();this.sync(true);this.inspect();this.renderSoon();
      const S=env.CabinetSession,panelGroups={colour:"Colour space",generations:"Image encoding",artefacts:"Image artefacts",modulation:"Modulation",audio:"Audio format","audio-generations":"Audio encoding","patch-controls":"Patch controls","audio-effects":"Audio artefacts",temporal:"Time displacement",routing:"Measurement routing"};
      const controls=S?this.all("[data-key]"):[],byKey=new Map(controls.map(el=>[el.dataset.key,panelGroups[el.closest("[data-panel]")?.dataset.panel]]));
      const groupFor=k=>["residualGain","patchLevel","dynamicsMakeup","audioLoop","duration","resolution","fps","audioBitrate"].includes(k)?null:byKey.get(k);
      const restore=doc=>{const settings=C.readRecipe(doc);this.state=settings;this.usePattern();this.state.target=settings.target;this.sync(true);};
      this.session=S?.attach({root,env,kind:"compression",capture:()=>C.project(this.state),restore,reset:restore,
        busy:()=>!!(this.exporting||this.live||this.loading||this.batchRun),groups:Object.values(panelGroups),
        randomise:locks=>{
          const next=clone(this.state),rules=X.rulesFromControls(controls);
          S.randomise(next,rules,groupFor,locks);
          if(!locks.has("Image encoding"))next.stages=next.stages.map(stage=>({...stage,codec:["jpeg","png","webp","qoi","gif"][Math.floor(Math.random()*5)],quality:15+Math.floor(Math.random()*80)}));
          this.state=C.validateSettings(next);this.prior=null;this.temporalHistory={};this.temporalIndex=0;this.source.renderer?.reset();
          this.sync(true);this.inspect();this.renderSoon();
        }});
      this.env.requestAnimationFrame(t=>this.tick(t));
      this.env.addEventListener("pagehide",()=>{if(this.layout.gesture)this.layout.finish();this.stopLive();this.audioStop();this.cancelAudioJob();});
      this.doc.addEventListener("visibilitychange",()=>{if(this.doc.hidden){this.playing=false;this.stopLive();this.audioStop();this.sync();}});
    }
    create(tag,value){const el=this.doc.createElement(tag);if(value!==undefined)el.textContent=value;return el;}
    status(message){this.q("[data-process-status]").textContent=message;}
    importStatus(message,state="info"){const el=this.q("[data-import-status]");if(el){el.textContent=message;el.dataset.state=state;}}
    playbackStatus(message){const el=this.q("[data-loop-status]");if(el)el.textContent=message;}
    importBlocked(){
      if(this.loading)return "Another file is being imported. Wait for it to finish.";
      if(this.batchRun)return "Stop the long-run encoding experiment before importing a file.";
      if(this.exporting||this.live)return "Stop the recording or export before importing a file.";
      return "";
    }
    checkFile(file){
      if(!file.size)throw Error("The file is empty. Select a non-empty file.");
      if(file.size>C.MAX_FILE)throw Error("File is "+bytesLabel(file.size)+"; the maximum is 64 MiB. Choose a smaller file or excerpt.");
    }
    exportStatus(message){this.q("[data-export-status]").textContent=message;}
    mime(codec){return this.env.MediaRecorder?.isTypeSupported?mimeCandidates[codec]?.find(m=>this.env.MediaRecorder.isTypeSupported(m))||"":"";}
    writeFrame(canvas,frame){
      if(canvas.width!==frame.width)canvas.width=frame.width;if(canvas.height!==frame.height)canvas.height=frame.height;
      const ctx=canvas.getContext("2d"),data=ctx.createImageData(frame.width,frame.height);data.data.set(frame.data);ctx.putImageData(data,0,0);
    }
    canvasFrame(canvas){const ctx=canvas.getContext("2d",{willReadFrequently:true});return {width:canvas.width,height:canvas.height,data:ctx.getImageData(0,0,canvas.width,canvas.height).data};}
    async decodeImage(blob){
      if(this.env.createImageBitmap)return this.env.createImageBitmap(blob);
      const url=this.env.URL.createObjectURL(blob),im=new this.env.Image();
      try{await new Promise((resolve,reject)=>{im.onload=resolve;im.onerror=()=>reject(Error("Browser image decoder rejected the file."));im.src=url;});return im;}
      finally{this.env.URL.revokeObjectURL(url);}
    }
    async encode(frame,format,quality){
      if(format==="ycocg-png")return this.encode(C.packYCoCg(frame),"png",100);
      const portable=C.encodePortable(frame,format);if(portable)return portable;
      if(format==="gif"){const gif=new I.GifWriter(frame.width,frame.height,10,true,50);gif.add(frame.data,10);return new Uint8Array(await gif.finish().arrayBuffer());}
      const mime=C.nativeMimes[format];if(!mime)throw Error("Encoder unavailable for "+format);
      this.writeFrame(this.encodeCanvas,frame);
      const blob=await new Promise((resolve,reject)=>this.encodeCanvas.toBlob(b=>b?.type===mime?resolve(b):reject(Error(names[format]+" encoder unavailable in this browser.")),mime,quality/100));
      return new Uint8Array(await blob.arrayBuffer());
    }
    async decode(bytes,format){
      if(format==="ycocg-png")return C.unpackYCoCg(await this.decode(bytes,"png"));
      const portable=C.decodePortable(bytes,format);if(portable)return portable;
      const mime=C.nativeMimes[format];if(!mime)throw Error("Decoder unavailable for "+format);
      const image=await this.decodeImage(new Blob([bytes],{type:mime}));
      try{const w=image.width||image.naturalWidth,h=image.height||image.naturalHeight;C.size(w,h);this.decodeCanvas.width=w;this.decodeCanvas.height=h;this.decodeCanvas.getContext("2d",{willReadFrequently:true}).drawImage(image,0,0);return this.canvasFrame(this.decodeCanvas);}
      finally{image.close?.();}
    }
    drawScaled(source,w,h){this.rawCanvas.width=w;this.rawCanvas.height=h;const ctx=this.rawCanvas.getContext("2d",{willReadFrequently:true});ctx.clearRect(0,0,w,h);ctx.drawImage(source,0,0,w,h);return this.canvasFrame(this.rawCanvas);}
    dimensions(source=this.source,state=this.state){return fits(source.width??16,source.height??9,state.resolution);}
    async frameAt(source,s,phase,historyPhase=phase){
      const [w,h]=this.dimensions(source,s);
      if(source.kind==="pattern")return C.pattern(source.pattern,w,h,phase,s.seed);
      if(source.kind==="image")return this.drawScaled(source.image,w,h);
      if(source.kind==="raster"){this.writeFrame(this.decodeCanvas,source.frame);return this.drawScaled(this.decodeCanvas,w,h);}
      if(source.kind==="video"){
        const duration=Number.isFinite(source.video.duration)?Math.min(source.video.duration,s.duration):s.duration,time=clamp(phase*duration,0,Math.max(0,duration-.005));await this.seek(source.video,time);return this.drawScaled(source.video,w,h);
      }
      if(source.kind==="optical"||source.kind==="signal"){
        const r=source.renderer;r.resize(w,h);
        let state=source.state;
        if(source.kind==="signal"){
          const beat=phase*state.values.bars*4,effective=S.routed(state,S.signals(state,beat));
          const travel={a:phase*effective.tunnelTravel*effective.tunnelSpeed,b:phase*effective.tunnelTravelB*effective.tunnelSpeedB};
          state=S.visualState(effective,!!source.renderer.uploads.a,phase,travel);
        }
        // All source settings are validated by the original Cabinet reader.
        const f=r.render(state,phase,true,historyPhase);return C.frame(f.width,f.height,f.data);
      }
      throw Error("Select an image or video source.");
    }
    seek(video,t){
      if(video.readyState>=2&&Math.abs(video.currentTime-t)<.012)return Promise.resolve();
      return new Promise((resolve,reject)=>{
        let timer;const clean=()=>{this.env.clearTimeout(timer);video.removeEventListener("seeked",done);video.removeEventListener("error",fail);},done=()=>{clean();resolve();},fail=()=>{clean();reject(Error("Could not seek to the requested frame."));};
        video.addEventListener("seeked",done,{once:true});video.addEventListener("error",fail,{once:true});timer=this.env.setTimeout(fail,6000);
        try{video.currentTime=t;}catch{fail();}
      });
    }
    async loadMediaElement(file,video=true){
      const el=this.doc.createElement(video?"video":"audio"),url=this.env.URL.createObjectURL(file);el.preload=video?"auto":"metadata";el.muted=true;el.playsInline=true;
      try{
        await new Promise((resolve,reject)=>{let timer;const clear=()=>{this.env.clearTimeout(timer);el.onloadeddata=el.onloadedmetadata=el.onerror=null;},done=()=>{clear();resolve();},fail=()=>{clear();const code=el.error?.code;reject(Error(code===2?"Browser could not read the local file.":code===3?"Browser found the media but could not decode it; it may be damaged.":"Browser does not recognise or support this container or codec."));};
          if(video)el.onloadeddata=done;else el.onloadedmetadata=done;el.onerror=fail;timer=this.env.setTimeout(()=>{clear();reject(Error("Timed out while reading media metadata or the first frame."));},10000);el.src=url;el.load();});
        if((!video&&!Number.isFinite(el.duration))||Number.isNaN(el.duration)||el.duration<=0)throw Error("Media duration could not be determined; the file may be incomplete.");
        return {el,url};
      }catch(e){el.removeAttribute("src");el.load();this.env.URL.revokeObjectURL(url);throw e;}
    }
    disposeSource(source){
      if(!source)return;
      if(source.kind==="video"){source.video.pause();source.video.removeAttribute("src");source.video.load();this.env.URL.revokeObjectURL(source.url);}
      if(source.kind==="image")source.image.close?.();
      if(source.renderer)for(const image of new Set(Object.values(source.renderer.uploads)))image?.close?.();
    }
    audioStop(){
      this.monitorMode=null;const player=this.q("[data-audio-player]");player?.pause();if(player){player.loop=false;player.hidden=true;}
      if(this.audioURL){this.env.URL.revokeObjectURL(this.audioURL);this.audioURL=null;player.removeAttribute("src");player.load();}
      if(this.loopPlayback){const loop=this.loopPlayback;this.loopPlayback=null;try{loop.node?.stop();}catch{}try{loop.ctx.close()?.catch(()=>{});}catch{}}
      if(this.q("[data-loop-status]"))this.q("[data-loop-status]").textContent="";
    }
    setSource(source,{preserveProject=false}={}){
      const old=this.source;this.audioStop();
      if(old!==source&&old!==this.projectSource)this.disposeSource(old);
      if(!preserveProject){
        if(this.projectSource&&this.projectSource!==old&&this.projectSource!==source)this.disposeSource(this.projectSource);
        if(this.projectSource===old&&old!==source)this.disposeSource(old);
        this.projectSource=["optical","signal"].includes(source.kind)?source:null;
      }
      const oldMedium=old.kind==="audio"?"audio":"image",nextMedium=source.kind==="audio"?"audio":"image",isAudioTarget=/^(audio|spectral|packet|buffer|midBits|sideBits)/.test(this.state.target);
      if((oldMedium==="audio")===isAudioTarget)this.mediumTargets[oldMedium]=this.state.target;
      if((nextMedium==="audio")!==isAudioTarget)this.state.target=this.mediumTargets[nextMedium];
      this.source=source;this.phase=0;this.playing=false;this.result=null;this.audioResult=null;this.audioDetail=null;this.audioProcessingError="";this.prior=null;this.temporalHistory={};this.temporalIndex=0;
      if(source.kind==="pattern")this.state.pattern=source.pattern;
      if(source.kind==="audio")this.drawAudio(source.audio,null);
      this.sync(true);this.inspect();this.drawVisualiser();this.renderSoon();
    }
    usePattern(){
      const pattern=this.state.pattern;if(pattern==="synth"){const patch=S.project(S.defaults());this.setSource({kind:"audio",name:"Synth patch",patch,audio:C.renderPatch(patch,this.state.duration,44100,this.state),info:{Type:"Generated synthesiser patch",Format:"PCM"}});}
      else if(pattern==="tone"||pattern==="sweep")this.setSource({kind:"audio",name:patternNames[pattern],audio:C.tone(pattern,this.state.duration),info:{Type:"Generated test tone",Format:"PCM"}});
      else this.setSource({kind:"pattern",pattern,name:patternNames[pattern],width:16,height:9,info:{Type:"Generated image",Format:"RGBA"}});
    }
    async patchProject(data,file){
      if(data?.format==="heketrocera-compression-cabinet"){this.state=C.readRecipe(data);if(this.source.kind==="pattern"&&["tone","sweep","synth"].includes(this.state.pattern))this.usePattern();else if(this.source.kind==="pattern"){this.source.pattern=this.state.pattern;this.source.name=patternNames[this.state.pattern];}this.sync(true);this.inspect();this.renderSoon();this.status("Recipe imported · existing media retained.");return null;}
      if(data?.format==="heketrocera-image-toys"){
        const response=await this.env.fetch("../optical-cabinet/");if(!response.ok)throw Error("Optical validation schema unavailable.");
        const doc=new this.env.DOMParser().parseFromString(await response.text(),"text/html"),project=X.readProject(data,X.rulesFromControls(doc.querySelectorAll("[data-key]")));
        // A saved Google Font is not an instruction to fetch an external font.
        if(I.FONTS.includes(project.state.text.font))project.state.text.font=I.defaults().text.font;
        const [w,h]=project.state.resolution.split("x").map(Number);
        return {kind:"optical",name:file.name,width:w,height:h,state:project.state,assets:project.assets,renderer:new I.Renderer(this.doc.createElement("canvas"),()=>this.doc.createElement("canvas")),info:{Type:"Optical Cabinet project",Duration:project.state.duration+" s",Format:"JSON settings"},note:"Procedural layers and graph are restored. Reattach image layers below; external fonts use the local fallback. Export duration is set in this cabinet."};
      }
      if(data?.format==="heketrocera-signal-toys"){
        const state=S.validate(data),[w,h]=state.values.resolution.split("x").map(Number);return {kind:"signal",name:file.name,width:w,height:h,state:{...state,format:data.format},renderer:new I.Renderer(this.doc.createElement("canvas"),()=>this.doc.createElement("canvas")),assets:{},info:{Type:"Synaesthetic Cabinet project",Duration:(state.values.bars*240/state.values.bpm).toFixed(2)+" s",Format:"JSON settings"},note:"Shared transport and procedural visuals restored. Audio-reactive measurements are not available in this offline preview; Render patch audio creates a separate approximate synthesiser take."};
      }
      if(data?.format==="heketrocera-audio-toys"){
        const response=await this.env.fetch("../acoustic-cabinet/");if(!response.ok)throw Error("Acoustic validation schema unavailable.");
        const doc=new this.env.DOMParser().parseFromString(await response.text(),"text/html"),project=A.readProject(data,doc),audio=C.renderPatch(project,this.state.duration,44100,this.state);
        return {kind:"audio",name:file.name,audio,patch:project,info:{Type:"Acoustic Cabinet project",Format:"JSON settings"},note:"Approximate synth patch render. Recorded loops, microphone input and live effects are not embedded in JSON."};
      }
      throw Error("JSON is not a supported Cabinet project or Compression recipe.");
    }
    async getImage(file,detected){
      const portable={QOI:"qoi",PPM:"ppm",PGM:"pgm",PBM:"pbm",TGA:"tga",PCX:"pcx",RGBE:"rgbe"}[detected.format];
      if(portable){const f=C.decodePortable(new Uint8Array(await file.arrayBuffer()),portable),canvas=this.doc.createElement("canvas");this.writeFrame(canvas,f);return {image:canvas,width:f.width,height:f.height,portableFrame:f};}
      if(["FLIF","BPG"].includes(detected.format))throw Error(detected.format+" detected. Its genuine decoder is not bundled in this version; use the YCoCg / progressive experiment with a supported image.");
      let image;try{image=await this.decodeImage(file);}catch{throw Error(detected.format+" detected but this browser could not decode it. Try PNG, JPEG, WebP, QOI or Netpbm.");}
      const width=image.width||image.naturalWidth,height=image.height||image.naturalHeight;
      try{C.size(width,height);}catch(e){image.close?.();throw e;}
      return {image,width,height};
    }
    audioExcerpt(audio,read){
      if(!audio.channels[0]?.length||!Number.isFinite(audio.duration)||audio.duration<=0)throw Error("Media contains no usable audio samples.");
      const applied={start:audio.start||0,length:audio.channels[0].length/audio.rate};
      return {audio,excerpt:{total:audio.duration,read,applied,selected:{...applied}}};
    }
    async getAudio(file,detected,durationHint){
      const format=detected.format||"Audio";
      if(format==="WAV"){
        const bytes=new Uint8Array(await file.arrayBuffer());let reader=C.readWav,wav=reader(bytes);
        if(!wav){reader=CA.readWav;wav=reader(bytes);}
        if(wav)return this.audioExcerpt(wav,(start,length)=>reader(bytes,start,length));
      }
      // Native decodeAudioData needs the entire compressed track. Bound its
      // allocation independently of the much smaller processing excerpt.
      let duration=durationHint;
      if(!Number.isFinite(duration)||duration<=0){
        let media;
        try{
          try{media=await this.loadMediaElement(file,false);}catch(error){throw Error(format+" detected. "+error.message+" Try a PCM WAV or another browser-supported audio format.");}
          duration=media.el.duration;
        }finally{if(media){media.el.removeAttribute("src");media.el.load();this.env.URL.revokeObjectURL(media.url);}}
      }
      const nativeLimit=600;
      if(!Number.isFinite(duration)||duration<=0)throw Error("Media duration could not be determined.");
      if(duration>nativeLimit)throw Error(format+" is "+duration.toFixed(2)+" seconds long. Browser decoding is limited to 10 minutes per compressed source to protect memory; use a shorter file or a supported WAV. Processing any excerpt is limited to 30 seconds.");
      const Offline=this.env.OfflineAudioContext||this.env.webkitOfflineAudioContext;
      if(!Offline)throw Error("This browser does not provide local Web Audio decoding. Try a PCM WAV.");
      let decoded;
      try{decoded=await new Offline(1,1,44100).decodeAudioData(await file.arrayBuffer());}
      catch{throw Error(format+" metadata was readable, but the browser could not decode its audio track. The codec may be unsupported, the file damaged or the video may contain no audio. Try a PCM WAV.");}
      if(!decoded.length||!decoded.numberOfChannels||!Number.isFinite(decoded.duration))throw Error(format+" contains no usable audio samples.");
      if(decoded.duration>nativeLimit+.05)throw Error("Decoded audio exceeds the 10-minute safety limit.");
      const read=(start=0,length=C.MAX_AUDIO)=>{
        const {first,n}=C.audioRange(decoded.length,decoded.sampleRate,start,length);
        return {rate:decoded.sampleRate,channels:Array.from({length:Math.min(2,decoded.numberOfChannels)},(_,i)=>decoded.getChannelData(i).slice(first,first+n)),duration:decoded.length/decoded.sampleRate,start:first/decoded.sampleRate};
      };
      return this.audioExcerpt(read(),read);
    }
    syncExcerpt(){
      const ex=this.source.excerpt,group=this.q("[data-audio-excerpt]");group.hidden=!ex;if(!ex)return;
      const start=this.q("[data-excerpt-start]"),length=this.q("[data-excerpt-length]"),max=Math.min(C.MAX_AUDIO,ex.total),busy=!!this.importBlocked(),changed=Math.abs(ex.selected.start-ex.applied.start)>1e-7||Math.abs(ex.selected.length-ex.applied.length)>1e-7;
      length.min=String(Math.min(.1,max));length.max=String(max);length.value=String(ex.selected.length);length.disabled=busy||max<=.1;
      start.max=String(Math.max(0,ex.total-ex.selected.length));start.value=String(ex.selected.start);start.disabled=busy||Number(start.max)<=0;
      start.setAttribute("aria-valuetext",ex.selected.start.toFixed(2)+" seconds");length.setAttribute("aria-valuetext",ex.selected.length.toFixed(2)+" seconds");
      this.q("[data-excerpt-total]").textContent=ex.total.toFixed(2)+" s";
      this.q("[data-excerpt-start-value]").textContent=ex.selected.start.toFixed(2)+" s";
      this.q("[data-excerpt-length-value]").textContent=ex.selected.length.toFixed(2)+" s";
      this.q("[data-excerpt-end]").textContent=(ex.selected.start+ex.selected.length).toFixed(2)+" s";
      const status=changed?"Selection not applied · currently processing ":"Processing ";
      this.q("[data-excerpt-status]").textContent=status+ex.applied.start.toFixed(2)+"–"+(ex.applied.start+ex.applied.length).toFixed(2)+" s.";
      this.action("apply-excerpt").disabled=busy||!changed;
    }
    selectExcerpt(el){
      const ex=this.source.excerpt;if(!ex||this.importBlocked()||el.disabled)return;
      const max=Math.min(C.MAX_AUDIO,ex.total),value=Number(el.value);if(!Number.isFinite(value))return;
      // Preserve exact endpoints (including sub-centisecond source tails).
      const rounded=Math.abs(value-Number(el.max))<1e-7?value:Math.round(value*100)/100;
      if(el.hasAttribute("data-excerpt-length"))ex.selected.length=clamp(rounded,Math.min(.1,max),max);
      else ex.selected.start=rounded;
      ex.selected.start=clamp(ex.selected.start,0,Math.max(0,ex.total-ex.selected.length));this.syncExcerpt();
    }
    async applyExcerpt(){
      const source=this.source,ex=source.excerpt;if(!ex||this.importBlocked())return;
      const selection={...ex.selected};this.loading=true;this.playing=false;this.revision++;this.cancelAudioJob();this.sync();
      try{
        await this.waitForPreview();
        const audio=ex.read(selection.start,selection.length),applied={start:audio.start||0,length:audio.channels[0].length/audio.rate};
        if(!audio.channels[0]?.length)throw Error("Selected range contains no samples.");
        this.setSource({...source,audio,excerpt:{...ex,applied,selected:{...applied}}});
        this.importStatus("Excerpt applied · "+source.name+" · "+applied.start.toFixed(2)+"–"+(applied.start+applied.length).toFixed(2)+" s. Listen in the Comparison monitor.","success");
      }catch(e){this.importStatus("Could not apply excerpt · "+e.message+" Previous excerpt retained.","error");}
      finally{this.loading=false;this.sync();this.dirty=true;}
    }
    async loadFile(file){
      const blocked=this.importBlocked();if(blocked){this.importStatus(file.name+" · "+blocked,"error");return;}
      try{this.checkFile(file);}catch(e){this.importStatus(file.name+" · "+e.message+" Current source retained.","error");return;}
      const token=++this.loadEpoch;this.loading=true;this.playing=false;this.revision++;this.cancelAudioJob();this.sync();this.importStatus("Inspecting "+file.name+" ("+bytesLabel(file.size)+")…","loading");let source;
      try{
        await this.waitForPreview();
        // A header is inspected before type-specific decoding. Container
        // detection does not pretend to determine an ambiguous track type.
        const d=C.identify(new Uint8Array(await file.slice(0,4096).arrayBuffer()),file.name,file.type),info={Type:d.kind,Format:d.format||"Unknown",Codec:d.codec||"Not identified",Detection:d.confidence,"File size":bytesLabel(file.size)};
        this.importStatus(file.name+" · "+(d.format||"Unknown format")+" detected. Decoding locally…","loading");
        if(d.kind==="project"){
          if(file.size>1024*1024)throw Error("Project JSON exceeds 1 MiB.");
          let data;try{data=JSON.parse(await file.text());}catch{throw Error("This is not valid JSON. Select a Cabinet project exported as JSON.");}
          source=await this.patchProject(data,file);
          if(source)source.info={...source.info,"File size":bytesLabel(file.size)};
        }else if(d.kind==="image"){
          const decoded=await this.getImage(file,d);source={kind:decoded.portableFrame?"raster":"image",name:file.name,...decoded,frame:decoded.portableFrame,info,note:d.format==="RGBE"?"Radiance shared-exponent linear RGB is decoded to the SDR working raster; high dynamic range and alpha cannot be preserved.":["GIF","WebP","PNG"].includes(d.format)?"Still-image import uses the browser-decoded frame; use a video source for temporal imports.":""};
        }else if(d.kind==="audio"){
          const decoded=await this.getAudio(file,d);source={kind:"audio",name:file.name,file,...decoded,info:{...info,Type:"Audio"},note:decoded.audio.sourceBits||decoded.audio.sourceCodec?"Audio decoded locally.":"Non-PCM media is decoded at the browser's working sample rate."};
        }else if(d.kind==="video"||d.kind==="media"){
          let media;
          try{media=await this.loadMediaElement(file,true);}catch(error){if(d.kind==="video")throw Error((d.format||"Video")+" detected. "+error.message+" Try a browser-supported MP4 or WebM.");}
          if(media?.el.videoWidth){
            try{C.size(media.el.videoWidth,media.el.videoHeight);}catch(e){media.el.removeAttribute("src");media.el.load();this.env.URL.revokeObjectURL(media.url);throw e;}
            source={kind:"video",name:file.name,file,video:media.el,url:media.url,width:media.el.videoWidth,height:media.el.videoHeight,info:{...info,Type:"Video",Duration:Number.isFinite(media.el.duration)?media.el.duration.toFixed(2)+" s":"Unknown · selected excerpt"},note:"Preview uses the first selected loop duration of video. Original audio is not included in processed video exports. Use video soundtrack to experiment with its audio separately."};
          }else{
            if(media){media.el.removeAttribute("src");media.el.load();this.env.URL.revokeObjectURL(media.url);}
            const decoded=await this.getAudio(file,d);source={kind:"audio",name:file.name,file,...decoded,info:{...info,Type:"Audio"}};
          }
        }else throw Error("Unrecognised media signature"+(d.format?" for ."+d.format.toLowerCase():"")+". The file may be damaged or unsupported. Select a supported image, audio or video file, or Cabinet project JSON.");
        if(token!==this.loadEpoch){this.disposeSource(source);return;}
        if(source){this.setSource(source);const note=source.excerpt?.total>C.MAX_AUDIO?" First "+C.MAX_AUDIO+" seconds selected; choose another range below.":"";this.importStatus("Loaded "+source.name+" · "+(source.info?.Format||source.kind)+"."+note,"success");}
        else this.importStatus("Recipe imported · "+file.name+". Existing media retained.","success");
        this.session?.save();
      }catch(e){if(token===this.loadEpoch)this.importStatus("Could not import "+file.name+" · "+(e.message||"Unknown decoding error.")+" Current source retained.","error");}
      finally{if(token===this.loadEpoch){this.loading=false;this.sync();this.dirty=true;}}
    }
    async videoAudio(){
      const file=this.source.file;if(this.source.kind!=="video"||!file)return;
      const blocked=this.importBlocked();if(blocked){this.importStatus(blocked,"error");return;}
      this.loading=true;this.playing=false;this.revision++;this.cancelAudioJob();this.sync();this.importStatus("Decoding soundtrack from "+file.name+"…","loading");
      try{
        await this.waitForPreview();
        const decoded=await this.getAudio(file,{format:this.source.info?.Format||"Video"},this.source.video.duration);
        this.setSource({kind:"audio",name:file.name+" · soundtrack",videoFile:file,...decoded,info:{Type:"Video soundtrack",Format:"Decoded PCM"},note:"Processed independently from the video. Return to video to work with its image frames."});
        this.importStatus("Soundtrack loaded · "+file.name+". Listen in the Comparison monitor.","success");
      }catch(e){this.importStatus("Could not import soundtrack from "+file.name+" · "+e.message+" Video retained.","error");}
      finally{this.loading=false;this.sync();}
    }
    async attach(file){
      const blocked=this.importBlocked();if(blocked){this.importStatus(file.name+" · "+blocked,"error");return;}
      if(!this.projectSource){this.importStatus("Open a Cabinet image project before reattaching an image.","error");return;}
      try{this.checkFile(file);}catch(e){this.importStatus(file.name+" · "+e.message,"error");return;}
      const project=this.projectSource,id=this.q("[data-attach-channel]").value,token=++this.loadEpoch;this.loading=true;this.revision++;this.sync();this.importStatus("Reading "+file.name+"…","loading");
      try{await this.waitForPreview();const d=C.identify(new Uint8Array(await file.slice(0,64).arrayBuffer()),file.name,file.type);if(d.kind!=="image")throw Error("Select an image file.");
        const result=await this.getImage(file,d);if(project!==this.projectSource||token!==this.loadEpoch){result.image.close?.();return;}
        if(project.kind==="signal"){project.renderer.uploads.a?.close?.();project.renderer.uploads.a=project.renderer.uploads.b=result.image;}
        else{project.renderer.uploads[id]?.close?.();project.renderer.uploads[id]=result.image;}
        project.renderer.reset();this.importStatus("Image reattached · "+file.name,"success");this.renderSoon();
      }catch(e){this.importStatus("Could not reattach "+file.name+" · "+e.message+" Previous image retained.","error");}finally{if(token===this.loadEpoch){this.loading=false;this.sync();this.renderSoon();}}
    }
    inspect(){
      const source=this.source,info={Name:source.name,...source.info};
      if(source.kind==="audio"){const a=source.audio;Object.assign(info,{"Decoded rate":a.rate.toLocaleString("en-GB")+" Hz",Channels:a.channels.length,Duration:(a.channels[0].length/a.rate).toFixed(2)+" s",...(source.excerpt?{"Source duration":source.excerpt.total.toFixed(2)+" s","Applied excerpt":source.excerpt.applied.start.toFixed(2)+"–"+(source.excerpt.applied.start+source.excerpt.applied.length).toFixed(2)+" s"}:{}),...(a.sourceBits?{"Source bit depth":a.sourceBits}:{}),...(a.sourceCodec?{"Source codec":a.sourceCodec}:{})});}
      else{const [w,h]=this.dimensions();Object.assign(info,{Dimensions:source.kind==="pattern"?"Procedural":source.width+" × "+source.height,"Working frame":w+" × "+h});}
      this.list(this.q("[data-inspector]"),info);this.q("[data-source-note]").textContent=source.note||"";
      const project=this.projectSource,group=this.q("[data-attach-group]"),sel=this.q("[data-attach-channel]");group.hidden=!project||!isVisual(source);
      if(project){const ids=project.kind==="signal"?["a"]:project.state.layerOrder.filter(id=>project.state[id].source==="image");group.hidden=!ids.length||!isVisual(source);sel.replaceChildren(...ids.map(id=>{const o=this.create("option",id.toUpperCase()+(project.assets?.[id]?" · "+project.assets[id]:""));o.value=id;return o;}));}
      const videoAudio=this.action("video-audio"),returnVideo=this.action("return-video");
      if(videoAudio)videoAudio.hidden=source.kind!=="video"||!source.file;
      if(returnVideo)returnVideo.hidden=!source.videoFile;
      this.q("[data-project-audio]").hidden=project?.kind!=="signal";this.action("patch-audio").hidden=source.kind==="audio";this.action("patch-image").hidden=source.kind!=="audio";
    }
    list(node,values){node.replaceChildren(...Object.entries(values).flatMap(([k,v])=>[this.create("dt",k),this.create("dd",String(v))]));}
    setupLayout(){
      const consent=this.env.HeketroceraCookies,ids=this.panelIds;
      const snapshot=()=>({order:Array.from(this.grid.children,p=>p.dataset.panel),preferred:this.layout.preferred,positions:this.layout.positions});
      this.reflectLayout=()=>{if(!this.layout)return;this.grid.dataset.arranging=String(this.arranging);this.action("arrange").setAttribute("aria-pressed",String(this.arranging));this.action("free").setAttribute("aria-pressed",String(this.layout.preferred));for(const p of this.panels){p.querySelector(".it-panel-tools").hidden=!this.arranging;p.querySelector("[data-free-move]").hidden=!this.layout.active;p.querySelector("[data-free-resize]").hidden=!this.layout.active;for(const b of p.querySelectorAll("[data-move-order]"))b.hidden=this.layout.active;}};
      const reflectRemember=message=>{const on=consent?.allows("compressionWorkspace")===true,b=this.action("remember-layout");b.setAttribute("aria-pressed",String(on));b.disabled=typeof consent?.set!=="function";const text=message??(on?"Layout remembered in this browser.":"");if(this.q("[data-layout-status]").textContent!==text)this.q("[data-layout-status]").textContent=text;};
      this.persistLayout=()=>{const saved=W.saveCompressionLayout(this.env,snapshot(),ids);if(consent?.allows("compressionWorkspace"))reflectRemember(saved?"Layout saved in this browser.":"Browser storage unavailable; arrangement may not survive reload.");return saved;};
      this.layout=new W.FreeLayout(this.grid,this.env,this.reflectLayout,this.persistLayout);
      const saved=W.loadCompressionLayout(this.env,ids);if(saved){for(const id of saved.order)this.grid.append(this.panels.find(p=>p.dataset.panel===id));this.layout.restore(saved);}
      reflectRemember();this.reflectLayout();
      consent?.subscribe((choice,previous)=>{reflectRemember();if(choice?.compressionWorkspace&&!previous?.compressionWorkspace&&!W.loadCompressionLayout(this.env,ids))this.persistLayout();});
      this.rememberLayout=()=>{const on=this.action("remember-layout").getAttribute("aria-pressed")!=="true";consent?.refresh?.(true);consent?.set({...consent.get(),compressionWorkspace:on});if(on)this.persistLayout();};
      for(const b of this.all("[data-move-order]"))b.addEventListener("click",()=>{if(!this.arranging||this.layout.active)return;const p=b.closest("[data-panel]"),direction=Number(b.dataset.moveOrder),list=Array.from(this.grid.children),i=list.indexOf(p);let j=i+direction;while(list[j]?.hidden)j+=direction;if(!list[j])return;if(direction<0)this.grid.insertBefore(p,list[j]);else this.grid.insertBefore(p,list[j].nextElementSibling);this.persistLayout();});
    }
    visibility(){
      const audio=this.source.kind==="audio";for(const p of this.panels){
        const hide=p.classList.contains("cc-visual")&&audio||p.classList.contains("cc-audio")&&!audio,was=p.hidden;p.hidden=hide;
        if(was&&!hide&&this.layout?.active&&!this.layout.positions[p.dataset.panel]){
          // Commission a never-arranged panel below the visible free windows.
          const y=Math.max(0,...this.panels.filter(x=>x!==p&&!x.hidden).map(x=>(this.layout.positions[x.dataset.panel]?.y||0)+x.offsetHeight+16));
          this.layout.positions[p.dataset.panel]={x:0,y,w:.6,z:99};
        }
      }
      if(this.layout?.active)this.layout.apply();
    }
    routeSettings(s,medium){return C.routeSettings(s,this.measurements,medium);}
    updateMeasurements(result,medium){
      if(medium==="audio"){const m=result.metrics;Object.assign(this.measurements,{audioError:clamp(m.err*4),audioSpectralLoss:m.highBandLoss,audioRatio:clamp(Math.log2(Math.max(1,m.ratio))/4),audioPacketLoss:m.packetLoss});}
      else{const m=C.metrics(result.original,result.processed),ratio=result.stream?result.original.data.length/result.stream.bytes.length:1;Object.assign(this.measurements,{imageError:clamp(Math.sqrt(m.mse)/128),imageRatio:clamp(Math.log2(Math.max(1,ratio))/6),imageBytes:clamp((result.stream?.bytes.length||0)/Math.max(1,result.original.data.length)),imagePacketLoss:result.temporal?.loss||0});}
      this.drawRoutes();
    }
    drawRoutes(){
      const medium=this.source.kind==="audio"?"audio":"image",s=this.state;
      for(let i=1;i<=2;i++){
        const source=s["route"+i+"Source"],target=s["route"+i+"Target"],a=/^(audio|spectral|packet|buffer|midBits|sideBits)/.test(target),v=this.measurements[source];
        this.q('[data-route-status="'+i+'"]').textContent=source==="off"?"Off":!Number.isFinite(v)?"Waiting for a measured result":(a!==(medium==="audio")?"Paused · other medium":"Ready for next pass")+" · "+Math.round(v*100)+"%";
      }
      const labels={audioError:"Audio residual",audioSpectralLoss:"Audio high-band loss",audioRatio:"Audio ratio",audioPacketLoss:"Audio packet loss",imageError:"Image RMS error",imageRatio:"Image ratio",imageBytes:"Image bytes",imagePacketLoss:"Image affected blocks"};
      this.list(this.q("[data-route-measurements]"),Object.fromEntries(Object.entries(this.measurements).map(([k,v])=>[labels[k]||k,Math.round(v*100)+"%"])));
    }
    drawVisualiser(phase=this.phase,animate=false){
      const audio=this.source.kind==="audio",r=audio?this.audioDetail:this.result,mode=V.resolveView(this.state,audio?"audio":"image");
      this.q("[data-visualiser-label]").textContent=V.labels[mode];this.q("[data-visualiser-note]").textContent=V.describe[mode];
      this.writeFrame(this.q("[data-compression-visualiser]"),V.render(mode,r,this.state,phase,320,192,this.pixel,animate));
    }
    drawAudioDetails(r){
      const m=r.metrics;this.q("[data-audio-generation-log]").replaceChildren(...r.log.map(x=>this.create("li",CA.names[x.codec]+" · "+(x.bytes===null?"unencoded":bytesLabel(x.bytes))+" · error "+x.err.toFixed(4)+(Number.isFinite(x.snr)?" · "+x.snr.toFixed(1)+" dB SNR":" · identical"))));
      this.list(this.q("[data-audio-metrics]"),{"Working PCM":r.processed.rate.toLocaleString("en-GB")+" Hz / "+r.processed.channels.length+" ch","Reference rate":r.original.rate.toLocaleString("en-GB")+" Hz","RMS error":m.err.toFixed(5),"SNR":Number.isFinite(m.snr)?m.snr.toFixed(2)+" dB":"∞","High-band energy loss":(100*m.highBandLoss).toFixed(1)+"%","Last stream ratio":m.ratio.toFixed(2)+" : 1","Last packet loss":(100*m.packetLoss).toFixed(1)+"%"});
    }
    syncAudioTransport(){
      const audio=this.source.kind==="audio",blocked=this.loading?"Wait for the file import to finish.":this.exporting||this.live?"Stop the export or recording before starting audio playback.":"",original=audio&&!!this.source.audio?.channels[0]?.length,processed=audio&&!!this.audioDetail,updating=this.dirty||this.rendering;
      for(const name of ["visual-comparison","visual-transport","visual-scrub"])this.q("[data-"+name+"]").hidden=audio;
      this.q("[data-audio-transport]").hidden=!audio;
      this.action("render").textContent=audio?(this.audioProcessingError?"Retry audio processing":"Process audio"):"Process frame";
      let readiness="";
      if(audio){
        if(blocked)readiness=blocked;
        else if(this.audioProcessingError)readiness="Audio processing failed: "+this.audioProcessingError+". "+(processed?"The last completed result is still available. ":"Original audio is available; processed and residual audio are not ready. ")+"Adjust settings or choose Retry audio processing.";
        else if(!processed)readiness="Preparing the processed audio. Listen to the original while the first result is calculated.";
        else if(updating&&this.audioRevision!==this.revision)readiness="Updating processed audio · the last completed result remains available.";
        else readiness="Ready to listen. Residual is the difference between original and processed audio.";
      }
      const note=this.q("[data-audio-readiness]");if(note.textContent!==readiness)note.textContent=readiness;
      for(const mode of ["original","processed","residual"]){
        const b=this.action("listen-"+mode),reason=blocked||(!audio?"Select an audio source.":mode==="original"&&!original?"No decoded original audio available.":mode!=="original"&&!processed?readiness:"");
        b.disabled=!!reason;
        b.setAttribute("title",reason||"Listen to "+mode+" audio");
        b.setAttribute("aria-pressed",String(this.monitorMode===mode));
      }
      const stop=this.action("stop-listen");stop.disabled=!this.monitorMode;stop.setAttribute("title",this.monitorMode?"Stop listening":"No audio is playing");
    }
    sync(rebuild=false,redrawGraph=true){
      const s=this.state,audio=this.source.kind==="audio",busy=!!this.exporting,live=!!this.live;if(/^(audio|spectral|packet|buffer|midBits|sideBits)/.test(s.target)!==audio){this.mediumTargets[audio?"image":"audio"]=s.target;s.target=this.mediumTargets[audio?"audio":"image"];}
      for(const el of this.all("[data-key]")){
        const key=el.dataset.key;if(el.type==="checkbox")el.checked=!!s[key];else if(el.value!==String(s[key]))el.value=String(s[key]);
        const out=this.q('[data-value="'+key+'"]');if(out)out.textContent=s[key]+(el.dataset.unit||"");
        el.disabled=busy||(live&&["resolution","fps","loop","animFormat","videoCodec","videoBitrate"].includes(key));
      }
      if(rebuild)this.renderStages();
      const sampling=s.c1x===s.c2x&&s.c1y===s.c2y?({ "1,1":"444","2,1":"422","2,2":"420","4,1":"411"})[[s.c1x,s.c1y]]||"custom":"custom";
      this.q("[data-chroma-preset]").value=sampling;this.q("[data-chroma-preset]").disabled=busy;
      this.q("[data-envelope-controls]").hidden=s.modMode!=="envelope";this.q("[data-mod-graph-tools]").hidden=s.modMode==="envelope";
      this.q("[data-mod-graph]").dataset.editable=String(s.modMode!=="envelope"&&!busy);if(redrawGraph)this.drawGraph();
      this.action("play").textContent=this.playing?"Pause animation":"Play animation";this.action("play").setAttribute("aria-pressed",String(this.playing));this.action("play").disabled=audio||busy||this.loading;
      this.q("[data-scrub]").disabled=audio||busy||this.loading;this.action("restart").disabled=audio||busy;
      this.action("render").disabled=busy||this.loading;this.action("stream").disabled=busy||!this.result?.stream;
      this.action("add-stage").disabled=busy||s.stages.length>=4;
      for(const el of this.stageList.querySelectorAll("button,select,input"))el.disabled=busy||(el.dataset.stageRemove!==undefined&&s.stages.length===1);
      for(const el of this.all("[data-source-file],[data-attach-file]"))el.disabled=busy||live||this.loading;
      for(const action of ["pattern","patch-audio","patch-image","video-audio","return-video"])if(this.action(action))this.action(action).disabled=busy||live||this.loading;
      for(const action of ["still-export","animation-export","audio-export"])this.action(action).disabled=busy||live||this.loading||(action==="audio-export"? !this.audioResult:!this.result);
      this.q('[data-key="compare"]').disabled=audio||busy;
      const vc=this.q('[data-key="videoCodec"]');for(const o of Array.from(vc.options))o.disabled=s.animFormat==="mp4"?o.value!=="avc":o.value==="avc";
      const video=["webm","mp4"].includes(s.animFormat),codec=s.animFormat==="mp4"?"avc":s.videoCodec==="avc"?"vp8":s.videoCodec;
      if(video&&!this.mime(codec)||s.loop==="continuous"&&!video)this.action("animation-export").disabled=true;
      this.action("animation-export").textContent=s.loop==="continuous"?"Record video":"Export animation";
      this.action("stop-record").hidden=!live;this.action("stop-record").disabled=!live||this.live?.stopping;
      this.action("cancel").hidden=!busy;this.action("cancel").disabled=!busy;this.q("[data-progress]").hidden=!busy&&!live;
      this.q("[data-export-note]").textContent=video?"Native "+(s.animFormat==="mp4"?"MP4 / AVC":codec.toUpperCase()+" / WebM")+" video · "+(this.mime(codec)?"available":"unavailable in this browser")+". Exports are silent; transparency is not guaranteed, and timing depends on encoding performance.":s.loop==="continuous"?"Continuous mode requires WebM or MP4.":"Linked and Ping-pong render modulated frames; the latter doubles duration.";
      const ac=this.q('[data-key="audioCodec"]');for(const o of Array.from(ac.options))o.disabled=o.value!=="wav"&&!CA.portable.includes(o.value)&&!this.mime(o.value);
      if(audio&&s.audioCodec!=="wav"&&!CA.portable.includes(s.audioCodec)&&!this.mime(s.audioCodec))this.action("audio-export").disabled=true;
      this.q("[data-processed-label]").textContent=audio?(this.audioDetail?"Processed":"Processed · waiting"):s.compare==="split"?"Original | processed":s.compare==="difference"?"Absolute difference × 3":"Processed";
      const hasAudio=!!this.audioDetail&&audio,hasPreview=audio?hasAudio:!!this.result;
      for(const a of ["residual-source","residual-export"])this.action(a).disabled=busy||live||!hasAudio||this.loading;
      this.action("audio-stream").disabled=busy||!hasAudio||!this.audioDetail?.stream;
      this.syncAudioTransport();this.syncExcerpt();
      for(const a of ["visualiser-still","visualiser-animation"])this.action(a).disabled=busy||live||!hasPreview||this.loading;
      for(let i=1;i<=4;i++)this.q('[data-key="audioStage'+i+'"]').disabled=busy||i>s.audioStages;
      const patch=audio&&!!this.source.patch;this.q("[data-patch-fields]").hidden=!patch;this.q("[data-patch-empty]").hidden=patch;
      const vv=this.q('[data-key="visualiser"]'),allowed=audio?V.audioViews:V.imageViews;
      for(const option of Array.from(vv.options))option.disabled=option.value!=="auto"&&!allowed.includes(option.value);
      vv.value=allowed.includes(s.visualiser)?s.visualiser:"auto";this.q('[data-key="visualBit"]').disabled=busy||audio;this.q('[data-key="visualChannel"]').disabled=busy||audio;
      const modeTarget=this.q('[data-key="target"]');for(const option of Array.from(modeTarget.options)){const aa=/^(audio|spectral|packet|buffer|midBits|sideBits)/.test(option.value);option.disabled=aa!==audio;}
      this.drawRoutes();this.syncBatch();
      for(const key of ["patchAttack","patchDecay","patchSustain","patchRelease"])this.q('[data-key="'+key+'"]').disabled=busy||!patch||!s.patchEnvelopeOverride;
      if(redrawGraph)this.drawParameters();
      this.syncDetail();
      this.q("[data-original-pane]").hidden=!audio&&s.compare!=="side";this.q("[data-monitors]").dataset.compare=audio?"side":s.compare;this.visibility();
    }
    drawParameters(){
      for(const figure of this.all("[data-param-chart]")){
        const chart=V.parameterChart(figure.dataset.paramChart,this.state,this.source.patch,CA);
        for(const key of ["main","reference","aux","markers"])figure.querySelector('[data-param-line="'+key+'"]').setAttribute("d",chart[key]);
        for(const key of ["left","right","caption"])figure.querySelector('[data-param-label="'+key+'"]').textContent=chart[key];
      }
    }
    renderStages(){
      this.stageList.replaceChildren(...this.state.stages.map((stage,i)=>{
        const box=this.create("div");box.className="cc-stage";
        const top=this.create("div");top.className="cc-stage-header";top.append(this.create("span","Stage "+(i+1)));
        const b=this.create("button","Remove");b.type="button";b.dataset.stageRemove=i;b.setAttribute("aria-label","Remove codec stage "+(i+1));b.disabled=this.state.stages.length===1;top.append(b);
        const pair=this.create("div");pair.className="it-pair";const label=this.create("label","Codec"),select=this.create("select");select.dataset.stageCodec=i;
        for(const format of C.formats){const o=this.create("option",names[format]);o.value=format;select.append(o);}select.value=stage.codec;label.append(select);
        const quality=this.create("label"),title=this.create("span","Quality "),value=this.create("output",stage.quality+"%"),slider=this.create("input");quality.className="it-slider";value.dataset.stageValue=i;title.append(value);slider.type="range";slider.min="0";slider.max="100";slider.value=stage.quality;slider.dataset.stageQuality=i;slider.setAttribute("aria-label","Stage "+(i+1)+" quality");quality.append(title,slider);pair.append(label,quality);box.append(top,pair);return box;
      }));
    }
    stageInput(event){
      if(this.exporting)return;const el=event.target,ci=el.dataset.stageCodec,qi=el.dataset.stageQuality;
      if(ci!==undefined&&C.formats.includes(el.value))this.state.stages[Number(ci)].codec=el.value;
      else if(qi!==undefined){const v=clamp(Number(el.value),0,100);this.state.stages[Number(qi)].quality=v;this.stageList.querySelector('[data-stage-value="'+qi+'"]').textContent=v+"%";}else return;
      this.renderSoon();
    }
    input(event){
      if(this.exporting)return;const el=event.target;
      if(el.hasAttribute("data-excerpt-start")||el.hasAttribute("data-excerpt-length")){this.selectExcerpt(el);return;}
      if(el.hasAttribute("data-scrub")){this.phase=Number(el.value)/1000;this.prior=null;this.temporalHistory={};this.temporalIndex=0;this.source.renderer?.reset();this.renderSoon();return;}
      if(el.hasAttribute("data-chroma-preset")){const v={444:[1,1],422:[2,1],420:[2,2],411:[4,1]}[el.value];if(v){[this.state.c1x,this.state.c1y]=v;[this.state.c2x,this.state.c2y]=v;this.sync();this.renderSoon();}return;}
      const key=el.dataset.key;if(!key||!Object.hasOwn(this.state,key)||el.disabled)return;
      const old=this.state[key],v=el.type==="checkbox"?el.checked:typeof old==="number"?Number(el.value):el.value;
      this.state[key]=C.validateSettings({...this.state,[key]:v})[key];
      if(key==="animFormat"){if(this.state.animFormat==="mp4")this.state.videoCodec="avc";else if(this.state.videoCodec==="avc")this.state.videoCodec="vp8";}
      if(key==="resolution"||key==="temporalOn"){this.prior=null;this.temporalHistory={};this.temporalIndex=0;this.source.renderer?.reset();this.inspect();}
      if(key==="pattern"&&this.source.kind==="pattern"&&!["tone","sweep","synth"].includes(this.state.pattern)){this.source.pattern=this.state.pattern;this.source.name=patternNames[this.state.pattern];this.inspect();}
      this.sync();
      if(key.startsWith("batch"))return;
      if(key==="detailZoom"||key==="detailEnabled"){this.drawDetail();return;}
      if(key==="audioLoop"){
        const mode=this.monitorMode;if(mode){if(this.state.audioLoop)this.listen(mode);else this.audioStop();}this.sync(false,false);return;
      }
      if(key==="residualGain"){if(this.loopPlayback?.mode==="residual")this.refreshLoop();return;}
      if(["visualiser","visualiserPalette","visualBit","visualChannel","visualiserFormat"].includes(key)){this.drawVisualiser();return;}
      if(["compare","split","scope"].includes(key)&&this.result)this.drawResult(this.result);
      else if(key!=="pattern"||this.source.kind==="pattern")this.renderSoon();
    }
    click(event){
      const button=event.target.closest("button");if(!button||button.disabled)return;
      if(button.dataset.stageRemove!==undefined&&!this.exporting){if(this.state.stages.length>1){this.state.stages.splice(Number(button.dataset.stageRemove),1);this.sync(true);this.renderSoon();}return;}
      const a=button.dataset.action;if(!a)return;
      if(a==="cancel"){if(this.exporting)this.exporting.cancelled=true;return;}
      if(a==="stop-record"){this.stopLive();return;}
      if(a==="batch-pause"&&this.batchRun){this.batchRun.paused=!this.batchRun.paused;this.syncBatch();return;}
      if(a==="batch-cancel"&&this.batchRun){this.batchRun.cancelled=true;this.batchRun.paused=false;this.syncBatch();return;}
      if(this.exporting)return;
      if(a==="apply-excerpt")this.applyExcerpt();
      else if(a==="video-audio")this.videoAudio();
      else if(a==="return-video"&&this.source.videoFile)this.loadFile(this.source.videoFile);
      else if(a==="pattern"){this.usePattern();this.importStatus("");}
      else if(a==="play"){if(this.playing&&this.live)this.stopLive();this.playing=!this.playing;this.last=this.env.performance.now();this.sync();this.renderSoon();}
      else if(a==="restart"){this.phase=0;this.prior=null;this.temporalHistory={};this.temporalIndex=0;this.source.renderer?.reset();this.renderSoon();}
      else if(a==="render")this.renderSoon();
      else if(a==="add-stage"&&this.state.stages.length<4){this.state.stages.push({codec:"jpeg",quality:45});this.sync(true);this.renderSoon();}
      else if(a==="free"){this.arranging=true;this.layout.setArranging(true);this.layout.setPreferred(!this.layout.preferred);this.reflectLayout();}
      else if(a==="arrange"){this.arranging=!this.arranging;this.layout.setArranging(this.arranging);this.reflectLayout();}
      else if(a==="reset-layout"){this.layout.reset();this.arranging=false;this.layout.setArranging(false);this.panels.forEach(p=>this.grid.append(p));this.reflectLayout();this.persistLayout();}
      else if(a==="remember-layout")this.rememberLayout();
      else if(a==="undo-point"){if(this.state.points.length>1)this.state.points.pop();this.drawGraph();this.renderSoon();}
      else if(a==="reset-points"){this.state.points=C.defaults().points;this.drawGraph();this.renderSoon();}
      else if(a==="save-recipe")this.download(new Blob([JSON.stringify(C.project(this.state),null,2)],{type:"application/json"}),"json","compression-recipe");
      else if(a==="stream"&&this.result?.stream){const stream=this.result.stream;this.download(new Blob([stream.bytes],{type:C.nativeMimes[stream.codec]||C.portableMimes[stream.codec]}),imageExt(stream.codec),"compression-stream");this.exportStatus(stream.warning?"Mutated stream downloaded; it may be unreadable.":"Encoded stream downloaded.");}
      else if(a==="still-export")this.exportStill();
      else if(a==="animation-export"){if(this.state.loop==="continuous")this.startLive();else this.exportAnimation();}
      else if(a==="patch-audio"&&this.projectSource?.kind==="signal"){const project=this.projectSource;this.setSource({kind:"audio",name:project.name+" · synth patch",patch:project.state,audio:C.renderPatch(project.state,this.state.duration,44100,this.state),info:{Type:"Synaesthetic synth patch",Format:"PCM"},note:"Approximate offline synth render; audio-reactive feedback and recorded performances are not embedded in the project."},{preserveProject:true});}
      else if(a==="patch-image"&&this.projectSource)this.setSource(this.projectSource,{preserveProject:true});
      else if(a==="listen-original"||a==="listen-processed"||a==="listen-residual")this.listen(a.slice(7));
      else if(a==="stop-listen"){this.audioStop();this.sync(false,false);}
      else if(a==="residual-source"&&this.audioDetail){const audio=CA.amplify(this.audioDetail.residual,this.state.residualGain);this.setSource({kind:"audio",name:"Residual · "+this.source.name,audio,info:{Type:"Null-test residual",Format:"PCM"},note:"Sample-aligned difference, with selected residual gain applied."});}
      else if(a==="residual-export"&&this.audioDetail){this.download(new Blob([C.wav(CA.amplify(this.audioDetail.residual,this.state.residualGain),16)],{type:"audio/wav"}),"wav","compression-residual");}
      else if(a==="audio-stream"&&this.audioDetail?.stream){const z=this.audioDetail.stream;this.download(new Blob([z.bytes],{type:z.codec==="dpcm"?"application/octet-stream":"audio/wav"}),z.codec==="dpcm"?"dpcm":"wav","compression-audio-stream");}
      else if(a==="visualiser-still")this.exportVisualiserStill();
      else if(a==="visualiser-animation")this.exportVisualiser();
      else if(a==="clear-measurements"){this.measurements={};this.drawRoutes();}
      else if(a==="batch-start")this.startBatch();
      else if(a==="batch-stream")this.downloadBatchStream();
      else if(a==="batch-source")this.useBatchSource();
      else if(a==="batch-zip")this.exportBatchZip();
      else if(a==="batch-animation")this.exportBatchAnimation();
      else if(a==="audio-export")this.exportAudio();
    }
    drawGraph(){
      const svg=this.q("[data-mod-graph]"),s=this.state,editable=s.modMode!=="envelope",path=this.q("[data-mod-path]"),points=this.q("[data-mod-points]");
      const values=Array.from({length:161},(_,i)=>[i/160*100,(1-C.modulation(s,i/160))*100]);path.setAttribute("d",values.map((p,i)=>(i?"L":"M")+p.join(" ")).join(""));
      points.replaceChildren();
      if(editable)s.points.forEach((p,i)=>{
        const circle=this.doc.createElementNS(SVG,"circle");for(const [k,v] of Object.entries({cx:p.x*100,cy:(1-p.y)*100,r:2.7,class:"toy-graph-anchor","data-point":i,fill:"#17120b",stroke:"#f4d997","stroke-width":".75"}))circle.setAttribute(k,v);
        const label=this.doc.createElementNS(SVG,"text");for(const [k,v] of Object.entries({x:p.x*100,y:(1-p.y)*100+.7,"font-size":2.7,fill:"#f4d997","text-anchor":"middle","pointer-events":"none"}))label.setAttribute(k,v);label.textContent=i+1;points.append(circle,label);
      });
      svg.dataset.editable=String(editable&&!this.exporting);
    }
    setupGraph(){
      const svg=this.q("[data-mod-graph]"),position=e=>{const b=svg.getBoundingClientRect();return {x:clamp((e.clientX-b.left)/b.width),y:1-clamp((e.clientY-b.top)/b.height)};};let gesture=null;
      svg.addEventListener("pointerdown",e=>{
        if(this.exporting||this.state.modMode==="envelope"||e.button!==0)return;e.preventDefault();const p=position(e),node=e.target.closest?.("[data-point]");let i=node?Number(node.dataset.point):-1;
        if(i<0){if(this.state.points.length>=24)return;this.state.points.push(p);i=this.state.points.length-1;}
        gesture={id:e.pointerId,i,curve:e.altKey,start:p,handle:{...(this.state.points[i].handle||{x:0,y:0})}};svg.setPointerCapture?.(e.pointerId);this.drawGraph();this.renderSoon();
      });
      svg.addEventListener("pointermove",e=>{if(!gesture||gesture.id!==e.pointerId||this.exporting)return;e.preventDefault();const p=position(e),target=this.state.points[gesture.i];if(!target)return;if(gesture.curve)target.handle={x:clamp(gesture.handle.x+p.x-gesture.start.x,-1,1),y:clamp(gesture.handle.y+p.y-gesture.start.y,-1,1)};else Object.assign(target,p);this.drawGraph();this.renderSoon();});
      for(const type of ["pointerup","pointercancel","lostpointercapture"])svg.addEventListener(type,e=>{if(gesture?.id===e.pointerId)gesture=null;});
      svg.addEventListener("keydown",e=>{if(this.exporting||this.state.modMode==="envelope")return;if(e.key==="Delete"||e.key==="Backspace"){e.preventDefault();if(this.state.points.length>1)this.state.points.pop();this.drawGraph();this.renderSoon();}});
    }
    cancelAudioJob(){if(this.audioWorker){const job=this.audioWorker;this.audioWorker=null;job.worker.terminate();job.reject(Error("Cancelled"));}}
    renderSoon(){this.dirty=true;this.revision++;this.audioDirtyAt=this.env.performance.now();this.audioProcessingError="";this.cancelAudioJob();this.syncAudioTransport();}
    runAudio(audio,settings,token){
      if(!this.env.Worker)return CA.process(audio,settings,token,()=>delay(this.env));
      return new Promise((resolve,reject)=>{
        let worker;try{worker=new this.env.Worker("../assets/compression-audio-worker.js");}catch{return CA.process(audio,settings,token,()=>delay(this.env)).then(resolve,reject);}
        const job={worker,reject};this.audioWorker=job;
        const finish=()=>{if(this.audioWorker===job)this.audioWorker=null;worker.terminate();};
        worker.onmessage=e=>{finish();if(e.data?.error)reject(Error(e.data.error));else resolve(e.data.result);};
        worker.onerror=e=>{e.preventDefault?.();finish();if(token.cancelled)reject(Error("Cancelled"));else CA.process(audio,settings,token,()=>delay(this.env)).then(resolve,reject);};
        try{worker.postMessage({audio,settings});}catch(e){finish();CA.process(audio,settings,token,()=>delay(this.env)).then(resolve,reject);}
      });
    }
    currentAudio(source,s){return source.patch?C.renderPatch(source.patch,s.duration,44100,s):source.audio;}
    async processPreview(){
      if(this.rendering||this.exporting||this.loading)return;
      const revision=this.revision,source=this.source,medium=source.kind==="audio"?"audio":"image",settings=this.routeSettings(clone(this.state),medium),phase=this.phase,owner=this;
      this.dirty=false;this.rendering=true;this.syncAudioTransport();const token={get cancelled(){return revision!==owner.revision||source!==owner.source;}};
      try{
        if(source.kind==="audio"){
          const input=this.currentAudio(source,settings),detail=await this.runAudio(input,settings,token);
          if(token.cancelled)return;
          source.audio=input;if(source.patch)this.inspect();this.audioDetail=detail;this.audioResult=detail.processed;this.audioRevision=revision;this.audioProcessingError="";
          this.drawAudio(detail.original,detail.aligned);this.drawAudioDetails(detail);this.updateMeasurements(detail,"audio");this.drawVisualiser();
          this.status("Audio ready · "+detail.processed.rate.toLocaleString("en-GB")+" Hz · "+detail.log.length+" generation"+(detail.log.length===1?"":"s"));
          if(this.loopPlayback&&(this.loopPlayback.mode!=="original"||source.patch))this.refreshLoop();
        }else{
          const history={...this.temporalHistory},original=await this.frameAt(source,settings,phase),result=await processGenerations(original,settings,phase,this,token,this.prior,()=>{},history,this.temporalIndex);
          if(token.cancelled)return;
          this.temporalHistory=history;this.temporalIndex++;this.result=result;this.prior=result.processed;this.drawResult(result);this.updateMeasurements(result,"image");this.drawVisualiser();
          this.q("[data-temporal-status]").textContent=!settings.temporalOn?"Disabled":result.temporal.keyframe?"Reference refreshed":Math.round(result.temporal.loss*100)+"% affected blocks";
          this.status("Generation "+result.log.length+" · "+(result.stream?names[result.stream.codec]+" · "+bytesLabel(result.stream.bytes.length):"Unencoded"));
          if(this.live&&!this.live.stopping)this.writeFrame(this.captureCanvas,result.processed);
        }
        this.sync(false,false);
      }catch(e){if(!token.cancelled){if(medium==="audio")this.audioProcessingError=e.message||"Unknown processing error";this.status("Processing failed: "+e.message);}}
      finally{this.rendering=false;this.syncAudioTransport();}
    }
    tick(now){
      const elapsed=Math.max(0,(now-this.last)/1000);this.last=now;
      if(this.playing&&!this.exporting&&!this.loading&&isVisual(this.source)){this.phase=C.mod(this.phase+elapsed/this.state.duration);if(now-this.lastRender>=1000/this.state.fps-2&&!this.rendering){this.dirty=true;this.lastRender=now;}}
      if(this.dirty&&!this.rendering&&!this.exporting&&!this.loading&&(this.source.kind!=="audio"||now-this.audioDirtyAt>=85))this.processPreview();
      if(this.loopPlayback?.node&&now-this.lastAudioVisual>=125){
        const l=this.loopPlayback,p=C.mod((l.offset+l.ctx.currentTime-l.started)/l.duration);
        this.lastAudioVisual=now;this.phase=p;this.drawVisualiser(p,true);const cursor=this.q("[data-mod-cursor]");cursor.setAttribute("x1",p*100);cursor.setAttribute("x2",p*100);
        this.q("[data-phase-label]").textContent=(p*l.duration).toFixed(2)+" s / "+l.duration.toFixed(2)+" s";
      }
      if(this.live?.token.cancelled)this.stopLive();
      if(this.live&&!this.live.stopping){const ms=now-this.live.started;this.q("[data-progress]").value=Math.min(1,ms/120000);const sec=Math.floor(ms/1000);this.exportStatus("Recording · "+Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0")+" / 2:00");}
      this.env.requestAnimationFrame(t=>this.tick(t));
    }
    drawResult(result){
      const {original,processed,stream,log,effective}=result,s=this.state,mode=s.compare;
      this.writeFrame(this.originalCanvas,original);
      if(mode==="difference")this.writeFrame(this.processedCanvas,C.difference(original,processed,3));
      else if(mode==="split"){const f=C.frame(original.width,original.height,processed.data),cut=Math.floor(f.width*s.split/100);for(let y=0;y<f.height;y++){const at=y*f.width*4;f.data.set(original.data.subarray(at,at+cut*4),at);}this.writeFrame(this.processedCanvas,f);}
      else this.writeFrame(this.processedCanvas,processed);
      this.q("[data-generation-log]").replaceChildren(...log.map(item=>this.create("li",names[item.codec]+(item.bytes===null?"":" · "+bytesLabel(item.bytes))+(item.codec==="jpeg"||item.codec==="webp"?" · Q "+item.quality+"%":"")+(item.warning?" · "+item.warning:""))));
      const met=C.metrics(original,processed),raw=original.data.length;
      this.list(this.q("[data-metrics]"),{"Raw working RGBA":bytesLabel(raw),"Encoded stream":stream?bytesLabel(stream.bytes.length):"None","Raw / encoded":stream?(raw/stream.bytes.length).toFixed(2)+" : 1":"—","Mean abs. error":met.mae.toFixed(2),"PSNR":Number.isFinite(met.psnr)?met.psnr.toFixed(2)+" dB":"∞ (identical)"});
      this.q("[data-hex]").textContent=stream?Array.from({length:Math.min(12,Math.ceil(stream.bytes.length/16))},(_,i)=>{
        const b=stream.bytes.subarray(i*16,i*16+16);return (i*16).toString(16).padStart(4,"0")+"  "+Array.from(b,x=>x.toString(16).padStart(2,"0")).join(" ");
      }).join("\n"):"No encoded stream";
      this.drawPlanes(original,effective);this.drawPixel();this.drawDetail();this.drawScope(processed,effective.space);this.updatePhase(effective);
    }
    updatePhase(effective){
      const p=this.phase;this.q("[data-scrub]").value=Math.round(clamp(p)*1000);this.q("[data-phase-label]").textContent=(p*this.state.duration).toFixed(2)+" s / "+this.state.duration+" s";const line=this.q("[data-mod-cursor]");line.setAttribute("x1",p*100);line.setAttribute("x2",p*100);
      const target=this.state.target,value=target.startsWith("quality")?effective.stages[Number(target.at(-1))-1]?.quality:effective[target],label=this.q('[data-key="target"]').selectedOptions?.[0]?.textContent||target;this.q("[data-mod-value]").textContent=this.state.mod?label+" · effective "+(value??"inactive stage"):"Automation off";
    }
    drawPlanes(input,s){
      const labels=s.space==="rgb"?["R","G","B"]:s.space==="ycocg"?["Y","Co · signed","Cg · signed"]:s.space==="yuv"?["Y","U · signed","V · signed"]:s.space==="gray"?["Y","Neutral","Neutral"]:["Y′","Cb","Cr"];
      const p=C.planes(input,s.space,s.range),w=input.width,h=input.height;
      p[1]=C.subsample(p[1],w,h,s.c1x,s.c1y);p[2]=C.subsample(p[2],w,h,s.c2x,s.c2y);
      for(let k=0;k<3;k++){
        const canvas=this.q('[data-plane="'+k+'"]'),[pw,ph]=fits(w,h,160),f=C.frame(pw,ph);this.q('[data-plane-label="'+k+'"]').textContent=labels[k];
        for(let y=0,i=0;y<ph;y++)for(let x=0;x<pw;x++,i+=4){let v=p[k][Math.min(h-1,Math.floor(y*h/ph))*w+Math.min(w-1,Math.floor(x*w/pw))];if(k>0&&["ycocg","yuv"].includes(s.space))v=128+v/2;
          f.data[i]=f.data[i+1]=f.data[i+2]=v;f.data[i+3]=255;}
        this.writeFrame(canvas,f);
      }
      const note={ycocg:"Reversible FLIF integer transform. Co and Cg are signed; full/limited video range does not apply. Planes are visualised around mid-grey.",yuv:"Analogue PAL YUV model; signed U/V are displayed around mid-grey. Digital range controls do not apply.",rgb:"Independent RGB planes. Sampling and quantisation apply to the individual channels.",gray:"Greyscale reconstruction discards chroma.",601:"BT.601 coefficients; conventional JFIF JPEG uses a full-range YCbCr representation.",709:"BT.709 HDTV coefficients. Limited-range 8-bit luma is nominally 16–235, chroma 16–240.",2020:"BT.2020 non-constant-luminance matrix. This is a transform experiment, not a wide-gamut or HDR master."};
      this.q("[data-colour-note]").textContent=note[s.space]+" Planes show sampled values before quantisation.";
    }
    inspectPoint(point){
      this.pixel=point;this.drawPixel();this.drawDetail();this.drawVisualiser();
    }
    syncDetail(){
      const visual=isVisual(this.source),active=visual&&this.state.detailEnabled&&!!this.result?.original;
      this.q("[data-detail-panel]").hidden=!visual;
      this.q("[data-detail-content]").hidden=!active;
      this.q('[data-key="detailZoom"]').disabled=!active||!!this.exporting;
      for(const svg of this.all("[data-detail-outline]"))svg.setAttribute("visibility",active?"visible":"hidden");
      this.q("[data-monitors]").dataset.medium=visual?"image":"audio";
      for(const [canvas,label] of [[this.originalCanvas,"Original"],[this.processedCanvas,"Processed"]]){
        canvas.setAttribute("tabindex",visual?"0":"-1");
        canvas.setAttribute("aria-label",label+(visual?" media. Click or use arrow keys to inspect an area":" audio waveform"));
      }
      return active;
    }
    drawDetail(){
      if(!this.syncDetail())return;
      const {original,processed}=this.result,region=C.detailRegion(original.width,original.height,this.pixel,this.state.detailZoom);
      this.writeFrame(this.q("[data-detail-original]"),C.cropFrame(original,region));
      this.writeFrame(this.q("[data-detail-processed]"),C.cropFrame(processed,region));
      for(const svg of this.all("[data-detail-outline]")){
        svg.setAttribute("viewBox","0 0 "+original.width+" "+original.height);
        for(const box of svg.querySelectorAll("[data-detail-box]"))for(const key of ["x","y","width","height"])box.setAttribute(key,region[key]);
      }
      this.q("[data-detail-region]").textContent=region.width+" × "+region.height+" px · x "+region.x+", y "+region.y;
    }
    drawPixel(){
      if(!this.result)return;const f=this.result.original,s=this.result.effective,x=Math.min(f.width-1,Math.floor(this.pixel.x*f.width)),y=Math.min(f.height-1,Math.floor(this.pixel.y*f.height)),i=(y*f.width+x)*4,rgb=Array.from(f.data.subarray(i,i+3)),values=C.forward(...rgb,s.space,s.range),reconstructed=Array.from(this.result.processed.data.subarray(i,i+3));
      this.q("[data-swatch]").style.backgroundColor="rgb("+rgb.join(",")+")";
      this.q("[data-pixel]").textContent="("+x+", "+y+") · RGB "+rgb.join(" / ")+" → "+values.map(v=>v.toFixed(1)).join(" / ")+" → output RGB "+reconstructed.join(" / ");
    }
    drawScope(f,space){
      const canvas=this.q("[data-scope]"),ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height,scope=this.state.scope,d=f.data,matrix=["601","709","2020"].includes(space)?space:"601";
      ctx.fillStyle="#090705";ctx.fillRect(0,0,w,h);ctx.strokeStyle="#493b28";ctx.lineWidth=1;
      for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(0,h*i/4);ctx.lineTo(w,h*i/4);ctx.moveTo(w*i/4,0);ctx.lineTo(w*i/4,h);ctx.stroke();}
      const stride=Math.max(1,Math.ceil(f.width*f.height/13000)),dot=(x,y,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,1.4,1.4);};
      if(scope==="gamut"){
        const xy=(x,y)=>[x/.8*w,h-y/.9*h],triangle=(points,color)=>{ctx.strokeStyle=color;ctx.beginPath();points.forEach(([x,y],i)=>{const p=xy(x,y);i?ctx.lineTo(...p):ctx.moveTo(...p);});ctx.closePath();ctx.stroke();};
        triangle([[.64,.33],[.3,.6],[.15,.06]],"#d7ad67");triangle([[.708,.292],[.17,.797],[.131,.046]],"#82c7d2");const lin=x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
        for(let j=0;j<d.length/4;j+=stride){const i=j*4,r=lin(d[i]),g=lin(d[i+1]),b=lin(d[i+2]),X=.4124564*r+.3575761*g+.1804375*b,Y=.2126729*r+.7151522*g+.072175*b,Z=.0193339*r+.119192*g+.9503041*b,sum=X+Y+Z;if(sum>0)dot(...xy(X/sum,Y/sum),"rgba(240,235,210,.25)");}
        this.q("[data-scope-note]").textContent="sRGB samples · Rec.709 (gold) / Rec.2020 (cyan) primaries";
        return;
      }
      for(let j=0;j<d.length/4;j+=stride){
        const i=j*4,r=d[i],g=d[i+1],b=d[i+2],u=(j%f.width)/Math.max(1,f.width-1);
        if(scope==="parade"){for(let k=0;k<3;k++)dot((u+k)*w/3,(1-d[i+k]/255)*(h-2),["#ff5b5b66","#60e28a66","#729bff66"][k]);}
        else{const [Y,cb,cr]=C.forward(r,g,b,matrix,"full");if(scope==="vectorscope")dot(clamp(cb/255)*(w-2),(1-clamp(cr/255))*(h-2),"#f0d28b55");else dot(u*(w-2),(1-Y/255)*(h-2),"#f4d99755");}
      }
      this.q("[data-scope-note]").textContent=scope==="waveform"?"Luma vs horizontal position · full-range code values 0–255":scope==="vectorscope"?"Cb horizontal / Cr vertical · neutral chroma at centre":"Red · Green · Blue · code values 0–255";
    }
    drawAudio(original,processed){
      const draw=(canvas,audio,color)=>{const w=480,h=160;canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d");ctx.fillStyle="#090705";ctx.fillRect(0,0,w,h);ctx.strokeStyle="#58462d";ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();if(!audio?.channels[0])return;ctx.strokeStyle=color;ctx.beginPath();
        const channel=audio.channels[0],step=Math.max(1,Math.ceil(channel.length/w));for(let x=0;x<w;x++){let lo=0,hi=0;for(let i=x*step;i<Math.min(channel.length,(x+1)*step);i++){lo=Math.min(lo,channel[i]);hi=Math.max(hi,channel[i]);}ctx.moveTo(x,h/2-hi*h*.46);ctx.lineTo(x,h/2-lo*h*.46);}ctx.stroke();};
      draw(this.originalCanvas,original,"#c4b584");draw(this.processedCanvas,processed,"#f4d997");this.q("[data-original-pane]").hidden=false;this.q("[data-processed-label]").textContent=processed?"Processed":"Processed · waiting";this.q("[data-monitors]").dataset.compare="side";const a=processed||original;this.q("[data-phase-label]").textContent=(a.channels[0].length/a.rate).toFixed(2)+" s";
    }
    monitorAudio(mode){
      if(this.source.kind!=="audio")return null;
      if(mode==="original")return this.source.audio;
      if(!this.audioDetail)return null;
      if(mode==="residual")return CA.amplify(this.audioDetail.residual,this.state.residualGain);
      return this.audioDetail.processed;
    }
    loopBuffer(loop,a){
      if(!a||this.loopPlayback!==loop)return;if(a.rate<8000)a=CA.grid(a,8000,a.channels.length,"hold");const ctx=loop.ctx,now=ctx.currentTime,duration=a.channels[0].length/a.rate;
      if(!duration)return;const buffer=ctx.createBuffer(a.channels.length,a.channels[0].length,a.rate);a.channels.forEach((ch,i)=>buffer.copyToChannel(ch,i));
      const fade=.035,phase=loop.node?C.mod((loop.offset+now-loop.started)/loop.duration):0,offset=phase*duration,node=ctx.createBufferSource(),gain=ctx.createGain();
      node.buffer=buffer;node.loop=true;node.connect(gain);gain.connect(ctx.destination);gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(.8,now+fade);node.start(now,offset);
      if(loop.node){const old=loop.node,oldGain=loop.gain;try{oldGain.gain.cancelScheduledValues(now);oldGain.gain.setValueAtTime(oldGain.gain.value,now);oldGain.gain.linearRampToValueAtTime(0,now+fade);old.stop(now+fade);old.onended=()=>{old.disconnect();oldGain.disconnect();};}catch{}}
      Object.assign(loop,{node,gain,duration,offset,started:now});
      this.q("[data-loop-status]").textContent="Looping "+loop.mode+" · updated with each completed render.";
    }
    refreshLoop(){
      const loop=this.loopPlayback;if(!loop)return;
      try{this.loopBuffer(loop,this.monitorAudio(loop.mode));}catch(e){this.q("[data-loop-status]").textContent="Loop update unavailable · "+e.message;}
    }
    listen(mode){
      if(typeof mode==="boolean")mode=mode?"original":"processed";
      if(this.source.kind!=="audio"){this.playbackStatus("Select an audio source first.");return;}
      if(this.loading||this.exporting||this.live){this.playbackStatus("Wait for import or stop the export before listening.");return;}
      const a=this.monitorAudio(mode);
      if(!a?.channels[0]?.length){this.playbackStatus("No "+mode+" audio is ready. "+(this.audioProcessingError?"Retry audio processing.":"Wait for processing to finish."));return;}
      this.audioStop();this.monitorMode=mode;
      const player=this.q("[data-audio-player]"),Audio=this.env.AudioContext||this.env.webkitAudioContext;
      if(this.state.audioLoop&&Audio){
        try{const ctx=new Audio(),loop={ctx,mode,node:null};this.loopPlayback=loop;
          const ready=ctx.resume();this.loopBuffer(loop,a);player.hidden=true;
          Promise.resolve(ready).catch(e=>{if(this.loopPlayback===loop){this.audioStop();this.playbackStatus("Loop playback unavailable: "+e.message+". Try turning off Loop listening.");this.syncAudioTransport();}});
          this.syncAudioTransport();return;
        }catch(e){this.audioStop();this.monitorMode=mode;}
      }
      try{
        const audition=a.rate<8000?CA.grid(a,8000,a.channels.length,"hold"):a;
        const url=this.env.URL.createObjectURL(new Blob([C.wav(audition)],{type:"audio/wav"}));this.audioURL=url;player.src=url;player.loop=this.state.audioLoop;player.hidden=false;
        this.playbackStatus(this.state.audioLoop?"Native loop · live buffer replacement unavailable.":"Listening to "+mode+" audio.");
        Promise.resolve(player.play()).catch(()=>{if(this.audioURL===url)this.playbackStatus("Playback was blocked. Press Play on the audio player below.");});
      }catch(e){this.audioStop();this.playbackStatus("Could not prepare "+mode+" playback: "+(e.message||"Audio unavailable")+". Try exporting WAV.");}
      this.syncAudioTransport();
    }
    download(blob,ext,prefix="compression-cabinet"){
      const url=this.env.URL.createObjectURL(blob),a=this.doc.createElement("a");a.href=url;a.download=prefix+"-"+new Date().toISOString().replace(/[:.]/g,"-")+"."+ext;this.doc.body.append(a);a.click();a.remove();this.env.setTimeout(()=>this.env.URL.revokeObjectURL(url),30000);
    }
    async waitForPreview(){while(this.rendering)await delay(this.env,15);}
    beginExport(){
      if(this.exporting||this.live)return null;this.playing=false;this.revision++;this.cancelAudioJob();this.exporting={cancelled:false};this.q("[data-progress]").value=0;this.sync();return this.exporting;
    }
    endExport(token){if(this.exporting===token)this.exporting=null;this.last=this.env.performance.now();this.sync();this.dirty=true;}
    async exportStill(){
      if(!isVisual(this.source))return;const token=this.beginExport();if(!token)return;
      try{await this.waitForPreview();abort(token);const source=this.source,s=this.routeSettings(clone(this.state),"image"),original=await this.frameAt(source,s,this.phase),result=await processGenerations(original,s,this.phase,this,token,this.prior,()=>{},{...this.temporalHistory},this.temporalIndex),bytes=await this.encode(result.processed,s.output,s.outputQuality);abort(token);
        this.download(new Blob([bytes],{type:C.nativeMimes[s.output]||C.portableMimes[s.output]}),imageExt(s.output));this.exportStatus(names[s.output]+" ready · "+bytesLabel(bytes.length));
      }catch(e){this.exportStatus(token.cancelled?"Export cancelled.":"Still export failed: "+e.message);}finally{this.endExport(token);}
    }
    async exportAnimation(){
      if(!isVisual(this.source))return;const token=this.beginExport();if(!token)return;
      const s=this.routeSettings(clone(this.state),"image"),source=this.source,[w,h]=this.dimensions(source,s),maxGenerations=s.mod&&s.target==="generations"?8:s.generations,plan=C.animationPlan({...s,generations:maxGenerations},w,h),type=s.animFormat;
      try{
        if(!plan.allowed)throw Error("Frame/generation budget exceeded. Reduce resolution, duration, frame rate or generation count.");
        await this.waitForPreview();source.renderer?.reset();let prior=null,history={};
        const video=type==="webm"||type==="mp4",render=async i=>{
          abort(token);const p=C.animationPhase(i,plan,s.loop==="pingpong"),original=await this.frameAt(source,s,p,i/plan.leg),result=await processGenerations(original,s,p,this,token,prior,()=>{},history,i);prior=result.processed;this.q("[data-progress]").value=(i+1)/plan.count;this.exportStatus("Rendering "+(i+1)+" / "+plan.count+" frames");return result.processed;
        };
        let blob,ext;
        if(video){const codec=type==="mp4"?"avc":s.videoCodec==="avc"?"vp8":s.videoCodec,mime=this.mime(codec);if(!mime)throw Error("Requested codec / container unavailable.");
          blob=await this.recordAnimation(render,s,plan,w,h,mime,token);ext=type;
        }else{
          const writer=type==="gif"?new I.GifWriter(w,h,100/s.fps,true,50):type==="apng"?new X.ApngWriter(w,h,plan.count,s.fps):type==="animated-webp"?new X.AnimatedWebpWriter(w,h):new X.ZipWriter();
          for(let i=0;i<plan.count;i++){const f=await render(i);abort(token);
            if(type==="gif")writer.add(f.data,Math.round((i+1)*100/s.fps)-Math.round(i*100/s.fps));
            else if(type==="apng")await writer.add(f.data);
            else if(type==="animated-webp")writer.add(await this.encode(f,"webp",s.outputQuality),Math.round((i+1)*1000/s.fps)-Math.round(i*1000/s.fps),f.data.some((v,i)=>i%4===3&&v<255));
            else writer.add("frame-"+String(i+1).padStart(5,"0")+".png",await X.pngFrame(f.data,w,h));
            await delay(this.env);
          }
          blob=writer.finish();ext=type==="animated-webp"?"webp":type==="png-sequence"?"zip":type;
        }
        abort(token);this.download(blob,ext);this.exportStatus(type.toUpperCase()+" ready · "+bytesLabel(blob.size)+(video?" · silent video.":"."));
      }catch(e){this.exportStatus(token.cancelled?"Export cancelled.":"Animation export failed: "+e.message);}
      finally{source.renderer?.reset();this.prior=null;this.temporalHistory={};this.temporalIndex=0;this.endExport(token);}
    }
    syncBatch(){
      const audio=this.source.kind==="audio",run=this.batchRun,busy=!!this.exporting,done=this.batchResult;
      this.q("[data-batch-image]").hidden=audio;this.q("[data-batch-audio]").hidden=!audio;
      const stages=C.batchStages(this.state,audio?"audio":"image").map(x=>audio?x:x.codec);
      this.q("[data-batch-image-codec]").hidden=audio;this.q("[data-batch-audio-codec]").hidden=!audio;
      this.q("[data-batch-quality]").hidden=audio||!["jpeg","webp"].includes(this.state.batchImageCodec);
      this.q("[data-batch-codec-note]").textContent=audio?(this.state.batchAudioCodec==="chain"?"Uses audio codec chain.":"Direct local codec; bit depth is determined by the selected codec."):this.state.batchImageCodec==="ycocg-png"?"FLIF-inspired experiment: reversible YCoCg packed into opaque RGB PNG pixels. Downloaded stream contains packed data, not a normal image or FLIF. Use latest decode as source to restore the raster.":this.state.batchImageCodec==="chain"?"Uses image codec chain and its stage quality automation.":"Direct codec, independent of the preview chain. JPEG and WebP use the quality above; animate it with the Long-run direct codec quality target.";
      const label=stages.map(x=>audio?CA.names[x]:names[x]).join(" → ");
      this.q("[data-batch-source]").textContent=(audio?"Audio · first "+this.state.batchAudioMs+" ms at "+this.state.audioRate.toLocaleString("en-GB")+" Hz":"Image · current frame, "+this.state.batchResolution+" px longest edge")+(label?" · "+label:" · select at least one real codec");
      this.action("batch-start").disabled=busy||!!this.live||this.loading||!stages.length;
      this.action("batch-pause").hidden=!run;this.action("batch-pause").textContent=run?.paused?"Resume":"Pause";this.action("batch-pause").disabled=!!run?.cancelled;
      this.action("batch-cancel").hidden=!run;this.action("batch-cancel").disabled=!!run?.cancelled;
      for(const name of ["batch-stream","batch-source","batch-zip","batch-animation"])this.action(name).disabled=busy||!done?.completed||(name==="batch-animation"&&(done.medium!=="image"||done.snapshots.filter(x=>x.frame).length<2));
    }
    batchSummary(progress){
      const {completed,target,elapsedMs,paused,cancelled,error}=progress,fmt=v=>v.toLocaleString("en-GB"),sec=elapsedMs/1000,rate=sec?completed/sec:0,
        eta=rate>0&&completed<target?(target-completed)/rate:null,formatTime=t=>t<60?Math.ceil(t)+" s":t<3600?(t/60).toFixed(1)+" min":t<86400?(t/3600).toFixed(1)+" h":(t/86400).toFixed(1)+" days";
      this.q("[data-batch-progress]").value=completed/target;this.q("[data-progress]").value=completed/target;
      const status=error?"Stopped: "+error:cancelled?"Cancelled":completed===target?"Complete":paused?"Paused":"Encoding";
      this.q("[data-batch-status]").textContent=status+" · "+fmt(completed)+" / "+fmt(target)+" genuine passes";
      this.q("[data-batch-rate]").textContent=elapsedMs>0?formatTime(sec)+" active time · "+rate.toFixed(rate>=10?0:2)+" passes/s"+(eta!==null&&completed>2?" · estimated "+formatTime(eta)+" remaining":""):"";
      this.exportStatus("Long run · "+fmt(completed)+" / "+fmt(target));
    }
    drawBatchCheckpoint(medium,initial,output,info){
      const canvas=this.q("[data-batch-preview]");if(medium==="image"){this.writeFrame(canvas,output);}
      else {const r={original:initial,processed:output,aligned:output,residual:CA.residual(initial,output)};this.writeFrame(canvas,V.render("difference-wave",r,this.state,0,320,192,this.pixel,false));}
      this.list(this.q("[data-batch-metrics]"),{"Completed passes":info.index.toLocaleString("en-GB"),"Codec":medium==="audio"?CA.names[info.codec]:names[info.codec],"Encoded stream":bytesLabel(info.length),"RMS error":info.error.toFixed(medium==="audio"?5:2),"Retained checkpoints":info.retained});
    }
    async startBatch(){
      if(this.exporting||this.live||this.loading)return;
      const source=this.source,medium=source.kind==="audio"?"audio":"image",settings=this.routeSettings(clone(this.state),medium),
        stages=C.batchStages(settings,medium);
      if(!stages.length){this.q("[data-batch-status]").textContent="Choose at least one actual codec.";return;}
      const token=this.beginExport();if(!token)return;token.paused=false;this.batchRun=token;this.batchResult=null;this.syncBatch();
      this.q("[data-batch-log]").replaceChildren();this.q("[data-batch-metrics]").replaceChildren();this.q("[data-batch-progress]").value=0;this.q("[data-batch-status]").textContent="Preparing source…";this.q("[data-batch-rate]").textContent="";
      let initial=null,checkpoints=[];
      try{
        await this.waitForPreview();abort(token);
        if(medium==="image")initial=await this.frameAt(source,{...settings,resolution:settings.batchResolution},this.phase);
        else{
          const a=this.currentAudio(source,settings),length=Math.min(a.channels[0].length,Math.max(1,Math.round(a.rate*settings.batchAudioMs/1000))),clip={rate:a.rate,channels:a.channels.map(ch=>ch.slice(0,length))},channels=settings.audioChannels==="mono"?1:settings.audioChannels==="stereo"?2:clip.channels.length;
          initial=CA.grid(clip,settings.audioRate,channels,settings.audioResample);
        }
        if(token.cancelled)throw Error("Cancelled");
        const iterate=async(previous,index,total)=>{
          const phase=total>1?index/(total-1):0,s=C.effective(settings,phase),last=index===0?initial:previous;
          let input,codec,bytes,output,warning="";
          if(medium==="image"){
            input=s.genMode==="independent"?initial:s.genMode==="feedback"?C.blend(initial,last,s.feedback/100):last;
            const configured=C.batchStages(s,medium),stage=configured[index%configured.length];codec=stage.codec;
            if(s.batchEffects)input=C.artefact(C.bitplaneImage(C.colourProcess(input,s),s),s,phase,index,last);
            const clean=await this.encode(input,codec,stage.quality);bytes=clean;
            if(s.batchEffects&&s.corruption){const [start,end]=C.mutationBounds(clean,codec==="ycocg-png"?"png":codec);bytes=C.mutate(clean,s.corruption,s.seed+index,start,end);}
            try{output=await this.decode(bytes,codec);if(output.width!==initial.width||output.height!==initial.height)throw Error("Decoded dimensions changed");}
            catch(e){if(bytes===clean)throw e;warning="Mutated stream rejected; clean decode retained";output=await this.decode(clean,codec);if(output.width!==initial.width||output.height!==initial.height)throw Error("Decoded dimensions changed");}
          }else{
            input=s.audioGenMode==="independent"?initial:s.audioGenMode==="feedback"?{rate:initial.rate,channels:initial.channels.map((ch,c)=>Float32Array.from(ch,(v,i)=>v*(1-s.audioFeedback/100)+last.channels[c][i]*(s.audioFeedback/100)))}:last;
            codec=stages[index%stages.length];if(s.batchEffects){
              input=C.processAudio(input,{...s,audioRate:initial.rate,audioChannels:"original"});input=CA.rateMod(input,s);input=CA.spectral(input,s);input=CA.bitplane(input,s);input=CA.midSide(input,s);input=CA.dynamics(input,s);input=CA.packets(input,s,index).audio;
            }
            bytes=CA.encode(input,codec);output=CA.decode(bytes,codec,input);
            if(!output||output.channels.length!==initial.channels.length||output.channels[0].length!==initial.channels[0].length||output.rate!==initial.rate)throw Error("Decoded audio changed sample grid");
          }
          return {output,bytes,codec,warning};
        };
        const result=await Batch.run({target:settings.batchCount,initial,iterate,token,now:()=>this.env.performance.now(),yieldStep:ms=>delay(this.env,ms),
          onProgress:p=>this.batchSummary(p),
          onCheckpoint:p=>{
            const last=p.last,error=medium==="image"?Math.sqrt(C.metrics(initial,p.output).mse):CA.metrics(initial,p.output).err,record={index:p.completed,codec:last.codec,length:last.bytes.length,bytes:last.bytes,frame:medium==="image"?p.output:null,error,warning:last.warning};
            Batch.keepSnapshot(checkpoints,record);const retained=checkpoints.filter(x=>x.bytes).length;
            this.q("[data-batch-log]").replaceChildren(...checkpoints.map(x=>this.create("li",x.index.toLocaleString("en-GB")+" · "+(medium==="audio"?CA.names[x.codec]:names[x.codec])+" · "+bytesLabel(x.length)+" · error "+x.error.toFixed(medium==="audio"?5:2)+(x.evicted?" · metadata only":"")+(x.warning?" · "+x.warning:""))));
            this.drawBatchCheckpoint(medium,initial,p.output,{...record,retained});
          }});
        if(result.completed>0)this.batchResult={medium,name:source.name,settings,initial,output:result.output,stream:result.last,completed:result.completed,target:result.target,elapsedMs:result.elapsedMs,cancelled:result.cancelled,error:result.error,snapshots:checkpoints};
        this.batchSummary(result);
      }catch(e){this.q("[data-batch-status]").textContent=token.cancelled?"Cancelled before first pass":"Long run stopped: "+e.message;}
      finally{this.batchRun=null;this.endExport(token);this.syncBatch();}
    }
    batchFileName(record,medium){
      const ext=medium==="audio"?(record.codec==="dpcm"?"dpcm":"wav"):imageExt(record.codec);
      return "generation-"+String(record.index).padStart(7,"0")+"-"+record.codec+"."+ext;
    }
    downloadBatchStream(){
      const r=this.batchResult,z=r?.stream;if(!z)return;const codec=z.codec,type=r.medium==="audio"?(codec==="dpcm"?"application/octet-stream":"audio/wav"):C.nativeMimes[codec==="ycocg-png"?"png":codec]||C.portableMimes[codec];
      this.download(new Blob([z.bytes],{type}),r.medium==="audio"?(codec==="dpcm"?"dpcm":"wav"):imageExt(codec),"compression-generation-"+r.completed+(codec==="ycocg-png"?"-ycocg-packed":""));
    }
    useBatchSource(){
      const r=this.batchResult;if(!r)return;const name=r.name+" · "+r.completed.toLocaleString("en-GB")+" encoding passes",
        info={Type:"Long-run decoded output",Encodings:r.completed};
      if(r.medium==="audio")this.setSource({kind:"audio",name,audio:r.output,info,note:"The latest decoded excerpt, used as a new source."});
      else this.setSource({kind:"raster",name,frame:r.output,width:r.output.width,height:r.output.height,info,note:"The latest decoded frame, used as a new source."});
    }
    exportBatchZip(){
      const r=this.batchResult;if(!r)return;
      try{const writer=new X.ZipWriter(),report={format:"heketrocera-compression-batch",version:1,source:r.name,medium:r.medium,target:r.target,completed:r.completed,elapsedMs:r.elapsedMs,cancelled:r.cancelled,error:r.error,settings:C.validateSettings(r.settings),geometry:r.medium==="image"?{width:r.output.width,height:r.output.height}:{rate:r.output.rate,channels:r.output.channels.length,samples:r.output.channels[0].length},checkpoints:r.snapshots.map(x=>({index:x.index,codec:x.codec,bytes:x.length,rmsError:x.error,file:x.bytes?this.batchFileName(x,r.medium):null,warning:x.warning}))};
        for(const x of r.snapshots)if(x.bytes)writer.add(this.batchFileName(x,r.medium),x.bytes);
        writer.add("report.json",new TextEncoder().encode(JSON.stringify(report,null,2)));this.download(writer.finish(),"zip","compression-long-run");this.exportStatus("Long-run checkpoint ZIP ready.");
      }catch(e){this.exportStatus("Checkpoint export failed: "+e.message);}
    }
    async exportBatchAnimation(){
      const r=this.batchResult;if(!r||r.medium!=="image")return;
      const frames=r.snapshots.filter(x=>x.frame);if(frames.length<2)return;const token=this.beginExport();if(!token)return;
      try{const w=r.output.width,h=r.output.height,writer=new X.ApngWriter(w,h,frames.length,2);for(let i=0;i<frames.length;i++){abort(token);await writer.add(frames[i].frame.data);this.q("[data-progress]").value=(i+1)/frames.length;await delay(this.env);}abort(token);this.download(writer.finish(),"apng","compression-generation-checkpoints");this.exportStatus("Checkpoint animation ready · "+frames.length+" sampled generations.");}
      catch(e){this.exportStatus(token.cancelled?"Cancelled.":"Checkpoint animation unavailable: "+e.message);}finally{this.endExport(token);}
    }
    async exportVisualiserStill(){
      const medium=this.source.kind==="audio"?"audio":"image",r=medium==="audio"?this.audioDetail:this.result;if(!r)return;
      try{const f=V.render(V.resolveView(this.state,medium),r,this.state,this.phase,320,192,this.pixel,false),blob=await X.pngFrame(f.data,f.width,f.height);this.download(new Blob([blob],{type:"image/png"}),"png","compression-visualiser");this.exportStatus("Visualiser PNG ready.");}
      catch(e){this.exportStatus("Visualiser export failed: "+e.message);}
    }
    async exportVisualiser(){
      const medium=this.source.kind==="audio"?"audio":"image",s=this.routeSettings(clone(this.state),medium),source=this.source,token=this.beginExport();if(!token)return;
      const w=320,h=192,plan=C.animationPlan({...s,generations:medium==="audio"?1:s.generations},w,h),view=V.resolveView(s,medium),format=s.visualiserFormat;
      try{
        await this.waitForPreview();abort(token);const [sw,sh]=this.dimensions(source,s);
        if(!plan.allowed||medium==="image"&&!C.animationPlan({...s,generations:s.mod&&s.target==="generations"?8:s.generations},sw,sh).allowed)throw Error("Frame budget exceeded; reduce duration, frame rate or working resolution.");
        const writer=format==="gif"?new I.GifWriter(w,h,100/s.fps,false,50):new X.ApngWriter(w,h,plan.count,s.fps);
        let r=this.audioDetail,prior=null,history={};source.renderer?.reset();
        if(medium==="audio"&&!r)r=await CA.process(this.currentAudio(source,s),s,token,()=>delay(this.env));
        for(let i=0;i<plan.count;i++){
          abort(token);const p=C.animationPhase(i,plan,s.loop==="pingpong");
          if(medium==="image"){const original=await this.frameAt(source,s,p,i/plan.leg);r=await processGenerations(original,s,p,this,token,prior,()=>{},history,i);prior=r.processed;}
          const f=V.render(view,r,s,p,w,h,this.pixel,true);
          if(format==="gif")writer.add(f.data,Math.round((i+1)*100/s.fps)-Math.round(i*100/s.fps));else await writer.add(f.data);
          this.q("[data-progress]").value=(i+1)/plan.count;this.exportStatus("Visualiser frame "+(i+1)+" / "+plan.count);await delay(this.env);
        }
        abort(token);this.download(writer.finish(),format,"compression-visualiser");this.exportStatus("Visualiser animation ready.");
      }catch(e){this.exportStatus(token.cancelled?"Export cancelled.":"Visualiser export failed: "+e.message);}
      finally{source.renderer?.reset();this.prior=null;this.temporalHistory={};this.temporalIndex=0;this.endExport(token);}
    }
    recorder(stream,mime,options,token){
      const recorder=new this.env.MediaRecorder(stream,{mimeType:mime,...options}),chunks=[];let size=0;
      const done=new Promise((resolve,reject)=>{
        recorder.ondataavailable=e=>{if(e.data?.size){size+=e.data.size;if(size>C.MAX_FILE){token.cancelled=true;return;}chunks.push(e.data);}};
        recorder.onstop=()=>size?resolve(new Blob(chunks,{type:recorder.mimeType||mime})):reject(Error("Recorder produced no data."));
        recorder.onerror=e=>reject(e.error||Error("MediaRecorder failed."));
      });done.catch(()=>{token.cancelled=true;});return {recorder,done};
    }
    async recordAnimation(render,s,plan,w,h,mime,token){
      const canvas=this.doc.createElement("canvas");canvas.width=w;canvas.height=h;this.writeFrame(canvas,await render(0));
      const stream=canvas.captureStream(s.fps);let r;
      try{const session=this.recorder(stream,mime,{videoBitsPerSecond:s.videoBitrate*1000},token);r=session.recorder;r.start(500);const start=this.env.performance.now();
        for(let i=0;i<plan.count;i++){abort(token);if(i)this.writeFrame(canvas,await render(i));stream.getVideoTracks()[0]?.requestFrame?.();await delay(this.env,Math.max(0,start+(i+1)*1000/s.fps-this.env.performance.now()));}
        if(r.state!=="inactive")r.stop();const blob=await session.done;abort(token);return blob;
      }finally{if(r&&r.state!=="inactive")r.stop();stream.getTracks().forEach(t=>t.stop());}
    }
    async startLive(){
      if(this.live||this.exporting||!this.result||!isVisual(this.source))return;const s=this.state,type=s.animFormat;if(!["webm","mp4"].includes(type)){this.exportStatus("Choose WebM or MP4 for continuous recording.");return;}
      const mime=this.mime(type==="mp4"?"avc":s.videoCodec==="avc"?"vp8":s.videoCodec);if(!mime){this.exportStatus("Requested codec / container unavailable.");return;}
      let stream;
      try{
        this.writeFrame(this.captureCanvas,this.result.processed);stream=this.captureCanvas.captureStream(s.fps);const token={cancelled:false},session=this.recorder(stream,mime,{videoBitsPerSecond:s.videoBitrate*1000},token),live={...session,stream,token,started:this.env.performance.now(),type,stopping:false};this.live=live;
        session.recorder.start(500);this.playing=true;this.last=this.env.performance.now();live.timer=this.env.setTimeout(()=>this.stopLive(),120000);
        this.sync();this.exportStatus("Recording silent processed canvas…");
        session.done.then(blob=>{if(!token.cancelled){this.download(blob,type);this.exportStatus("Video ready · "+bytesLabel(blob.size));}else this.exportStatus("Recording stopped at the safety limit.");}).catch(e=>this.exportStatus("Recording failed: "+e.message)).finally(()=>{this.env.clearTimeout(live.timer);stream.getTracks().forEach(t=>t.stop());if(this.live===live)this.live=null;this.sync();});
      }catch(e){stream?.getTracks().forEach(t=>t.stop());this.live=null;this.sync();this.exportStatus("Recording unavailable: "+e.message);}
    }
    stopLive(){const live=this.live;if(!live||live.stopping)return;live.stopping=true;this.env.clearTimeout(live.timer);if(live.recorder.state!=="inactive")live.recorder.stop();this.sync();}
    async exportAudio(){
      if(this.source.kind!=="audio")return;const cached=this.audioRevision===this.revision?this.audioDetail:null,s=this.routeSettings(clone(this.state),"audio"),token=this.beginExport();if(!token)return;let ctx,source,rec,stream;
      try{
        const format=s.audioCodec,portable=format==="wav"||CA.portable.includes(format);
        let ready;if(!portable){const Audio=this.env.AudioContext||this.env.webkitAudioContext;if(!Audio||!this.mime(format))throw Error("Requested audio codec/container unavailable.");ctx=new Audio();ready=ctx.resume();await ready;}
        await this.waitForPreview();abort(token);const detail=cached||await CA.process(this.currentAudio(this.source,s),s,token,()=>delay(this.env),(i,n)=>{this.q("[data-progress]").value=i/n;this.exportStatus("Processing generation "+i+" / "+n);}),audio=detail.processed;abort(token);
        if(format==="wav"||CA.portable.includes(format)){const bytes=format==="wav"?C.wav(audio,16):CA.encode(audio,format);this.download(new Blob([bytes],{type:"audio/wav"}),"wav");this.exportStatus(audioNames[format]+" ready · "+bytesLabel(bytes.length));return;}
        const mime=this.mime(format),Audio=this.env.AudioContext||this.env.webkitAudioContext;if(!Audio||!mime)throw Error("Requested audio codec/container unavailable.");
        if(!ctx){ctx=new Audio();await ctx.resume();}abort(token);const nativeAudio=audio.rate<8000?CA.grid(audio,8000,audio.channels.length,"hold"):audio,buffer=ctx.createBuffer(nativeAudio.channels.length,nativeAudio.channels[0].length,nativeAudio.rate);nativeAudio.channels.forEach((ch,i)=>buffer.copyToChannel(ch,i));
        const destination=ctx.createMediaStreamDestination();stream=destination.stream;source=ctx.createBufferSource();source.buffer=buffer;source.connect(destination);const session=this.recorder(stream,mime,{audioBitsPerSecond:s.audioBitrate*1000},token);rec=session.recorder;rec.start(500);source.start();const start=ctx.currentTime,duration=buffer.duration;
        while(ctx.currentTime-start<duration&&!token.cancelled){this.q("[data-progress]").value=Math.min(1,(ctx.currentTime-start)/duration);this.exportStatus("Encoding "+audioNames[format]+" · "+Math.min(duration,ctx.currentTime-start).toFixed(1)+" / "+duration.toFixed(1)+" s");await delay(this.env,100);}
        if(rec.state!=="inactive")rec.stop();const blob=await session.done;abort(token);this.download(blob,mediaExtension(format));this.exportStatus(audioNames[format]+" ready · "+bytesLabel(blob.size));
      }catch(e){this.exportStatus(token.cancelled?"Export cancelled.":"Audio export failed: "+e.message);}
      finally{try{source?.stop();}catch{}if(rec&&rec.state!=="inactive")rec.stop();stream?.getTracks().forEach(t=>t.stop());if(ctx&&ctx.state!=="closed")await ctx.close().catch(()=>{});this.endExport(token);}
    }
  }
  return {Workspace,processGenerations,fits,mimeCandidates,bytesLabel};
});
