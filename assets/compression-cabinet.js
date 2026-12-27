/* Browser controller for the Compression Cabinet. Uploaded media is never
   sent to a codec service; native encoders and our portable codecs run locally. */
(function(root,factory){
  const common=typeof module==="object"&&module.exports,api=factory(common?require("./compression-engine.js"):root.CompressionEngine,common?require("./image-toys-engine.js"):root.ImageToysEngine,common?require("./image-toys-export.js"):root.ImageToysExport,common?require("./signal-toys-engine.js"):root.SignalToysEngine,common?require("./audio-toys-project.js"):root.AudioToysProject,common?require("./image-workspace.js"):root.ImageToysWorkspace);
  if(common)module.exports=api;else if(root.document.querySelector("[data-compression-cabinet]"))new api.Workspace(root.document.querySelector("[data-compression-cabinet]"),root);
})(typeof window==="object"?window:globalThis,function(C,I,X,S,A,W){
  "use strict";
  const delay=(env,ms=0)=>new Promise(resolve=>env.setTimeout(resolve,ms)),clamp=C.clamp,clone=s=>JSON.parse(JSON.stringify(s)),SVG="http://www.w3.org/2000/svg";
  const bytesLabel=n=>n>=1024*1024?(n/1024/1024).toFixed(2)+" MiB":n>=1024?(n/1024).toFixed(1)+" KiB":n+" B";
  const names={none:"No encoding",...C.imageFormats};
  const audioNames={wav:"PCM WAV","opus-webm":"Opus / WebM","opus-ogg":"Opus / Ogg","aac-mp4":"AAC / MP4"};
  const patternNames={bars:"Colour bars",gradient:"Colour gradient",chroma:"Chroma resolution",zone:"Zone plate",noise:"Seeded noise",alpha:"Transparency ramp",tone:"440 Hz test tone",sweep:"Frequency sweep"};
  const mimeCandidates={vp8:["video/webm;codecs=vp8"],vp9:["video/webm;codecs=vp9"],avc:["video/mp4;codecs=avc1.42001f"],"opus-webm":["audio/webm;codecs=opus"],"opus-ogg":["audio/ogg;codecs=opus"],"aac-mp4":["audio/mp4;codecs=mp4a.40.2"]};
  const imageExt=codec=>codec==="jpeg"?"jpg":codec;
  const mediaExtension=codec=>({"opus-webm":"webm","opus-ogg":"ogg","aac-mp4":"m4a"})[codec]||codec;
  const isVisual=source=>source?.kind!=="audio";
  const fits=(w,h,edge)=>{const scale=edge/Math.max(w,h);return [Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))];};
  const cancelError=()=>Error("Cancelled");
  function abort(token){if(token?.cancelled)throw cancelError();}
  // This pipeline is used by both the preview and export. Every encoded
  // stage, even a lossless stage, is decoded before the next generation.
  async function processGenerations(original,settings,phase,codec,token={},prior=null,progress=()=>{}){
    const s=C.effective(settings,phase),log=[];let previous=null,stream=null;
    for(let i=0;i<s.generations;i++){
      abort(token);
      const stage=s.stages[i%s.stages.length],input=C.generationInput(original,previous,s.genMode,s.feedback);
      let processed=C.artefact(C.colourProcess(input,s),s,phase,i,prior),bytes=null,warning="";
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
        stream={bytes,codec:stage.codec,warning};
      }
      previous=processed;
      log.push({index:i+1,codec:stage.codec,quality:stage.quality,bytes:bytes?.length??null,warning});
      progress(i+1,s.generations);
    }
    return {original,processed:previous,stream,log,effective:s};
  }
  class Workspace{
    constructor(root,env){
      this.root=root;this.env=env;this.doc=root.ownerDocument;this.q=s=>root.querySelector(s);this.all=s=>Array.from(root.querySelectorAll(s));this.action=s=>this.q('[data-action="'+s+'"]');
      this.state=C.defaults();this.source={kind:"pattern",pattern:"bars",name:"Colour bars",width:16,height:9,info:{Type:"Generated image"}};this.projectSource=null;this.phase=0;this.playing=false;this.last=env.performance.now();this.lastRender=-Infinity;this.dirty=true;this.revision=0;this.rendering=false;this.loading=false;this.loadEpoch=0;this.exporting=null;this.live=null;this.take=null;this.pixel={x:.5,y:.5};
      this.rawCanvas=this.doc.createElement("canvas");this.encodeCanvas=this.doc.createElement("canvas");this.decodeCanvas=this.doc.createElement("canvas");this.captureCanvas=this.doc.createElement("canvas");this.originalCanvas=this.q("[data-original]");this.processedCanvas=this.q("[data-processed]");
      this.stageList=this.q("[data-stage-list]");this.grid=this.q("[data-panels]");this.panels=Array.from(this.grid.children);this.panelIds=this.panels.map(p=>p.dataset.panel);this.arranging=false;
      this.stageList.addEventListener("input",e=>this.stageInput(e));
      root.addEventListener("input",e=>this.input(e));root.addEventListener("click",e=>this.click(e));
      this.q("[data-source-file]").addEventListener("change",e=>{const file=e.target.files?.[0];e.target.value="";if(file)this.loadFile(file);});
      this.q("[data-attach-file]").addEventListener("change",e=>{const file=e.target.files?.[0];e.target.value="";if(file)this.attach(file);});
      this.originalCanvas.addEventListener("pointerdown",e=>{if(!this.result?.original)return;const rect=this.originalCanvas.getBoundingClientRect();this.pixel={x:clamp((e.clientX-rect.left)/rect.width),y:clamp((e.clientY-rect.top)/rect.height)};this.drawPixel();});
      this.processedCanvas.addEventListener("pointerdown",e=>{if(this.state.compare!=="side"&&this.result?.original){const rect=this.processedCanvas.getBoundingClientRect();this.pixel={x:clamp((e.clientX-rect.left)/rect.width),y:clamp((e.clientY-rect.top)/rect.height)};this.drawPixel();}});
      this.setupGraph();this.setupLayout();this.sync(true);this.inspect();this.renderSoon();
      this.env.requestAnimationFrame(t=>this.tick(t));
      this.env.addEventListener("pagehide",()=>{if(this.layout.gesture)this.layout.finish();this.stopLive();this.audioStop();});
      this.doc.addEventListener("visibilitychange",()=>{if(this.doc.hidden){this.playing=false;this.stopLive();this.audioStop();this.sync();}});
    }
    create(tag,value){const el=this.doc.createElement(tag);if(value!==undefined)el.textContent=value;return el;}
    status(message){this.q("[data-process-status]").textContent=message;}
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
      const portable=C.encodePortable(frame,format);if(portable)return portable;
      const mime=C.nativeMimes[format];if(!mime)throw Error("Encoder unavailable for "+format);
      this.writeFrame(this.encodeCanvas,frame);
      const blob=await new Promise((resolve,reject)=>this.encodeCanvas.toBlob(b=>b?.type===mime?resolve(b):reject(Error(names[format]+" encoder unavailable in this browser.")),mime,quality/100));
      return new Uint8Array(await blob.arrayBuffer());
    }
    async decode(bytes,format){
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
        await new Promise((resolve,reject)=>{let timer;const clear=()=>{this.env.clearTimeout(timer);el.onloadeddata=el.onloadedmetadata=el.onerror=null;},done=()=>{clear();resolve();},fail=()=>{clear();reject(Error("Browser cannot decode this media container."));};
          if(video)el.onloadeddata=done;else el.onloadedmetadata=done;el.onerror=fail;timer=this.env.setTimeout(fail,10000);el.src=url;el.load();});
        if((!video&&!Number.isFinite(el.duration))||Number.isNaN(el.duration)||el.duration<=0)throw Error("Media duration could not be determined.");
        return {el,url};
      }catch(e){el.removeAttribute("src");el.load();this.env.URL.revokeObjectURL(url);throw e;}
    }
    disposeSource(source){
      if(!source)return;
      if(source.kind==="video"){source.video.pause();source.video.removeAttribute("src");source.video.load();this.env.URL.revokeObjectURL(source.url);}
      if(source.kind==="image")source.image.close?.();
      if(source.renderer)for(const image of new Set(Object.values(source.renderer.uploads)))image?.close?.();
    }
    audioStop(){const player=this.q("[data-audio-player]");player?.pause();if(this.audioURL){this.env.URL.revokeObjectURL(this.audioURL);this.audioURL=null;player.removeAttribute("src");player.load();}}
    setSource(source,{preserveProject=false}={}){
      const old=this.source;this.audioStop();
      if(old!==source&&old!==this.projectSource)this.disposeSource(old);
      if(!preserveProject){
        if(this.projectSource&&this.projectSource!==old&&this.projectSource!==source)this.disposeSource(this.projectSource);
        if(this.projectSource===old&&old!==source)this.disposeSource(old);
        this.projectSource=["optical","signal"].includes(source.kind)?source:null;
      }
      this.source=source;this.phase=0;this.playing=false;this.result=null;this.audioResult=null;this.prior=null;
      if(source.kind==="pattern")this.state.pattern=source.pattern;
      this.sync(true);this.inspect();this.renderSoon();
    }
    usePattern(){
      const pattern=this.state.pattern;if(pattern==="tone"||pattern==="sweep")this.setSource({kind:"audio",name:patternNames[pattern],audio:C.tone(pattern,this.state.duration),info:{Type:"Generated test tone",Format:"PCM"}});
      else this.setSource({kind:"pattern",pattern,name:patternNames[pattern],width:16,height:9,info:{Type:"Generated image",Format:"RGBA"}});
    }
    async patchProject(data,file){
      if(data?.format==="heketrocera-compression-cabinet"){this.state=C.readRecipe(data);if(this.source.kind==="pattern"&&["tone","sweep"].includes(this.state.pattern))this.usePattern();else if(this.source.kind==="pattern"){this.source.pattern=this.state.pattern;this.source.name=patternNames[this.state.pattern];}this.sync(true);this.inspect();this.renderSoon();this.status("Recipe imported · existing media retained.");return null;}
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
        const doc=new this.env.DOMParser().parseFromString(await response.text(),"text/html"),project=A.readProject(data,doc),audio=C.renderPatch(project,this.state.duration);
        return {kind:"audio",name:file.name,audio,patch:project,info:{Type:"Acoustic Cabinet project",Format:"JSON settings"},note:"Approximate synth patch render. Recorded loops, microphone input and live effects are not embedded in JSON."};
      }
      throw Error("JSON is not a supported Cabinet project or Compression recipe.");
    }
    async getImage(file,detected){
      const portable={QOI:"qoi",PPM:"ppm",PGM:"pgm",PBM:"pbm",TGA:"tga"}[detected.format];
      if(portable){const f=C.decodePortable(new Uint8Array(await file.arrayBuffer()),portable),canvas=this.doc.createElement("canvas");this.writeFrame(canvas,f);return {image:canvas,width:f.width,height:f.height,portableFrame:f};}
      if(["FLIF","BPG"].includes(detected.format))throw Error(detected.format+" detected. Its genuine decoder is not bundled in this version; use the YCoCg / progressive experiment with a supported image.");
      let image;try{image=await this.decodeImage(file);}catch{throw Error(detected.format+" detected but this browser could not decode it. Try PNG, JPEG, WebP, QOI or Netpbm.");}
      const width=image.width||image.naturalWidth,height=image.height||image.naturalHeight;
      try{C.size(width,height);}catch(e){image.close?.();throw e;}
      return {image,width,height};
    }
    async getAudio(file,detected){
      const buffer=await file.arrayBuffer();
      if(detected.format==="WAV"){const wav=C.readWav(new Uint8Array(buffer));if(wav)return wav;}
      // A metadata check avoids decoding an arbitrarily long compressed take.
      let media;try{media=await this.loadMediaElement(file,false);if(media.el.duration>C.MAX_AUDIO)throw Error("Select an audio excerpt of 30 seconds or less.");}
      finally{if(media){media.el.removeAttribute("src");media.el.load();this.env.URL.revokeObjectURL(media.url);}}
      const Offline=this.env.OfflineAudioContext||this.env.webkitOfflineAudioContext;
      if(!Offline)throw Error("Local audio decoding is unavailable.");
      const ctx=new Offline(1,1,44100),decoded=await ctx.decodeAudioData(buffer),n=Math.min(decoded.length,decoded.sampleRate*C.MAX_AUDIO);
      return {rate:decoded.sampleRate,channels:Array.from({length:Math.min(2,decoded.numberOfChannels)},(_,i)=>decoded.getChannelData(i).slice(0,n)),duration:decoded.duration};
    }
    async loadFile(file){
      if(this.exporting||this.live||this.loading)return;
      if(file.size>C.MAX_FILE){this.status("Source file exceeds 64 MiB. Use a smaller excerpt.");return;}
      const token=++this.loadEpoch;this.loading=true;this.playing=false;this.revision++;this.sync();this.status("Inspecting local file…");let source;
      try{
        await this.waitForPreview();
        // A header is inspected before type-specific decoding. Container
        // detection does not pretend to determine an ambiguous track type.
        const d=C.identify(new Uint8Array(await file.slice(0,4096).arrayBuffer()),file.name,file.type),info={Type:d.kind,Format:d.format||"Unknown",Codec:d.codec||"Not identified",Detection:d.confidence,"File size":bytesLabel(file.size)};
        if(d.kind==="project"){
          if(file.size>1024*1024)throw Error("Project JSON exceeds 1 MiB.");
          source=await this.patchProject(JSON.parse(await file.text()),file);
          if(source)source.info={...source.info,"File size":bytesLabel(file.size)};
        }else if(d.kind==="image"){
          const decoded=await this.getImage(file,d);source={kind:decoded.portableFrame?"raster":"image",name:file.name,...decoded,frame:decoded.portableFrame,info,note:["GIF","WebP","PNG"].includes(d.format)?"Still-image import uses the browser-decoded frame; use a video source for temporal imports.":""};
        }else if(d.kind==="audio"){
          const audio=await this.getAudio(file,d);source={kind:"audio",name:file.name,audio,info:{...info,Type:"Audio"},note:audio.duration>C.MAX_AUDIO?"First 30 seconds retained.":"Non-PCM media is decoded at the browser's working sample rate."};
        }else if(d.kind==="video"||d.kind==="media"){
          let media;
          try{media=await this.loadMediaElement(file,true);}catch(error){if(d.kind==="video")throw error;}
          if(media?.el.videoWidth){
            try{C.size(media.el.videoWidth,media.el.videoHeight);}catch(e){media.el.removeAttribute("src");media.el.load();this.env.URL.revokeObjectURL(media.url);throw e;}
            source={kind:"video",name:file.name,video:media.el,url:media.url,width:media.el.videoWidth,height:media.el.videoHeight,info:{...info,Type:"Video",Duration:Number.isFinite(media.el.duration)?media.el.duration.toFixed(2)+" s":"Unknown · selected excerpt"},note:"Preview uses the first selected loop duration of video. Original audio is not included in processed video exports; extract or upload audio separately."};
          }else{
            if(media){media.el.removeAttribute("src");media.el.load();this.env.URL.revokeObjectURL(media.url);}
            const audio=await this.getAudio(file,d);source={kind:"audio",name:file.name,audio,info:{...info,Type:"Audio"}};
          }
        }else throw Error("Unrecognised media signature.");
        if(token!==this.loadEpoch){this.disposeSource(source);return;}if(source){this.setSource(source);this.status("Source loaded · "+source.name);}
      }catch(e){if(token===this.loadEpoch)this.status("Import unavailable: "+e.message);}
      finally{if(token===this.loadEpoch){this.loading=false;this.sync();this.dirty=true;}}
    }
    async attach(file){
      if(!this.projectSource||file.size>C.MAX_FILE||this.exporting||this.live||this.loading)return;
      const project=this.projectSource,id=this.q("[data-attach-channel]").value,token=++this.loadEpoch;this.loading=true;this.revision++;this.sync();
      try{await this.waitForPreview();const d=C.identify(new Uint8Array(await file.slice(0,64).arrayBuffer()),file.name,file.type);if(d.kind!=="image")throw Error("Select an image file.");
        const result=await this.getImage(file,d);if(project!==this.projectSource||token!==this.loadEpoch){result.image.close?.();return;}
        if(project.kind==="signal"){project.renderer.uploads.a?.close?.();project.renderer.uploads.a=project.renderer.uploads.b=result.image;}
        else{project.renderer.uploads[id]?.close?.();project.renderer.uploads[id]=result.image;}
        project.renderer.reset();this.status("Image reattached · "+file.name);this.renderSoon();
      }catch(e){this.status("Could not reattach image: "+e.message);}finally{if(token===this.loadEpoch){this.loading=false;this.sync();this.renderSoon();}}
    }
    inspect(){
      const source=this.source,info={Name:source.name,...source.info};
      if(source.kind==="audio"){const a=source.audio;Object.assign(info,{"Decoded rate":a.rate.toLocaleString("en-GB")+" Hz",Channels:a.channels.length,Duration:(a.channels[0].length/a.rate).toFixed(2)+" s",...(a.sourceBits?{"PCM bit depth":a.sourceBits}:{})});}
      else{const [w,h]=this.dimensions();Object.assign(info,{Dimensions:source.kind==="pattern"?"Procedural":source.width+" × "+source.height,"Working frame":w+" × "+h});}
      this.list(this.q("[data-inspector]"),info);this.q("[data-source-note]").textContent=source.note||"";
      const project=this.projectSource,group=this.q("[data-attach-group]"),sel=this.q("[data-attach-channel]");group.hidden=!project||!isVisual(source);
      if(project){const ids=project.kind==="signal"?["a"]:project.state.layerOrder.filter(id=>project.state[id].source==="image");group.hidden=!ids.length||!isVisual(source);sel.replaceChildren(...ids.map(id=>{const o=this.create("option",id.toUpperCase()+(project.assets?.[id]?" · "+project.assets[id]:""));o.value=id;return o;}));}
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
    sync(rebuild=false,redrawGraph=true){
      const s=this.state,audio=this.source.kind==="audio",busy=!!this.exporting,live=!!this.live;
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
      this.action("play").textContent=this.playing?"Pause":"Play";this.action("play").setAttribute("aria-pressed",String(this.playing));this.action("play").disabled=audio||busy||this.loading;
      this.q("[data-scrub]").disabled=audio||busy||this.loading;this.action("restart").disabled=audio||busy;
      this.action("render").disabled=busy||this.loading;this.action("stream").disabled=busy||!this.result?.stream;
      this.action("add-stage").disabled=busy||s.stages.length>=4;
      for(const el of this.stageList.querySelectorAll("button,select,input"))el.disabled=busy||(el.dataset.stageRemove!==undefined&&s.stages.length===1);
      for(const el of this.all("[data-source-file],[data-attach-file]"))el.disabled=busy||live||this.loading;
      for(const action of ["pattern","patch-audio","patch-image"])this.action(action).disabled=busy||live||this.loading;
      for(const action of ["still-export","animation-export","audio-export","listen-original","listen-processed"])this.action(action).disabled=busy||live||this.loading||(action.startsWith("listen")||action==="audio-export"? !this.audioResult:!this.result);
      this.q('[data-key="compare"]').disabled=audio||busy;
      const vc=this.q('[data-key="videoCodec"]');for(const o of Array.from(vc.options))o.disabled=s.animFormat==="mp4"?o.value!=="avc":o.value==="avc";
      const video=["webm","mp4"].includes(s.animFormat),codec=s.animFormat==="mp4"?"avc":s.videoCodec==="avc"?"vp8":s.videoCodec;
      if(video&&!this.mime(codec)||s.loop==="continuous"&&!video)this.action("animation-export").disabled=true;
      this.action("animation-export").textContent=s.loop==="continuous"?"Record video":"Export animation";
      this.action("stop-record").hidden=!live;this.action("stop-record").disabled=!live||this.live?.stopping;
      this.action("cancel").hidden=!busy;this.action("cancel").disabled=!busy;this.q("[data-progress]").hidden=!busy&&!live;
      this.q("[data-export-note]").textContent=video?"Native "+(s.animFormat==="mp4"?"MP4 / AVC":codec.toUpperCase()+" / WebM")+" video · "+(this.mime(codec)?"available":"unavailable in this browser")+". Exports are silent; transparency is not guaranteed, and timing depends on encoding performance.":s.loop==="continuous"?"Continuous mode requires WebM or MP4.":"Linked and Ping-pong render modulated frames; the latter doubles duration.";
      const ac=this.q('[data-key="audioCodec"]');for(const o of Array.from(ac.options))o.disabled=o.value!=="wav"&&!this.mime(o.value);
      if(audio&&s.audioCodec!=="wav"&&!this.mime(s.audioCodec))this.action("audio-export").disabled=true;
      this.q("[data-processed-label]").textContent=s.compare==="split"?"Original | processed":s.compare==="difference"?"Absolute difference × 3":"Processed";
      this.q("[data-original-pane]").hidden=!audio&&s.compare!=="side";this.q("[data-monitors]").dataset.compare=audio?"side":s.compare;this.visibility();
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
      if(el.hasAttribute("data-scrub")){this.phase=Number(el.value)/1000;this.prior=null;this.source.renderer?.reset();this.renderSoon();return;}
      if(el.hasAttribute("data-chroma-preset")){const v={444:[1,1],422:[2,1],420:[2,2],411:[4,1]}[el.value];if(v){[this.state.c1x,this.state.c1y]=v;[this.state.c2x,this.state.c2y]=v;this.sync();this.renderSoon();}return;}
      const key=el.dataset.key;if(!key||!Object.hasOwn(this.state,key)||el.disabled)return;
      const old=this.state[key],v=el.type==="checkbox"?el.checked:typeof old==="number"?Number(el.value):el.value;
      this.state[key]=C.validateSettings({...this.state,[key]:v})[key];
      if(key==="animFormat"){if(this.state.animFormat==="mp4")this.state.videoCodec="avc";else if(this.state.videoCodec==="avc")this.state.videoCodec="vp8";}
      if(key==="resolution"){this.prior=null;this.source.renderer?.reset();this.inspect();}
      if(key==="pattern"&&this.source.kind==="pattern"&&!["tone","sweep"].includes(this.state.pattern)){this.source.pattern=this.state.pattern;this.source.name=patternNames[this.state.pattern];this.inspect();}
      this.sync();
      if(["compare","split","scope"].includes(key)&&this.result)this.drawResult(this.result);
      else if(key!=="pattern"||this.source.kind==="pattern")this.renderSoon();
    }
    click(event){
      const button=event.target.closest("button");if(!button||button.disabled)return;
      if(button.dataset.stageRemove!==undefined&&!this.exporting){if(this.state.stages.length>1){this.state.stages.splice(Number(button.dataset.stageRemove),1);this.sync(true);this.renderSoon();}return;}
      const a=button.dataset.action;if(!a)return;
      if(a==="cancel"){if(this.exporting)this.exporting.cancelled=true;return;}
      if(a==="stop-record"){this.stopLive();return;}
      if(this.exporting)return;
      if(a==="pattern")this.usePattern();
      else if(a==="play"){if(this.playing&&this.live)this.stopLive();this.playing=!this.playing;this.last=this.env.performance.now();this.sync();this.renderSoon();}
      else if(a==="restart"){this.phase=0;this.prior=null;this.source.renderer?.reset();this.renderSoon();}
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
      else if(a==="patch-audio"&&this.projectSource?.kind==="signal"){const project=this.projectSource;this.setSource({kind:"audio",name:project.name+" · synth patch",audio:C.renderPatch(project.state,this.state.duration),info:{Type:"Synaesthetic synth patch",Format:"PCM"},note:"Approximate offline synth render; audio-reactive feedback and recorded performances are not embedded in the project."},{preserveProject:true});}
      else if(a==="patch-image"&&this.projectSource)this.setSource(this.projectSource,{preserveProject:true});
      else if(a==="listen-original"||a==="listen-processed")this.listen(a==="listen-original");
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
    renderSoon(){this.dirty=true;this.revision++;}
    async processPreview(){
      if(this.rendering||this.exporting||this.loading)return;const revision=this.revision,source=this.source,settings=clone(this.state),phase=this.phase;this.dirty=false;this.rendering=true;
      try{
        if(source.kind==="audio"){
          const audio=C.processAudio(source.audio,settings);if(revision!==this.revision||source!==this.source)return;
          this.audioResult=audio;this.drawAudio(source.audio,audio);this.status("Audio ready · "+audio.rate.toLocaleString("en-GB")+" Hz · "+(settings.mod&&settings.target==="audioBits"?"modulated bit depth":settings.audioBits+"-bit effective resolution"));
        }else{
          const original=await this.frameAt(source,settings,phase),result=await processGenerations(original,settings,phase,this,{},this.prior);
          if(revision!==this.revision||source!==this.source)return;
          this.result=result;this.prior=result.processed;this.drawResult(result);this.status("Generation "+result.log.length+" · "+(result.stream?names[result.stream.codec]+" · "+bytesLabel(result.stream.bytes.length):"Unencoded"));
          if(this.live&&!this.live.stopping)this.writeFrame(this.captureCanvas,result.processed);
        }
        this.sync(false,false);
      }catch(e){if(revision===this.revision)this.status("Processing failed: "+e.message);}
      finally{this.rendering=false;}
    }
    tick(now){
      const elapsed=Math.max(0,(now-this.last)/1000);this.last=now;
      if(this.playing&&!this.exporting&&!this.loading&&isVisual(this.source)){this.phase=C.mod(this.phase+elapsed/this.state.duration);if(now-this.lastRender>=1000/this.state.fps-2&&!this.rendering){this.dirty=true;this.lastRender=now;}}
      if(this.dirty&&!this.rendering&&!this.exporting&&!this.loading)this.processPreview();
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
      this.drawPlanes(original,effective);this.drawPixel();this.drawScope(processed,effective.space);this.updatePhase(effective);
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
      const draw=(canvas,audio,color)=>{const w=480,h=160;canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d");ctx.fillStyle="#090705";ctx.fillRect(0,0,w,h);ctx.strokeStyle="#58462d";ctx.beginPath();ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();ctx.strokeStyle=color;ctx.beginPath();
        const channel=audio.channels[0],step=Math.max(1,Math.ceil(channel.length/w));for(let x=0;x<w;x++){let lo=0,hi=0;for(let i=x*step;i<Math.min(channel.length,(x+1)*step);i++){lo=Math.min(lo,channel[i]);hi=Math.max(hi,channel[i]);}ctx.moveTo(x,h/2-hi*h*.46);ctx.lineTo(x,h/2-lo*h*.46);}ctx.stroke();};
      draw(this.originalCanvas,original,"#c4b584");draw(this.processedCanvas,processed,"#f4d997");this.q("[data-original-pane]").hidden=false;this.q("[data-processed-label]").textContent="Processed";this.q("[data-monitors]").dataset.compare="side";this.q("[data-phase-label]").textContent=(processed.channels[0].length/processed.rate).toFixed(2)+" s";
    }
    listen(original){
      if(!this.audioResult||this.source.kind!=="audio")return;this.audioStop();const a=original?this.source.audio:this.audioResult,player=this.q("[data-audio-player]");this.audioURL=this.env.URL.createObjectURL(new Blob([C.wav(a)],{type:"audio/wav"}));player.src=this.audioURL;player.play().catch(()=>this.status("Use the audio player's Play control to listen."));
    }
    download(blob,ext,prefix="compression-cabinet"){
      const url=this.env.URL.createObjectURL(blob),a=this.doc.createElement("a");a.href=url;a.download=prefix+"-"+new Date().toISOString().replace(/[:.]/g,"-")+"."+ext;this.doc.body.append(a);a.click();a.remove();this.env.setTimeout(()=>this.env.URL.revokeObjectURL(url),30000);
    }
    async waitForPreview(){while(this.rendering)await delay(this.env,15);}
    beginExport(){
      if(this.exporting||this.live)return null;this.playing=false;this.revision++;this.exporting={cancelled:false};this.q("[data-progress]").value=0;this.sync();return this.exporting;
    }
    endExport(token){if(this.exporting===token)this.exporting=null;this.last=this.env.performance.now();this.sync();this.dirty=true;}
    async exportStill(){
      if(!isVisual(this.source))return;const token=this.beginExport();if(!token)return;
      try{await this.waitForPreview();abort(token);const source=this.source,s=clone(this.state),original=await this.frameAt(source,s,this.phase),result=await processGenerations(original,s,this.phase,this,token,this.prior),bytes=await this.encode(result.processed,s.output,s.outputQuality);abort(token);
        this.download(new Blob([bytes],{type:C.nativeMimes[s.output]||C.portableMimes[s.output]}),imageExt(s.output));this.exportStatus(names[s.output]+" ready · "+bytesLabel(bytes.length));
      }catch(e){this.exportStatus(token.cancelled?"Export cancelled.":"Still export failed: "+e.message);}finally{this.endExport(token);}
    }
    async exportAnimation(){
      if(!isVisual(this.source))return;const token=this.beginExport();if(!token)return;
      const s=clone(this.state),source=this.source,[w,h]=this.dimensions(source,s),maxGenerations=s.mod&&s.target==="generations"?8:s.generations,plan=C.animationPlan({...s,generations:maxGenerations},w,h),type=s.animFormat;
      try{
        if(!plan.allowed)throw Error("Frame/generation budget exceeded. Reduce resolution, duration, frame rate or generation count.");
        await this.waitForPreview();source.renderer?.reset();let prior=null;
        const video=type==="webm"||type==="mp4",render=async i=>{
          abort(token);const p=C.animationPhase(i,plan,s.loop==="pingpong"),original=await this.frameAt(source,s,p,i/plan.leg),result=await processGenerations(original,s,p,this,token,prior);prior=result.processed;this.q("[data-progress]").value=(i+1)/plan.count;this.exportStatus("Rendering "+(i+1)+" / "+plan.count+" frames");return result.processed;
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
      finally{source.renderer?.reset();this.prior=null;this.endExport(token);}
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
      if(this.source.kind!=="audio")return;const token=this.beginExport();if(!token)return;const s=clone(this.state);let ctx,source,rec,stream;
      try{
        await this.waitForPreview();abort(token);const audio=C.processAudio(this.source.audio,s),format=s.audioCodec;
        if(format==="wav"){const bytes=C.wav(audio,s.audioBits<=8&&!s.mod?8:16);this.download(new Blob([bytes],{type:"audio/wav"}),"wav");this.exportStatus("PCM WAV ready · "+bytesLabel(bytes.length));return;}
        const mime=this.mime(format),Audio=this.env.AudioContext||this.env.webkitAudioContext;if(!Audio||!mime)throw Error("Requested audio codec/container unavailable.");
        ctx=new Audio();await ctx.resume();abort(token);const buffer=ctx.createBuffer(audio.channels.length,audio.channels[0].length,audio.rate);audio.channels.forEach((ch,i)=>buffer.copyToChannel(ch,i));
        const destination=ctx.createMediaStreamDestination();stream=destination.stream;source=ctx.createBufferSource();source.buffer=buffer;source.connect(destination);const session=this.recorder(stream,mime,{audioBitsPerSecond:s.audioBitrate*1000},token);rec=session.recorder;rec.start(500);source.start();const start=ctx.currentTime,duration=buffer.duration;
        while(ctx.currentTime-start<duration&&!token.cancelled){this.q("[data-progress]").value=Math.min(1,(ctx.currentTime-start)/duration);this.exportStatus("Encoding "+audioNames[format]+" · "+Math.min(duration,ctx.currentTime-start).toFixed(1)+" / "+duration.toFixed(1)+" s");await delay(this.env,100);}
        if(rec.state!=="inactive")rec.stop();const blob=await session.done;abort(token);this.download(blob,mediaExtension(format));this.exportStatus(audioNames[format]+" ready · "+bytesLabel(blob.size));
      }catch(e){this.exportStatus(token.cancelled?"Export cancelled.":"Audio export failed: "+e.message);}
      finally{try{source?.stop();}catch{}if(rec&&rec.state!=="inactive")rec.stop();stream?.getTracks().forEach(t=>t.stop());if(ctx&&ctx.state!=="closed")await ctx.close().catch(()=>{});this.endExport(token);}
    }
  }
  return {Workspace,processGenerations,fits,mimeCandidates,bytesLabel};
});
