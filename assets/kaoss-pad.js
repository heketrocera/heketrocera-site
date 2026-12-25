/* Original synthesiser and microphone FX. Tab samples never enter this graph:
   only a stable, estimated key informs the user-triggered notes. */
(function(root,factory) {
  const api=factory();
  if(typeof module==="object" && module.exports) module.exports=api;
  else root.AudioToysPad=api;
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  const MAJOR=[0,2,4,5,7,9,11], MINOR=[0,2,3,5,7,8,10];
  const noteNames=["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
  function padNote(x,key,octave=3){
    const step=Math.round(clamp(x,0,1)*21);
    const intervals=key?.mode==="minor"?MINOR:MAJOR;
    const midi=12*(octave+1)+(key?.tonic??0)+intervals[step%7]+12*Math.floor(step/7);
    return {midi,frequency:440*Math.pow(2,(midi-69)/12),label:noteNames[midi%12]+(Math.floor(midi/12)-1)};
  }
  const cutoff=v=>80*Math.pow(12000/80,clamp(v,0,1));
  function smooth(param,v,c,t=.025){param.setTargetAtTime(v,c.currentTime,t);}
  function ramp(param,v,c,seconds){
    const now=c.currentTime;
    if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(now);
    else {param.cancelScheduledValues(now);param.setValueAtTime(param.value,now);}
    param.linearRampToValueAtTime(v,now+Math.max(.005,seconds));
  }
  class PadGraph{
    constructor(context,mode,micSession=null){
      if(!["synth","microphone"].includes(mode))throw Error("Invalid pad mode.");
      if(mode==="microphone" && micSession?.mode!=="microphone")throw Error("Only microphone audio can enter the effects processor.");
      this.context=context;this.mode=mode;this.nodes=[];
      const make=(method,...args)=>{const n=context[method](...args);this.nodes.push(n);return n;};
      this.bus=make("createGain");
      this.filter=make("createBiquadFilter");
      this.dry=make("createGain");this.wet=make("createGain");
      this.delay=make("createDelay",2);this.feedback=make("createGain");
      this.lfo=make("createOscillator");this.depth=make("createGain");
      this.mix=make("createGain");this.master=make("createGain");
      this.limiter=make("createDynamicsCompressor");
      this.analyser=make("createAnalyser");this.analyser.fftSize=Math.min(32768,Math.max(8192,2**Math.ceil(Math.log2(context.sampleRate*.15))));
      this.destination=make("createMediaStreamDestination");
      this.bus.connect(this.filter);
      this.filter.connect(this.dry);this.dry.connect(this.mix);
      this.filter.connect(this.delay);this.delay.connect(this.wet);this.wet.connect(this.mix);
      this.delay.connect(this.feedback);this.feedback.connect(this.delay);
      this.lfo.connect(this.depth);this.depth.connect(this.delay.delayTime);
      this.mix.connect(this.master);this.master.connect(this.limiter);
      this.limiter.connect(this.analyser);this.analyser.connect(this.destination);
      this.master.gain.value=0;this.wet.gain.value=0;this.feedback.gain.value=0;
      this.depth.gain.value=0;this.dry.gain.value=1;this.delay.delayTime.value=.18;
      this.limiter.threshold.value=-12;this.limiter.ratio.value=12;this.limiter.knee.value=6;
      this.filter.type="lowpass";this.filter.frequency.value=1800;this.filter.Q.value=.7;
      this.lfo.frequency.value=.4;this.lfo.start();
      if(mode==="microphone"){
        // This is the ONLY capture connection. The browser-tab mode never
        // constructs a media-stream source in this context.
        this.mic=make("createMediaStreamSource",micSession.stream);
        this.micGate=make("createGain");this.micGate.gain.value=0;
        this.mic.connect(this.micGate);this.micGate.connect(this.bus);
      }
      this.voice=null;this.voices=new Set();
    }
    settings(s,x,y){
      const c=this.context;
      const f=s.filter==="highpass"?"highpass":"lowpass";
      this.filter.type=f;
      smooth(this.filter.frequency,cutoff(this.mode==="synth"?y:x),c);
      smooth(this.filter.Q,clamp(s.resonance,.1,9),c);
      const amount=this.mode==="microphone"?y:s.wet;
      const wet=s.effect==="none"?0:clamp(amount,0,.85);
      smooth(this.dry.gain,1-wet*.5,c);smooth(this.wet.gain,wet,c);
      let time=.18,feedback=0,depth=0,rate=.4;
      if(s.effect==="delay"){time=.08+.72*amount;feedback=clamp(s.feedback,0,.65);}
      if(s.effect==="chorus"){time=.025;depth=.006*amount;rate=.8;feedback=.04;}
      if(s.effect==="flanger"){time=.004;depth=.003*amount;rate=.28;feedback=clamp(s.feedback*.7,0,.55);}
      smooth(this.delay.delayTime,time,c);smooth(this.feedback.gain,feedback,c);
      smooth(this.depth.gain,depth,c);smooth(this.lfo.frequency,rate,c);
      smooth(this.master.gain,clamp(s.volume,0,.6),c);
      if(this.voice)this.voice.osc.type=s.wave;
    }
    press(note,s){
      const c=this.context;
      if(this.mode==="microphone"){ramp(this.micGate.gain,1,c,.03);return;}
      if(this.voice){this.move(note,s);return;}
      const osc=c.createOscillator(),env=c.createGain();
      osc.type=s.wave;osc.frequency.value=note.frequency;env.gain.value=0;
      osc.connect(env);env.connect(this.bus);
      const now=c.currentTime,a=Math.max(.005,s.attack),d=Math.max(.005,s.decay);
      env.gain.setValueAtTime(0,now);env.gain.linearRampToValueAtTime(.24,now+a);
      env.gain.linearRampToValueAtTime(.24*s.sustain,now+a+d);
      const voice={osc,env};this.voice=voice;this.voices.add(voice);
      osc.onended=()=>{osc.disconnect();env.disconnect();this.voices.delete(voice);};
      osc.start();
    }
    move(note,s){if(this.voice){this.voice.osc.type=s.wave;smooth(this.voice.osc.frequency,note.frequency,this.context,.018);}}
    release(s){
      const c=this.context;
      if(this.micGate)ramp(this.micGate.gain,0,c,.04);
      const v=this.voice;if(!v)return;this.voice=null;
      const r=Math.max(.02,s.release);ramp(v.env.gain,0,c,r);v.osc.stop(c.currentTime+r+.02);
    }
    dispose(){
      for(const v of this.voices){try{v.osc.stop();}catch{}try{v.osc.disconnect();v.env.disconnect();}catch{}}
      try{this.lfo.stop();}catch{}
      for(const n of this.nodes)try{n.disconnect();}catch{}
      this.destination.stream.getTracks().forEach(t=>t.stop());
    }
  }
  function encodeWav(chunks,sampleRate,channels=2){
    const samples=chunks.reduce((n,c)=>n+c.length,0);
    const out=new ArrayBuffer(44+samples*2),v=new DataView(out);
    const str=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};
    str(0,"RIFF");v.setUint32(4,36+samples*2,true);str(8,"WAVE");str(12,"fmt ");
    v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);
    v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*channels*2,true);
    v.setUint16(32,channels*2,true);v.setUint16(34,16,true);str(36,"data");v.setUint32(40,samples*2,true);
    let p=44;for(const c of chunks)for(const s of c){v.setInt16(p,s,true);p+=2;}
    return out;
  }
  class Recorder{
    constructor(graph,env,url){this.graph=graph;this.env=env;this.url=url;this.chunks=[];this.frames=0;this.node=null;this.stopped=false;}
    async start(onTime,onLimit){
      const c=this.graph.context;
      if(!c.audioWorklet||!this.env.AudioWorkletNode)throw Error("WAV recording requires AudioWorklet in a supported browser.");
      await c.audioWorklet.addModule(this.url);
      if(this.stopped)return false;
      const node=this.node=new this.env.AudioWorkletNode(c,"heketrocera-pcm",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:"explicit",processorOptions:{maxFrames:Math.floor(c.sampleRate*300)}});
      node.port.onmessage=e=>{
        if(e.data.type==="pcm"){this.chunks.push(new Int16Array(e.data.samples));this.frames+=e.data.samples.byteLength/4;onTime(this.frames/c.sampleRate);}
        if(e.data.type==="done"){this.finish?.();if(!this.stopped)onLimit();}
      };
      // Record exactly the pad's limited output. Worklet outputs silence.
      this.graph.analyser.connect(node);node.connect(this.graph.destination);
      return true;
    }
    async stop(){
      this.stopped=true;const node=this.node;
      if(node){
        await new Promise(resolve=>{const timeout=this.env.setTimeout(resolve,350);this.finish=()=>{this.env.clearTimeout(timeout);resolve();};node.port.postMessage({type:"stop"});});
        try{this.graph.analyser.disconnect(node);node.disconnect();node.port.close();}catch{}
      }
      this.node=null;
      return this.frames?new Blob([encodeWav(this.chunks,this.graph.context.sampleRate)],{type:"audio/wav"}):null;
    }
  }
  class Pad{
    constructor(root,input,env,monitor,scope){
      this.root=root;this.input=input;this.env=env;this.monitor=monitor;this.scope=scope;
      const get=name=>root.querySelector("[data-pad-"+name+"]");
      for(const name of ["mode","enable","stop","follow","surface","cursor","pitch","key","status","audio","record","record-stop","download","timer","wave","filter","effect","resonance","feedback","wet","volume","attack","decay","sustain","release","octave","consent"])this[name]=get(name);
      this.graph=null;this.context=null;this.followSession=null;this.following=false;this.micHeld=false;
      this.keyValue=null;this.history=[];this.candidate=null;this.matches=0;this.keyTime=0;
      this.x=.5;this.y=.55;this.active=false;this.pointer=null;this.generation=0;this.followToken=0;this.blob=null;this.stopping=false;
      this.enable.addEventListener("click",()=>this.start());
      this.stop.addEventListener("click",()=>this.shutdown());
      this.follow.addEventListener("click",()=>this.following?this.stopFollow():this.startFollow());
      this.mode.addEventListener("change",()=>{if(this.mode.value==="microphone"&&this.following)this.stopFollow();this.updateUI();this.apply();});
      this.record.addEventListener("click",()=>this.startRecording());
      this["record-stop"].addEventListener("click",()=>this.stopRecording());
      this.download.addEventListener("click",()=>this.save());
      this.consent.addEventListener("change",()=>this.updateUI());
      for(const name of ["wave","filter","effect","resonance","feedback","wet","volume","attack","decay","sustain","release","octave"])this[name].addEventListener("input",()=>this.apply());
      this.surface.addEventListener("pointerdown",e=>{
        if(!this.graph||!this.active||this.pointer!==null)return;
        e.preventDefault();this.pointer=e.pointerId;this.surface.setPointerCapture(e.pointerId);this.position(e);this.trigger();
      });
      this.surface.addEventListener("pointermove",e=>{if(this.pointer===e.pointerId)this.position(e);});
      for(const type of ["pointerup","pointercancel","lostpointercapture"])this.surface.addEventListener(type,e=>{if(this.pointer===e.pointerId)this.releaseNote();});
      this.surface.addEventListener("keydown",e=>{
        if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"," ","Enter"].includes(e.key))return;
        e.preventDefault();
        if(e.key===" "||e.key==="Enter"){if(!e.repeat&&this.active)this.trigger();return;}
        this.x=clamp(this.x+(e.key==="ArrowRight"?.05:e.key==="ArrowLeft"?-.05:0),0,1);
        this.y=clamp(this.y+(e.key==="ArrowUp"?.05:e.key==="ArrowDown"?-.05:0),0,1);this.apply();
      });
      this.surface.addEventListener("keyup",e=>{if(e.key===" "||e.key==="Enter")this.releaseNote();});
      this.surface.addEventListener("blur",()=>this.releaseNote());
      env.addEventListener("blur",()=>this.releaseNote());
      env.addEventListener("pagehide",()=>this.shutdown());
      this.audio.muted=true;
      this.monitor?.subscribeOutput?.(id=>this.changeOutput(id));
      this.updateUI();this.apply();
    }
    settings(){return {wave:this.wave.value,filter:this.filter.value,effect:this.effect.value,resonance:+this.resonance.value,feedback:+this.feedback.value/100,wet:+this.wet.value/100,volume:+this.volume.value/100,attack:+this.attack.value,decay:+this.decay.value,sustain:+this.sustain.value/100,release:+this.release.value};}
    note(){return padNote(this.x,this.keyValue,+this.octave.value);}
    apply(){
      this.cursor.style.left=this.x*100+"%";this.cursor.style.top=(1-this.y)*100+"%";
      const s=this.settings(),note=this.note(),isMic=this.mode.value==="microphone";
      this.pitch.textContent=isMic?Math.round(cutoff(this.x))+" Hz":note.label;
      this.surface.setAttribute("aria-label",isMic?"Effects pad: horizontal cutoff, vertical intensity":"Synthesiser pad: horizontal pitch, vertical cutoff");
      this.graph?.settings(s,this.x,this.y);this.graph?.move(note,s);
    }
    position(e){const rect=this.surface.getBoundingClientRect();this.x=clamp((e.clientX-rect.left)/rect.width,0,1);this.y=1-clamp((e.clientY-rect.top)/rect.height,0,1);this.apply();}
    trigger(){if(!this.active)return;this.graph?.press(this.note(),this.settings());this.root.dataset.padPlaying="true";}
    releaseNote(){this.pointer=null;this.graph?.release(this.settings());this.root.dataset.padPlaying="false";}
    updateUI(){
      const mic=this.mode.value==="microphone",busy=Boolean(this.context)||this.starting||this.stopping;
      this.root.dataset.padMode=mic?"microphone":"synth";this.root.dataset.padActive=String(this.active);
      this.mode.disabled=busy;this.enable.disabled=Boolean(this.starting||this.active||this.stopping);this.enable.textContent=this.graph&&!this.active?"Enable sound":"Enable pad";
      this.stop.disabled=!busy||this.stopping;
      this.follow.disabled=mic||this.stopping;this.follow.textContent=this.following?"Stop key detection":"Follow input key";
      this.key.textContent=mic?"Microphone FX":this.keyValue?.name|| (this.following?"Estimating key…":"C major · free play");
      this.record.disabled=!this.active||Boolean(this.recorder)||Boolean(mic&&!this.consent.checked);
      this["record-stop"].disabled=!this.recorder;this.download.disabled=!this.blob||Boolean(this.recorder);
      this.consent.disabled=!mic||Boolean(this.recorder);
    }
    async start(){
      if(this.starting||this.active||this.stopping)return;
      if(this.graph){await this.play();return;}
      const mic=this.mode.value==="microphone";
      if(mic&&this.input.mode!=="microphone"){this.status.textContent="Select Microphone in Audio source before enabling microphone FX.";return;}
      const token=++this.generation;this.starting=true;this.updateUI();
      try{
        const C=this.env.AudioContext||this.env.webkitAudioContext;
        if(!C)throw Error("Web Audio is unavailable.");
        const context=this.context=new C();
        if(mic){
          this.stopFollow();this.status.textContent="Requesting microphone permission…";
          const session=await this.input.acquire(this);if(token!==this.generation)return;
          this.micHeld=true;this.graph=new PadGraph(context,"microphone",session);
        }else this.graph=new PadGraph(context,"synth");
        if(token!==this.generation)return;
        this.audio.srcObject=this.graph.destination.stream;this.apply();
        await this.play(token);
      }catch(e){if(token===this.generation){await this.shutdown();this.status.textContent=e.message||"Pad could not start.";}}
      finally{if(token===this.generation){this.starting=false;this.updateUI();}}
    }
    async play(token=this.generation){
      this.audio.muted=true;
      try{
        if(this.context.state==="suspended")await this.context.resume();
        if(this.audio.setSinkId)await this.audio.setSinkId(this.monitor?.sink||"");
        if(token!==this.generation)return;
        this.audio.muted=false;await this.audio.play();
        if(token!==this.generation)return;
        this.active=true;this.status.textContent=this.mode.value==="microphone"?"Microphone FX ready. Use headphones; press the pad to process.":"Synth ready. Press or drag the pad.";
        this.scope?.showPad?.({context:this.context,analyser:this.graph.analyser});
      }catch(e){if(token===this.generation){this.audio.muted=true;this.status.textContent="Audio could not start. Press Enable sound to retry.";}}
      this.updateUI();
    }
    async changeOutput(id){
      if(!this.graph||!this.audio.setSinkId)return;
      this.audio.muted=true;
      const token=this.generation;
      try{
        if(id===null)throw Error("Output disconnected");
        await this.audio.setSinkId(id);
        if(token===this.generation&&this.active)this.audio.muted=false;
      }catch{if(token===this.generation){this.active=false;this.releaseNote();this.status.textContent="Output unavailable. Choose an output, then enable sound.";this.updateUI();}}
    }
    async startFollow(){
      if(this.following||this.mode.value!=="synth"||this.stopping)return;
      this.following=true;this.updateUI();
      const token=this.followToken=(this.followToken||0)+1;
      try{
        const session=await this.input.acquire(this);
        if(token!==this.followToken||!this.following)return;
        this.followSession=session;this.history=[];this.lastAnalysis=-Infinity;this.lastSignal=-Infinity;this.candidate=null;this.matches=0;
        this.freq=new Float32Array(session.analyser.frequencyBinCount);
        this.timeData=new Float32Array(session.analyser.fftSize);
        this.followLoop(timeNow(this.env));
      }catch(e){if(token===this.followToken){this.following=false;this.status.textContent=e.message||"Key detection could not start.";this.updateUI();}}
    }
    followLoop(now){
      if(!this.following||!this.followSession)return;
      if(now-this.lastAnalysis>=170){
        this.lastAnalysis=now;
        const a=this.followSession.analyser,c=this.followSession.context,A=this.env.AudioToysAnalysis;
        a.getFloatTimeDomainData(this.timeData);
        if(A.rms(this.timeData)>.0015){
          a.getFloatFrequencyData(this.freq);const chroma=A.spectrumChroma(this.freq,c.sampleRate,a.fftSize);
          if(chroma){
            this.lastSignal=now;this.history.push({now,chroma});this.history=this.history.filter(e=>now-e.now<8000);
            if(this.history.length>=12){
              const sums=new Float64Array(12);for(const e of this.history)e.chroma.forEach((v,i)=>sums[i]+=v);
              const result=A.estimateKey(sums);
              if(result){if(this.candidate===result.code)this.matches++;else{this.candidate=result.code;this.matches=1;}
                if(this.matches>=3){this.keyValue=result;this.updateUI(); /* no note is triggered by detection */}}
            }
          }
        }
        if(now-this.lastSignal>2500){this.history=[];this.candidate=null;this.matches=0;}
      }
      this.frame=this.env.requestAnimationFrame(t=>this.followLoop(t));
    }
    stopFollow(release=true){
      ++this.followToken;this.following=false;this.followSession=null;this.env.cancelAnimationFrame(this.frame);
      if(release&&!this.micHeld)this.input.release(this);
      this.keyValue=null;this.updateUI();this.apply();
    }
    inputEnded(){
      if(this.micHeld||this.mode.value==="microphone")this.shutdown(false);
      else this.stopFollow(false);
    }
    async startRecording(){
      if(!this.active||this.recorder||(this.mode.value==="microphone"&&!this.consent.checked))return;
      this.blob=null;this.timer.textContent="00:00";
      const recorder=this.recorder=new Recorder(this.graph,this.env,new URL("../assets/kaoss-recorder-worklet.js",this.env.location.href));
      this.updateUI();this.status.textContent="Preparing WAV recorder…";
      try{
        const started=await recorder.start(seconds=>{this.timer.textContent=formatTime(seconds);},()=>this.stopRecording());
        if(started&&this.recorder===recorder)this.status.textContent="Recording pad output only.";
      }catch(e){if(this.recorder===recorder){this.recorder=null;this.status.textContent=e.message;this.updateUI();}}
    }
    async stopRecording(){
      const r=this.recorder;if(!r)return;
      if(this.recordingStop)return this.recordingStop;
      this.recordingStop=(async()=>{try{this.blob=await r.stop();this.status.textContent=this.blob?"Session ready to download (WAV).":"No audio was recorded.";}
      finally{this.recorder=null;this.recordingStop=null;this.updateUI();}})();
      return this.recordingStop;
    }
    save(){
      if(!this.blob)return;const url=this.env.URL.createObjectURL(this.blob);
      const a=this.env.document.createElement("a");a.href=url;a.download="heketrocera-session-"+new Date().toISOString().replace(/[:.]/g,"-")+".wav";a.click();
      this.env.setTimeout(()=>this.env.URL.revokeObjectURL(url),1000);
    }
    async shutdown(release=true){
      if(this.stopping)return;
      this.stopping=true;++this.generation;this.active=false;this.starting=false;this.audio.muted=true;this.releaseNote();this.updateUI();
      this.stopFollow(release&&!this.micHeld);if(release)this.input.release(this);this.micHeld=false;
      await this.stopRecording();
      if(this.graph)this.scope?.clearPad?.(this.graph.analyser);
      this.audio.pause();this.audio.srcObject=null;
      this.graph?.dispose();this.graph=null;
      if(this.context&&this.context.state!=="closed")await this.context.close().catch(()=>{});
      this.context=null;this.stopping=false;this.status.textContent=this.blob?"Pad off · session ready to download.":"Pad off";this.updateUI();
    }
  }
  const timeNow=env=>env.performance.now();
  const formatTime=seconds=>String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(Math.floor(seconds%60)).padStart(2,"0");
  return {Pad,PadGraph,Recorder,padNote,cutoff,encodeWav};
});
