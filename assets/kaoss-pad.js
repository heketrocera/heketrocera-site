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
  function manualKey(value){
    const match=/^(10|11|[0-9]):(major|minor)$/.exec(value||"");
    if(!match)return null;
    const tonic=Number(match[1]),mode=match[2];
    const names=["C","C♯","D","E♭","E","F","F♯","G","A♭","A","B♭","B"];
    return {tonic,mode,name:names[tonic]+" "+mode};
  }
  function padNote(x,key,octave=3){
    const step=Math.round(clamp(x,0,1)*21);
    const intervals=key?.mode==="minor"?MINOR:MAJOR;
    const midi=12*(octave+1)+(key?.tonic??0)+intervals[step%7]+12*Math.floor(step/7);
    return {midi,frequency:440*Math.pow(2,(midi-69)/12),label:noteNames[midi%12]+(Math.floor(midi/12)-1)};
  }
  function arpNote(base,key,index,octaves=1,direction="up",pattern="triad",steps=0){
    const scale=key?.mode==="minor"?MINOR:MAJOR,tonic=key?.tonic??0;
    const degree=Math.max(0,scale.indexOf(((base.midi-tonic)%12+12)%12));
    const intervals=({triad:[0,2,4],scale:[0,1,2,3,4,5,6],fifths:[0,4],octaves:[0]})[pattern]||[0,2,4];
    const count=intervals.length*clamp(Math.round(Number(octaves)||1),1,8);
    const cycle=direction==="updown"?Math.max(1,2*count-2):count;
    const length=steps>0?clamp(Math.round(steps),1,16):cycle;
    let i=mod(mod(index,length),cycle);
    if(direction==="down")i=count-1-i;
    else if(direction==="updown"&&i>=count)i=2*count-2-i;
    const semitones=n=>{
      const offset=degree+intervals[n%intervals.length];
      return scale[offset%7]+12*Math.floor(offset/7)-scale[degree]+12*Math.floor(n/intervals.length);
    };
    // Fit the whole pattern below the existing pitch ceiling rather than
    // folding individual high notes down and breaking the chosen direction.
    const transpose=12*Math.max(0,Math.ceil((base.midi+semitones(count-1)-119)/12));
    const midi=base.midi+semitones(i)-transpose;
    return {midi,frequency:440*Math.pow(2,(midi-69)/12),label:noteNames[midi%12]+(Math.floor(midi/12)-1)};
  }
  function arpInterval(bpm,division){return 60/clamp(Number(bpm)||120,40,240)*4/clamp(Number(division)||8,2,32);}
  const mod=(n,d)=>((n%d)+d)%d;
  const tempoGrid=(bpm,division)=>60/clamp(Number(bpm)||120,40,240)*4/clamp(Number(division)||16,4,32);
  const MAX_GRID_BARS=128,MAX_TAKE_SECONDS=300;
  const barLength=(bpm,bars)=>60/clamp(Number(bpm)||120,40,240)*4*clamp(Math.round(Number(bars)||1),1,MAX_GRID_BARS);
  const gridTime=(after,origin,step)=>{
    if(!Number.isFinite(after)||!Number.isFinite(origin)||!(step>0))return after;
    return origin+Math.ceil((after-origin)/step-1e-9)*step;
  };
  // Derive the visible subdivision from the same absolute audio clock as
  // quantised note onsets. No independent visual metronome or drift.
  function gridPosition(now,clock,division){
    const elapsed=now-clock.origin,step=clock.bar/division;
    if(!Number.isFinite(elapsed)||!(step>0))return null;
    const index=Math.floor(elapsed/step+1e-7);
    const subdivision=mod(index,division);
    return {step:subdivision,beat:Math.floor(subdivision/(division/4)),
      bar:Math.floor(index/division),phase:mod(elapsed,clock.bar)/clock.bar};
  }
  function loopPosition(transport,now){
    const duration=transport?.buffer?.duration;
    if(!(duration>0))return 0;
    return mod(transport.offset+Math.max(0,now-transport.when)*transport.rate,duration);
  }
  function loopBoundary(transport,after){
    const duration=transport?.buffer?.duration;
    if(!(duration>0)||!(transport.rate>0))return after;
    return gridTime(Math.max(after,transport.when),transport.when-transport.offset/transport.rate,duration/transport.rate);
  }
  function reverseAudioBuffer(context,buffer){
    const channels=buffer.numberOfChannels||2;
    const out=context.createBuffer(channels,buffer.length,buffer.sampleRate||context.sampleRate);
    for(let ch=0;ch<channels;ch++){
      const input=buffer.getChannelData(ch),output=out.getChannelData(ch);
      for(let i=0;i<input.length;i++)output[i]=input[input.length-1-i];
    }
    return out;
  }
  class Arpeggiator{
    constructor(graph,env,get){this.graph=graph;this.env=env;this.get=get;this.timer=null;this.index=0;}
    start(when){
      this.stop();this.index=0;this.next=Number.isFinite(when)?when:this.graph.context.currentTime+.015;
      this.tick();this.timer=this.env.setInterval(()=>this.tick(),25);
    }
    tick(){
      const now=this.graph.context.currentTime;
      if(this.next<now-.1)this.next=now+.015;
      // Schedule against Web Audio time, rather than triggering notes on DOM timers.
      while(this.next<now+.12){
        const {base,key,settings,arp}=this.get(),step=arp.step||arpInterval(arp.bpm,arp.division);
        const note=arpNote(base,key,this.index++,arp.octaves,arp.direction,arp.pattern,arp.steps);
        this.graph.playArpNote(note,settings,this.next,step*clamp(arp.gate,.15,.95));
        this.next+=step;
      }
    }
    stop(){if(this.timer!==null)this.env.clearInterval(this.timer);this.timer=null;this.graph.stopArp();}
  }
  // The click is routed directly into the selected playback stream, never
  // into the analyser, effects, or PCM recorder. Schedule against audio time.
  class Metronome{
    constructor(graph,env,getClock){
      this.graph=graph;this.env=env;this.getClock=getClock;this.clicks=new Set();this.timer=null;
    }
    start(){
      if(this.timer!==null)return;
      this.tick();this.timer=this.env.setInterval(()=>this.tick(),25);
    }
    tick(){
      const c=this.graph.context,now=c.currentTime,clock=this.getClock();
      const beat=clock.bar/4;
      if(!Number.isFinite(beat)||!(beat>0)||!Number.isFinite(clock.origin))return;
      // Extremely short loops can imply hundreds of beats per second.
      // Keep the clicks on-grid, but group beats to keep the cue audible.
      const stride=Math.max(1,Math.ceil(.09/beat)),step=beat*stride;
      // Rebase on tempo changes, loop starts, seeks and recording alignment.
      if(!this.clock||Math.abs(this.clock.bar-clock.bar)>1e-7||Math.abs(this.clock.origin-clock.origin)>1e-7){
        this.cancelClicks(now,true);this.clock={...clock};
        this.next=gridTime(now+.008,clock.origin,step);
      }
      if(this.next<now)this.next=gridTime(now+.008,clock.origin,step);
      while(this.next<now+.12){
        const index=Math.round((this.next-clock.origin)/beat);
        this.click(this.next,mod(index,4)===0);
        this.next=clock.origin+(index+stride)*beat;
      }
    }
    click(when,accent){
      const c=this.graph.context,osc=c.createOscillator(),gain=c.createGain(),click={osc,gain,when};
      osc.type="sine";osc.frequency.value=accent?1320:880;
      gain.gain.value=0;gain.gain.setValueAtTime(0,when);
      gain.gain.linearRampToValueAtTime(accent?1:.7,when+.002);
      gain.gain.linearRampToValueAtTime(0,when+.035);
      osc.connect(gain);gain.connect(this.graph.metronomeBus);
      this.clicks.add(click);osc.onended=()=>this.disconnect(click);
      osc.start(when);osc.stop(when+.04);
    }
    disconnect(click){
      if(!this.clicks.delete(click))return;
      try{click.osc.disconnect();click.gain.disconnect();}catch{}
    }
    cancelClicks(now,futureOnly=false){
      for(const click of this.clicks){
        if(futureOnly&&click.when<=now)continue;
        try{click.osc.stop(now);}catch{}
        this.disconnect(click);
      }
    }
    stop(){
      if(this.timer!==null)this.env.clearInterval(this.timer);
      this.timer=null;this.clock=null;this.cancelClicks(this.graph.context.currentTime);
    }
  }
  const isNoise=wave=>wave==="noise"||wave==="pink-noise";
  const sourceKind=wave=>isNoise(wave)||wave==="fm"?wave:"oscillator";
  const oscillatorShape=wave=>["sine","triangle","square","sawtooth"].includes(wave)?wave:"sine";
  const envelopeShape=wave=>!wave||wave==="flat"?"flat":oscillatorShape(wave);
  // Each envelope is unipolar. Weighted offsets and LFO depths make the
  // blend (1-mix)*A + mix*B, bounded between silence and the ADSR level.
  function envelopeBlend(s={}){
    const mix=clamp(Number(s.envMix)||0,0,1);
    return [{shape:envelopeShape(s.envAShape),rate:clamp(Number(s.envARate)||2,.1,20),weight:1-mix},
      {shape:envelopeShape(s.envBShape),rate:clamp(Number(s.envBRate)||2,.1,20),weight:mix}];
  }
  function pinkNoise(samples,random=Math.random){
    // Parallel recursive filters approximate a 1/f power spectrum.
    let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
    for(let i=0;i<samples.length;i++){
      const white=random()*2-1;
      b0=.99886*b0+white*.0555179;b1=.99332*b1+white*.0750759;
      b2=.969*b2+white*.153852;b3=.8665*b3+white*.3104856;
      b4=.55*b4+white*.5329522;b5=-.7616*b5-white*.016898;
      samples[i]=clamp((b0+b1+b2+b3+b4+b5+b6+white*.5362)*.15,-1,1);
      b6=white*.115926;
    }
    return samples;
  }
  const fmCutoff=value=>Math.round(20*Math.pow(900,clamp(Number(value)||0,0,100)/100));
  function fmParameters(s,note,sampleRate){
    const limit=sampleRate*.45;
    const ratio=clamp(Number(s.fmRatio)||2,.25,8);
    const index=clamp(Number(s.fmIndex??2)||0,0,8);
    const frequency=Math.min(limit,note.frequency*ratio);
    const trimDb=clamp(Number(s.fmTrimDb??6)||0,-12,12);
    return {gain:Math.pow(10,trimDb/20),wave:oscillatorShape(s.fmWave),frequency,depth:Math.min(limit,frequency*index),
      high:clamp(Number(s.fmHigh)||20,20,limit),low:clamp(Number(s.fmLow)||18000,20,limit)};
  }
  // Plot ADSR in actual relative time, using a fixed illustrative hold.
  function adsrCurve(s,hold=.35){
    const a=Math.max(.005,Number(s.attack)||.005),d=Math.max(.005,Number(s.decay)||.005),r=Math.max(.02,Number(s.release)||.02);
    const sustain=clamp(Number(s.sustain)||0,0,1),total=a+d+hold+r;
    const x=time=>(4+232*time/total).toFixed(2),y=(58-50*sustain).toFixed(2);
    return "M4 58 L"+x(a)+" 8 L"+x(a+d)+" "+y+" L"+x(a+d+hold)+" "+y+" L236 58";
  }
  // A curved point has an outgoing tangent vector; its incoming handle
  // is the opposite tangent. Clip handles along that ray (not separately
  // by axis) so the curve stays inside the XY surface and remains smooth.
  function pathHandle(point,sign=1){
    const handle=point.handle;
    if(!handle)return {x:point.x,y:point.y};
    const x=handle.x*sign,y=handle.y*sign;
    let scale=1;
    if(x>0)scale=Math.min(scale,(1-point.x)/x);
    else if(x<0)scale=Math.min(scale,-point.x/x);
    if(y>0)scale=Math.min(scale,(1-point.y)/y);
    else if(y<0)scale=Math.min(scale,-point.y/y);
    return {x:clamp(point.x+x*scale,0,1),y:clamp(point.y+y*scale,0,1)};
  }
  function pathSegment(a,b){
    if(!a.handle&&!b.handle)return null;
    // At corner points keep the chord's natural straight tangent.
    const chord={x:(b.x-a.x)/3,y:(b.y-a.y)/3};
    return [a.handle?pathHandle(a,1):{x:a.x+chord.x,y:a.y+chord.y},
      b.handle?pathHandle(b,-1):{x:b.x-chord.x,y:b.y-chord.y}];
  }
  function pathCoordinates(point){return [point.x*100,(1-point.y)*100].map(n=>n.toFixed(2)).join(",");}
  function pathSegmentCommand(a,b){
    const controls=pathSegment(a,b);
    return controls?"C"+controls.map(pathCoordinates).join(" ")+" "+pathCoordinates(b):"L"+pathCoordinates(b);
  }
  // Draw and traverse exactly the same cubic segments, including the return
  // to point one. Stepped mode still holds the anchor position.
  function pathPosition(points,phase,motion="trace"){
    if(!points.length)return null;
    if(points.length===1)return {x:points[0].x,y:points[0].y,index:0};
    const position=mod(phase,1)*points.length,index=Math.min(points.length-1,Math.floor(position));
    const a=points[index],b=points[(index+1)%points.length],t=motion==="step"?0:position-index;
    const controls=pathSegment(a,b);
    if(!controls||t===0)return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,index};
    const [c,d]=controls,u=1-t;
    const value=k=>clamp(u*u*u*a[k]+3*u*u*t*c[k]+3*u*t*t*d[k]+t*t*t*b[k],0,1);
    return {x:value("x"),y:value("y"),index};
  }
  const cutoff=v=>80*Math.pow(12000/80,clamp(v,0,1));
  function smooth(param,v,c,t=.025){param.setTargetAtTime(v,c.currentTime,t);}
  function ramp(param,v,c,seconds){
    const now=c.currentTime;
    if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(now);
    else {param.cancelScheduledValues(now);param.setValueAtTime(param.value,now);}
    param.linearRampToValueAtTime(v,now+Math.max(.005,seconds));
  }
  function makeLoopRack(make,context,bypassBus,lfo){
    const rack={filter:make("createBiquadFilter"),dry:make("createGain"),wet:make("createGain"),
      delay:make("createDelay",2),feedback:make("createGain"),depth:make("createGain"),mix:make("createGain")};
    rack.input=make("createGain");rack.output=make("createGain");rack.fxReturn=make("createGain");
    rack.input.gain.value=1;rack.output.gain.value=0;rack.fxReturn.gain.value=0;
    rack.wet.gain.value=0;rack.feedback.gain.value=0;rack.depth.gain.value=0;
    rack.filter.type="lowpass";rack.filter.frequency.value=1800;rack.filter.Q.value=.7;
    rack.delay.delayTime.value=.18;
    rack.filter.connect(rack.dry);rack.dry.connect(rack.mix);
    rack.filter.connect(rack.delay);rack.delay.connect(rack.wet);rack.wet.connect(rack.mix);
    rack.delay.connect(rack.feedback);rack.feedback.connect(rack.delay);
    lfo.connect(rack.depth);rack.depth.connect(rack.delay.delayTime);
    rack.mix.connect(rack.fxReturn);rack.fxReturn.connect(rack.output);rack.input.connect(rack.output);rack.output.connect(bypassBus);
    rack.process=false;return rack;
  }
  function setRack(rack,s,frequency,amount,c){
    rack.filter.type=s.filter==="highpass"?"highpass":"lowpass";
    smooth(rack.filter.frequency,frequency,c);smooth(rack.filter.Q,clamp(s.resonance,.1,9),c);
    const wet=s.effect==="none"?0:clamp(amount,0,.85);
    smooth(rack.dry.gain,1-wet*.5,c);smooth(rack.wet.gain,wet,c);
    let time=.18,feedback=0,depth=0,rate=.4;
    if(s.effect==="delay"){time=.08+.72*amount;feedback=clamp(s.feedback,0,.65);}
    if(s.effect==="chorus"){time=.025;depth=.006*amount;rate=.8;feedback=.04;}
    if(s.effect==="flanger"){time=.004;depth=.003*amount;rate=.28;feedback=clamp(s.feedback*.7,0,.55);}
    smooth(rack.delay.delayTime,time,c);smooth(rack.feedback.gain,feedback,c);smooth(rack.depth.gain,depth,c);
    return rate;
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
      this.outputBus=make("createGain");
      this.crusherDry=make("createGain");this.crusherWet=make("createGain");
      this.crusherDry.gain.value=1;this.crusherWet.gain.value=0;
      this.crusherNode=null;this.crusherLoading=null;this.disposed=false;
      this.outputBus.connect(this.crusherDry);
      this.limiter=make("createDynamicsCompressor");
      this.analyser=make("createAnalyser");this.analyser.fftSize=Math.min(32768,Math.max(8192,2**Math.ceil(Math.log2(context.sampleRate*.15))));
      this.destination=make("createMediaStreamDestination");
      this.metronomeBus=make("createGain");this.metronomeBus.gain.value=0;
      this.metronomeBus.connect(this.destination); // playback only, not the recording bus
      this.envelopeLfos=[];
      if(mode==="synth"){
        for(let i=0;i<2;i++){
          const osc=make("createOscillator"),depth=make("createGain");
          osc.type="sine";osc.frequency.value=2;depth.gain.value=0;
          osc.connect(depth);depth.connect(this.bus.gain);osc.start();
          this.envelopeLfos.push({osc,depth});
        }
      }
      this.bus.connect(this.filter);
      this.filter.connect(this.dry);this.dry.connect(this.mix);
      this.filter.connect(this.delay);this.delay.connect(this.wet);this.wet.connect(this.mix);
      this.delay.connect(this.feedback);this.feedback.connect(this.delay);
      this.lfo.connect(this.depth);this.depth.connect(this.delay.delayTime);
      this.mix.connect(this.master);this.master.connect(this.outputBus);
      this.crusherDry.connect(this.limiter);this.crusherWet.connect(this.limiter);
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
      this.voice=null;this.voices=new Set();this.arpVoices=new Set();
      this.loopRack=makeLoopRack(make,context,this.limiter,this.lfo);this.loopSource=null;
    }
    settings(s,x,y,loopOnly=false){
      const c=this.context;
      const frequency=cutoff(this.mode==="synth"?y:x),amount=this.mode==="microphone"?y:s.wet;
      const rate=setRack(this,s,frequency,amount,c);
      setRack(this.loopRack,s,loopOnly?cutoff(y):frequency,loopOnly?x:amount,c);
      smooth(this.lfo.frequency,rate,c);smooth(this.master.gain,clamp(s.volume,0,.6),c);
      this.setEnvelopes(s);
    }
    setEnvelopes(s){
      if(this.mode!=="synth")return;
      const channels=envelopeBlend(s),signature=JSON.stringify(channels);
      if(this.envelopeSignature===signature)return;
      this.envelopeSignature=signature;
      let offset=0;
      channels.forEach(({shape,rate,weight},i)=>{
        const {osc,depth}=this.envelopeLfos[i],flat=shape==="flat";
        offset+=weight*(flat?1:.5);
        if(!flat&&osc.type!==shape)osc.type=shape;
        smooth(osc.frequency,rate,this.context,.015);
        smooth(depth.gain,flat?0:weight*.5,this.context,.015);
      });
      smooth(this.bus.gain,offset,this.context,.015);
    }
    setMetronomeVolume(level){
      smooth(this.metronomeBus.gain,clamp(level,0,1)*.13,this.context,.015);
    }
    async prepareCrusher(env,url,onError){
      if(this.crusherNode)return this.crusherNode;
      if(this.disposed)return null;
      if(!this.context.audioWorklet||!env.AudioWorkletNode)
        throw Error("Bitcrusher requires AudioWorklet on HTTPS or localhost.");
      if(this.crusherLoading)return this.crusherLoading;
      // Leave the dry path connected while the processor loads. A failure
      // must not interrupt the synth, recorder, or loop playback.
      this.crusherLoading=(async()=>{
        await this.context.audioWorklet.addModule(url);
        if(this.disposed)return null;
        const node=new env.AudioWorkletNode(this.context,"heketrocera-bitcrusher",{
          numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
          channelCount:2,channelCountMode:"explicit"
        });
        this.crusherNode=node;
        this.outputBus.connect(node);node.connect(this.crusherWet);
        this.nodes.push(node);
        node.onprocessorerror=()=>{
          if(this.disposed)return;
          this.setCrusher(false,{});
          try{this.outputBus.disconnect(node);node.disconnect();node.port.close();}catch{}
          this.crusherNode=null;
          this.nodes=this.nodes.filter(n=>n!==node);
          onError?.();
        };
        return node;
      })();
      try{return await this.crusherLoading;}finally{this.crusherLoading=null;}
    }
    setCrusher(enabled,{bits=8,reduction=4,mix=1}={}){
      const c=this.context;
      if(this.disposed||c.state==="closed")return;
      const node=this.crusherNode,wet=enabled&&node?clamp(mix,0,1):0;
      const params={node,wet,bits:clamp(Math.round(bits),2,16),reduction:clamp(Math.round(reduction),1,64)};
      const previous=this.crusherParams;
      if(previous&&Object.keys(params).every(k=>previous[k]===params[k]))return;
      this.crusherParams=params;
      if(node){
        node.parameters.get("bits")?.setValueAtTime(params.bits,c.currentTime);
        node.parameters.get("reduction")?.setValueAtTime(params.reduction,c.currentTime);
      }
      // Linear wet/dry blend keeps levels predictable; ramp transitions.
      smooth(this.crusherDry.gain,1-wet,c,.012);smooth(this.crusherWet.gain,wet,c,.012);
    }
    setLoopControls(process,volume){
      const rack=this.loopRack;
      if(rack.process!==process){
        // Bypass retains the take's recorded level, independent of synth volume.
        try{rack.input.disconnect();}catch{}
        rack.input.connect(process?rack.filter:rack.output);
        rack.fxReturn.gain.setValueAtTime(process?1:0,this.context.currentTime);
        // A bypassed loop must join the final mix AFTER the bitcrusher,
        // not the pad's effects bus. Both routes still reach the limiter,
        // analyser, recorder and audio output.
        rack.output.disconnect();
        rack.output.connect(process?this.outputBus:this.limiter);
        rack.process=process;
      }
      smooth(rack.input.gain,clamp(volume,0,1),this.context);
    }
    playLoop(buffer,when=this.context.currentTime+.015,{rate=1,offset=0}={}){
      this.stopLoop();
      const source=this.context.createBufferSource();source.buffer=buffer;source.loop=true;
      rate=clamp(Number(rate)||1,.5,2);
      offset=buffer.duration>0?mod(Number(offset)||0,buffer.duration):0;
      if(source.playbackRate)source.playbackRate.value=rate;
      source.connect(this.loopRack.input);this.loopSource=source;
      this.loopTransport={buffer,when,offset,rate};
      this.loopRack.output.gain.cancelScheduledValues(this.context.currentTime);
      this.loopRack.output.gain.setValueAtTime(0,this.context.currentTime);
      this.loopRack.output.gain.setValueAtTime(1,when);
      source.start(when,offset);return when;
    }
    loopPosition(){return loopPosition(this.loopTransport,this.context.currentTime);}
    nextLoopBoundary(after){return loopBoundary(this.loopTransport,after);}
    setLoopRate(rate){
      const t=this.loopTransport,source=this.loopSource;
      if(!t||!source)return;
      const now=this.context.currentTime;
      const offset=this.loopPosition();
      rate=clamp(Number(rate)||1,.5,2);
      source.playbackRate?.setValueAtTime(rate,now);
      this.loopTransport={...t,when:Math.max(now,t.when),offset,rate};
    }
    stopLoop(){
      const now=this.context.currentTime;
      this.loopRack.output.gain.cancelScheduledValues(now);this.loopRack.output.gain.setValueAtTime(0,now);
      const source=this.loopSource;this.loopSource=null;this.loopTransport=null;
      if(source){try{source.stop();}catch{}try{source.disconnect();}catch{}}
    }
    makeVoiceSource(note,wave){
      const c=this.context;
      if(isNoise(wave)){
        const key=wave==="noise"?"noiseBuffer":"pinkNoiseBuffer";
        if(!this[key]){
          this[key]=c.createBuffer(1,Math.round(c.sampleRate*2),c.sampleRate);
          const samples=this[key].getChannelData(0);
          if(wave==="pink-noise")pinkNoise(samples);
          else for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
        }
        const source=c.createBufferSource();source.buffer=this[key];source.loop=true;return source;
      }
      const source=c.createOscillator();source.type=oscillatorShape(wave);source.frequency.value=note.frequency;return source;
    }
    makeVoice(note,s){
      const c=this.context,osc=this.makeVoiceSource(note,s.wave),env=c.createGain();
      const v={osc,env,wave:s.wave};env.gain.value=0;
      if(s.wave==="fm"){
        const modulator=c.createOscillator(),modDepth=c.createGain(),highpass=c.createBiquadFilter(),lowpass=c.createBiquadFilter(),fmGain=c.createGain();
        Object.assign(v,{modulator,modDepth,highpass,lowpass,fmGain});
        highpass.type="highpass";lowpass.type="lowpass";highpass.Q.value=lowpass.Q.value=.707;
        modulator.connect(modDepth);modDepth.connect(osc.frequency);
        osc.connect(highpass);highpass.connect(lowpass);lowpass.connect(fmGain);fmGain.connect(env);
        this.updateFM(v,note,s,true);
      }else osc.connect(env);
      env.connect(this.bus);return v;
    }
    updateFM(v,note,s,initial=false){
      const p=fmParameters(s,note,this.context.sampleRate);
      if(v.modulator.type!==p.wave)v.modulator.type=p.wave;
      const set=(param,value)=>initial?param.value=value:smooth(param,value,this.context,.018);
      set(v.osc.frequency,note.frequency);set(v.modulator.frequency,p.frequency);
      set(v.modDepth.gain,p.depth);set(v.highpass.frequency,p.high);set(v.lowpass.frequency,p.low);
      set(v.fmGain.gain,p.gain);
    }
    startVoice(v,when,s){
      // Detune rather than alter the base frequency so XY pitch changes and
      // FM ratio controls remain independent of the onset envelope.
      if(!isNoise(v.wave)){
        const amount=clamp(Number(s?.pitchAmount)||0,-24,24)*100;
        const decay=clamp(Number(s?.pitchDecay)||.15,.005,2);
        for(const param of [v.osc.detune,v.modulator?.detune]){
          if(!param)continue;
          param.setValueAtTime(amount,when);
          param.linearRampToValueAtTime(0,when+decay);
        }
      }
      v.modulator?.start(when);v.osc.start(when);
    }
    stopVoice(v,when){
      try{v.osc.stop(when);}catch{}
      try{v.modulator?.stop(when);}catch{}
    }
    disconnectVoice(v){
      for(const node of [v.osc,v.env,v.modulator,v.modDepth,v.highpass,v.lowpass,v.fmGain])try{node?.disconnect();}catch{}
    }
    playArpNote(note,s,when,duration){
      const c=this.context,voice=this.makeVoice(note,s),{osc,env}=voice;
      const attack=Math.min(Math.max(.005,s.attack),duration*.32);
      const decay=Math.min(Math.max(.005,s.decay),Math.max(.005,duration*.4));
      const release=Math.min(Math.max(.008,s.release),Math.max(.008,duration*.3));
      const end=when+duration,hold=Math.max(when+attack+decay,end-release);
      env.gain.setValueAtTime(0,when);env.gain.linearRampToValueAtTime(.24,when+attack);
      env.gain.linearRampToValueAtTime(.24*s.sustain,when+attack+decay);
      env.gain.setValueAtTime(.24*s.sustain,hold);env.gain.linearRampToValueAtTime(0,Math.max(end,hold+.005));
      voice.when=when;this.arpVoices.add(voice);
      osc.onended=()=>{this.disconnectVoice(voice);this.arpVoices.delete(voice);};
      this.startVoice(voice,when,s);this.stopVoice(voice,Math.max(end,hold+.005)+.01);
    }
    stopArp(immediate=false){
      const now=this.context.currentTime;
      for(const v of this.arpVoices){
        try{
          if(immediate||v.when>now){
            v.env.gain.cancelScheduledValues(now);v.env.gain.setValueAtTime(0,now);this.stopVoice(v,now);
            this.disconnectVoice(v);
          }else{
            // A short de-click envelope releases currently audible steps.
            ramp(v.env.gain,0,this.context,.012);this.stopVoice(v,now+.016);
          }
        }catch{}
      }
      this.arpVoices.clear();
    }
    press(note,s,when=this.context.currentTime){
      const c=this.context;
      if(this.mode==="microphone"){ramp(this.micGate.gain,1,c,.03);return;}
      if(this.voice){this.move(note,s);return;}
      const voice=this.makeVoice(note,s),{osc,env}=voice;
      const now=Math.max(c.currentTime,when),a=Math.max(.005,s.attack),d=Math.max(.005,s.decay);
      env.gain.setValueAtTime(0,now);env.gain.linearRampToValueAtTime(.24,now+a);
      env.gain.linearRampToValueAtTime(.24*s.sustain,now+a+d);
      Object.assign(voice,{when:now,attack:a,decay:d,sustain:s.sustain});this.voice=voice;this.voices.add(voice);
      osc.onended=()=>{this.disconnectVoice(voice);this.voices.delete(voice);};
      this.startVoice(voice,now,s);
    }
    move(note,s){
      const voice=this.voice;if(!voice)return;
      if(sourceKind(voice.wave)!==sourceKind(s.wave)){
        // Preserve held/latch state while briefly releasing the old source.
        this.release({...s,release:.025},true);this.press(note,s,Math.max(this.context.currentTime,voice.when));return;
      }
      if(s.wave==="fm")this.updateFM(voice,note,s);
      else if(!isNoise(s.wave)){voice.osc.type=oscillatorShape(s.wave);smooth(voice.osc.frequency,note.frequency,this.context,.018);}
      voice.wave=s.wave;
    }
    release(s,cancelPending=false){
      const c=this.context,now=c.currentTime;
      if(this.micGate)ramp(this.micGate.gain,0,c,.04);
      if(cancelPending){
        for(const voice of this.voices)if(voice.when>now){
          try{voice.env.gain.cancelScheduledValues(now);voice.env.gain.setValueAtTime(0,now);this.stopVoice(voice,now);this.disconnectVoice(voice);}catch{}
          this.voices.delete(voice);
        }
      }
      const v=this.voice;if(!v)return;this.voice=null;
      if(cancelPending&&v.when>now)return;
      const r=Math.max(.02,s.release);
      if(v.when>now){
        // Keep a quick tapped note audible on its quantised grid point.
        const end=v.when+Math.max(.035,Math.min(.1,v.attack+v.decay));
        const elapsed=end-v.when,level=elapsed<v.attack ? .24*elapsed/v.attack : .24*(1-(1-v.sustain)*clamp((elapsed-v.attack)/v.decay,0,1));
        v.env.gain.cancelScheduledValues(end);v.env.gain.linearRampToValueAtTime(level,end);
        v.env.gain.linearRampToValueAtTime(0,end+r);this.stopVoice(v,end+r+.02);
      }else{ramp(v.env.gain,0,c,r);this.stopVoice(v,now+r+.02);}
    }
    dispose(){
      this.disposed=true;
      if(this.crusherNode){this.crusherNode.onprocessorerror=null;try{this.crusherNode.port.close();}catch{}}
      this.stopArp(true);this.stopLoop();
      for(const v of this.voices){this.stopVoice(v,this.context.currentTime);this.disconnectVoice(v);}
      for(const {osc} of this.envelopeLfos)try{osc.stop();}catch{}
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
  // Decode local audio, including supported container soundtracks, without
  // enabling an AudioContext, permissions, playback or recording.
  async function decodeLocalAudio(file,env,maxSeconds=MAX_TAKE_SECONDS){
    if(!file.size)throw Error("This file is empty. Select a non-empty audio or video file.");
    if(file.size>64*1024*1024)throw Error("File is "+(file.size/1024/1024).toFixed(1)+" MiB; maximum 64 MiB. Choose a smaller excerpt.");
    if(file.type?.startsWith("image/"))throw Error("This is an image, not an audio file or video soundtrack.");
    const Offline=env.OfflineAudioContext||env.webkitOfflineAudioContext;
    if(!Offline)throw Error("Local audio decoding is unavailable in this browser.");
    const media=env.document.createElement(file.type?.startsWith("audio/")?"audio":"video"),url=env.URL.createObjectURL(file);
    media.preload="metadata";media.muted=true;
    try{
      await new Promise((resolve,reject)=>{
        let timer;const clear=()=>{env.clearTimeout(timer);media.onloadedmetadata=media.onerror=null;};
        media.onloadedmetadata=()=>{clear();resolve();};
        media.onerror=()=>{clear();const code=media.error?.code;reject(Error(code===2?"Browser could not read the local file.":code===3?"Browser recognised the media but could not decode it; it may be damaged.":"Browser does not recognise or support the container or codec. Try a PCM WAV."));};
        timer=env.setTimeout(()=>{clear();reject(Error("Timed out reading media metadata; the file may be incomplete or unreadable."));},10000);
        media.src=url;media.load();
      });
      if(!Number.isFinite(media.duration)||media.duration<=0)throw Error("The media has no readable duration.");
      if(media.duration>maxSeconds+.05)throw Error("File is "+media.duration.toFixed(2)+" seconds long. Choose a media excerpt of "+maxSeconds+" seconds or less.");
    }finally{media.removeAttribute("src");media.load();env.URL.revokeObjectURL(url);}
    let buffer;try{buffer=await new Offline(1,1,44100).decodeAudioData(await file.arrayBuffer());}
    catch{throw Error("Media metadata was readable, but its audio track could not be decoded locally. It may have no audio track or use an unsupported codec. Try a PCM WAV or supported audio-only export.");}
    if(!buffer.length||!buffer.numberOfChannels||!Number.isFinite(buffer.duration))throw Error("The file contains no usable audio samples.");
    if(buffer.duration>maxSeconds+.05)throw Error("The decoded audio exceeds the "+maxSeconds+" seconds limit. Trim to an excerpt.");
    return buffer;
  }
  function decodedWav(buffer){
    const channels=Math.min(2,buffer.numberOfChannels),tracks=Array.from({length:channels},(_,i)=>buffer.getChannelData(i)),pcm=new Int16Array(buffer.length*channels);
    for(let i=0;i<buffer.length;i++)for(let c=0;c<channels;c++){const n=clamp(tracks[c][i],-1,1);pcm[i*channels+c]=Math.round(n*(n<0?32768:32767));}
    return new Blob([encodeWav([pcm],buffer.sampleRate,channels)],{type:"audio/wav"});
  }
  class Recorder{
    constructor(graph,env,url){this.graph=graph;this.env=env;this.url=url;this.chunks=[];this.frames=0;this.node=null;this.stopped=false;}
    async start(onTime,onLimit,options={}){
      const c=this.graph.context;
      if(!c.audioWorklet||!this.env.AudioWorkletNode)throw Error("WAV recording requires AudioWorklet in a supported browser.");
      await c.audioWorklet.addModule(this.url);
      if(this.stopped)return false;
      // A one-pass overdub is scheduled at an exact audio frame shared by
      // the buffer source and recorder. Manual recordings begin immediately.
      const earliest=c.currentTime+(options.lead??.10);
      const scheduled=options.startAt||options.schedule;
      const requested=options.startAt?options.startAt(earliest):earliest;
      const startFrame=scheduled?Math.ceil(Math.max(earliest,requested)*c.sampleRate-1e-7):0;
      const frameLimit=typeof options.frames==="function"?options.frames(startFrame/c.sampleRate):options.frames;
      const maxFrames=Math.max(1,Math.min(Math.floor(c.sampleRate*MAX_TAKE_SECONDS),frameLimit??Infinity));
      this.startFrame=startFrame;this.maxFrames=maxFrames;
      const node=this.node=new this.env.AudioWorkletNode(c,"heketrocera-pcm",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:"explicit",processorOptions:{maxFrames,startFrame}});
      node.port.onmessage=e=>{
        if(e.data.type==="pcm"){this.chunks.push(new Int16Array(e.data.samples));this.frames+=e.data.samples.byteLength/4;onTime(this.frames/c.sampleRate);}
        if(e.data.type==="done"){this.done=true;this.finish?.();if(!this.stopped)onLimit();}
      };
      // Record exactly the pad's limited output. Worklet outputs silence.
      this.graph.analyser.connect(node);node.connect(this.graph.destination);
      options.schedule?.(startFrame/c.sampleRate);
      return true;
    }
    stopAt(when){
      if(!this.node||this.stopped||this.done)return null;
      const c=this.graph.context;
      this.stopFrame=Math.min(this.startFrame+this.maxFrames,Math.max(this.startFrame+1,Math.ceil(when*c.sampleRate-1e-7)));
      this.node.port.postMessage({type:"stop-at",frame:this.stopFrame});
      return this.stopFrame/c.sampleRate;
    }
    async stop(){
      this.stopped=true;const node=this.node;
      if(node){
        if(!this.done)await new Promise(resolve=>{const timeout=this.env.setTimeout(resolve,350);this.finish=()=>{this.env.clearTimeout(timeout);resolve();};node.port.postMessage({type:"stop"});});
        try{this.graph.analyser.disconnect(node);node.disconnect();node.port.close();}catch{}
      }
      this.node=null;
      // If a stop message arrives a render quantum late, trim the PCM to
      // the requested boundary rather than retaining the excess samples.
      const limit=this.stopFrame==null?Infinity:this.stopFrame-this.startFrame;
      if(this.frames>limit){
        let remaining=limit*2;
        this.chunks=this.chunks.flatMap(chunk=>{const slice=chunk.subarray(0,remaining);remaining-=slice.length;return slice.length?[slice]:[];});
        this.frames=limit;
      }
      return this.frames?new Blob([encodeWav(this.chunks,this.graph.context.sampleRate)],{type:"audio/wav"}):null;
    }
  }
  class Pad{
    constructor(root,input,env,monitor,scope){
      this.root=root;this.input=input;this.env=env;this.monitor=monitor;this.scope=scope;
      const get=name=>root.querySelector("[data-pad-"+name+"]");
      for(const name of ["mode","enable","stop","follow","surface","cursor","pitch","key","status","audio","record","record-stop","download","timer","wave","filter","effect","resonance","feedback","wet","volume","attack","decay","sustain","release","octave","consent","arp","arp-bpm","arp-division","arp-direction","arp-octaves","arp-gate","loop-play","loop-stop","loop-fx","loop-volume","loop-only","loop-status","overdub","undo","latch"])this[name]=get(name);
      this.graph=null;this.context=null;this.followSession=null;this.following=false;this.micHeld=false;
      for(const name of ["env-a-shape","env-a-rate","env-a-rate-value","env-b-shape","env-b-rate","env-b-rate-value","env-mix","env-mix-value","fm-controls","fm-wave","fm-ratio","fm-ratio-value","fm-index","fm-index-value","fm-high","fm-high-value","fm-low","fm-low-value","fm-trim","fm-trim-value","pitch-amount","pitch-amount-value","pitch-decay","pitch-decay-value","adsr-curve","attack-value","decay-value","sustain-value","release-value","arp-pattern","arp-steps","metronome-volume","metronome-volume-value"])this[name]=get(name);
      this.metronomeToggle=get("metronome");this.metronome=null;
      this.metronomeToggle?.addEventListener("change",()=>this.syncMetronome());
      this["metronome-volume"]?.addEventListener("input",()=>this.syncMetronome());
      for(const name of ["env-a-shape","env-a-rate","env-b-shape","env-b-rate","env-mix","fm-wave","fm-ratio","fm-index","fm-high","fm-low","fm-trim","pitch-amount","pitch-decay"])this[name]?.addEventListener("input",()=>this.apply());
      this.crusherToggle=get("crusher-toggle");
      this.crusherBits=get("crusher-bits");this.crusherRate=get("crusher-rate");this.crusherMix=get("crusher-mix");
      this.crusherBitsValue=get("crusher-bits-value");this.crusherRateValue=get("crusher-rate-value");this.crusherMixValue=get("crusher-mix-value");
      this.crusherStatus=get("crusher-status");this.crusherEnabled=false;this.projectCrusherRequested=false;this.crusherPending=false;this.crusherError="";
      this.crusherToggle?.addEventListener("click",()=>this.toggleCrusher());
      for(const control of [this.crusherBits,this.crusherRate,this.crusherMix])control?.addEventListener("input",()=>this.updateCrusher());
      this.manualKeySelect=get("manual-key");this.manualKey=manualKey(this.manualKeySelect?.value);
      this.keyValue=this.manualKey;this.history=[];this.candidate=null;this.matches=0;this.keyTime=0;
      this.x=.5;this.y=.55;this.active=false;this.pointer=null;this.generation=0;this.followToken=0;this.blob=null;this.previousBlob=null;this.takeDuration=0;this.previousDuration=0;this.takeBeats=null;this.previousBeats=null;this.stopping=false;this.loopPlaying=false;this.loopBusy=false;this.recordPreparing=false;this.held=false;this.latched=false;this.lastTap=null;this.gesture=null;this.lastDoubleAt=-Infinity;
      // Plot state lives independently of the audio context: users can edit
      // a path with sound off, and switching modes does not erase it.
      for(const name of ["surface-pad","surface-graph","path-plot","path-line","path-close","path-points","path-edit-cursor","path-controls","path-play","path-undo","path-clear","path-beats","path-motion","path-count","path-help"])this[name]=get(name);
      this.surfaceMode="pad";this.pathPoints=[];this.pathDrag=null;this.pathSelected=-1;this.pathDragKind=null;this.pathDragStart=null;this.pathPlaying=false;this.pathTimer=null;this.pathPhase=0;this.pathIndex=-1;this.pathLastTime=0;
      this.pathEditX=this.x;this.pathEditY=this.y;this.pathEditVisible=false;
      this["surface-pad"]?.addEventListener("click",()=>this.setSurfaceMode("pad"));
      this["surface-graph"]?.addEventListener("click",()=>this.setSurfaceMode("graph"));
      this["path-play"]?.addEventListener("click",()=>this.pathPlaying?this.releaseNote({cancelPending:true}):this.startPath());
      this["path-undo"]?.addEventListener("click",()=>this.undoPath());
      this["path-clear"]?.addEventListener("click",()=>this.clearPath());
      this.loopRate=get("loop-rate");this.loopRateValue=get("loop-rate-value");
      this.loopReverse=get("loop-reverse");this.loopSeek=get("loop-seek");this.loopPositionValue=get("loop-position-value");
      this.recordPhase=get("record-phase");this.loopRestart=get("loop-restart");this.loopFit=get("loop-fit");this.loopTempoValue=get("loop-tempo-value");
      this.snapRecord=get("snap-record");this.recordBoundary=get("record-boundary");this.snapRecording=false;this.recordGrid=null;this.recordStopAt=null;
      this.quantise=get("quantise");this.gridBpm=get("grid-bpm");this.gridDivision=get("grid-division");this.gridBars=get("grid-bars");this.gridDuration=get("grid-duration");this.alignOverdub=get("align-overdub");this.correctOverdub=get("overdub-quantise");
      this.noteGrid=get("note-grid");this.gridSource=get("grid-source");this.gridPositionValue=get("grid-position");
      this.gridBarValue=get("grid-bar");this.gridTargetValue=get("grid-target");
      this.gridProgress=get("grid-progress");this.gridFill=get("grid-fill");
      this.gridCells=Array.from(this.noteGrid?.querySelectorAll("[data-grid-step]")||[]);
      this.noteGridFrame=null;this.gridPaintedDivision=0;this.gridActiveCell=-1;this.gridTargetCell=-1;
      this.loopOffset=0;this.loopPaused=false;this.loopReversed=false;this.gridOrigin=0;this.transportTimer=null;this.scrubbing=false;
      this.loopRate?.addEventListener("input",()=>this.changeLoopRate());
      this.loopReverse?.addEventListener("change",()=>this.changeLoopDirection());
      this.loopSeek?.addEventListener("pointerdown",()=>{this.scrubbing=true;});
      for(const event of ["pointerup","pointercancel","blur"])this.loopSeek?.addEventListener(event,()=>{this.scrubbing=false;});
      this.loopSeek?.addEventListener("change",()=>this.seekLoop());
      this.loopRestart?.addEventListener("click",()=>this.restartLoop());
      this.loopFit?.addEventListener("click",()=>this.fitLoopToGrid());
      for(const control of [this.quantise,this.gridBpm,this.gridDivision,this.gridBars,this.alignOverdub,this.correctOverdub])control?.addEventListener("change",()=>this.changeGrid());
      this.snapRecord?.addEventListener("change",()=>this.updateUI());
      this.recordBoundary?.addEventListener("change",()=>this.updateUI());
      this.enable.addEventListener("click",()=>this.start());
      this.stop.addEventListener("click",()=>this.shutdown());
      this.follow.addEventListener("click",()=>this.following?this.stopFollow():this.startFollow());
      this.manualKeySelect?.addEventListener("change",()=>{
        this.manualKey=manualKey(this.manualKeySelect.value);
        if(this.following)this.stopFollow();
        else {this.keyValue=this.manualKey;this.updateUI();this.apply();}
      });
      this.mode.addEventListener("change",()=>{if(this.mode.value==="microphone"&&this.following)this.stopFollow();this.updateUI();this.apply();});
      this.record.addEventListener("click",()=>this.startRecording());
      this["record-stop"].addEventListener("click",()=>this.requestRecordStop());
      this["loop-play"].addEventListener("click",()=>this.loopPlaying?this.pauseLoop():this.playLoop());
      this["loop-stop"].addEventListener("click",()=>this.stopLoop());
      this.overdub.addEventListener("click",()=>this.startRecording("overdub"));
      this.undo.addEventListener("click",()=>this.undoTake());
      this["loop-fx"].addEventListener("change",()=>{if(!this["loop-fx"].checked)this["loop-only"].checked=false;this.refreshPerformanceMode();this.apply();this.updateUI();});
      this["loop-volume"].addEventListener("input",()=>this.apply());
      this["loop-only"].addEventListener("change",()=>{this.refreshPerformanceMode();this.apply();this.updateUI();});
      this.arp.addEventListener("change",()=>{this.refreshPerformanceMode();this.updateUI();});
      this.latch.addEventListener("click",()=>this.toggleLatch());
      for(const name of ["arp-bpm","arp-division","arp-direction","arp-octaves","arp-gate","arp-pattern","arp-steps"])this[name]?.addEventListener("change",()=>{
        if(name==="arp-bpm")this[name].value=clamp(Number(this[name].value)||120,40,240);
        if(this.held&&this.arp.checked)this.refreshPerformanceMode();
      });
      this.download.addEventListener("click",()=>this.save());
      this.importEpoch=0;this.importFile=get("import-file");this.importStatus=get("import-status");
      this.importFile?.addEventListener("change",()=>{const f=this.importFile.files?.[0];this.importFile.value="";if(f)this.importTake(f);});
      this.consent.addEventListener("change",()=>this.updateUI());
      for(const name of ["wave","filter","effect","resonance","feedback","wet","volume","attack","decay","sustain","release","octave"])this[name].addEventListener("input",()=>this.apply());
      this.surface.addEventListener("pointerdown",e=>this.pointerDown(e));
      this.surface.addEventListener("pointermove",e=>this.pointerMove(e));
      this.surface.addEventListener("pointerup",e=>this.pointerUp(e));
      for(const type of ["pointercancel","lostpointercapture"])this.surface.addEventListener(type,e=>{
        if(this.pointer===e.pointerId)this.releaseMomentary(true);
      });
      // Native double-click is a fallback for OS-specific click timings.
      // The pointer-based gesture also works on touchscreens and pens.
      this.surface.addEventListener("dblclick",e=>{
        e.preventDefault();
        if(this.surfaceMode==="graph")return;
        const now=this.eventTime(e);
        if(now-this.lastDoubleAt>150){this.lastTap=null;this.toggleLatch();}
      });
      this.surface.addEventListener("keydown",e=>{
        if(this.surfaceMode==="graph"){this.pathKey(e);return;}
        if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"," ","Enter","l","L","Escape"].includes(e.key))return;
        e.preventDefault();
        if(e.key==="Escape"){this.releaseNote({cancelPending:true});return;}
        if(e.key.toLowerCase()==="l"){if(!e.repeat)this.toggleLatch();return;}
        if(e.key===" "||e.key==="Enter"){if(!e.repeat&&this.active)this.trigger();return;}
        this.x=clamp(this.x+(e.key==="ArrowRight"?.05:e.key==="ArrowLeft"?-.05:0),0,1);
        this.y=clamp(this.y+(e.key==="ArrowUp"?.05:e.key==="ArrowDown"?-.05:0),0,1);this.apply();
      });
      this.surface.addEventListener("keyup",e=>{if(this.surfaceMode==="pad"&&(e.key===" "||e.key==="Enter"))this.releaseMomentary();});
      this.surface.addEventListener("blur",()=>this.releaseMomentary(true));
      // Intentional synth holds survive focus changes while adjusting
      // controls. For a live microphone, release on window focus loss.
      env.addEventListener("blur",()=>this.mode.value==="microphone"?this.releaseNote({cancelPending:true}):this.releaseMomentary(true));
      env.addEventListener("pagehide",()=>this.shutdown());
      this.audio.muted=true;
      this.monitor?.subscribeOutput?.(id=>this.changeOutput(id));
      this.updateUI();this.apply();
    }
    settings(){
      return {wave:this.wave.value,filter:this.filter.value,effect:this.effect.value,resonance:+this.resonance.value,feedback:+this.feedback.value/100,wet:+this.wet.value/100,volume:+this.volume.value/100,attack:+this.attack.value,decay:+this.decay.value,sustain:+this.sustain.value/100,release:+this.release.value,
        envAShape:this["env-a-shape"]?.value||"flat",envARate:Number(this["env-a-rate"]?.value)||2,
        envBShape:this["env-b-shape"]?.value||"triangle",envBRate:Number(this["env-b-rate"]?.value)||2,
        envMix:clamp(Number(this["env-mix"]?.value||0)/100,0,1),
        fmWave:this["fm-wave"]?.value||"sine",fmRatio:Number(this["fm-ratio"]?.value)||2,
        fmIndex:Number(this["fm-index"]?.value??2),fmHigh:fmCutoff(this["fm-high"]?.value??0),fmLow:fmCutoff(this["fm-low"]?.value??100),fmTrimDb:clamp(Number(this["fm-trim"]?.value??6)||0,-12,12),
        pitchAmount:clamp(Number(this["pitch-amount"]?.value)||0,-24,24),pitchDecay:clamp(Number(this["pitch-decay"]?.value)||.15,.005,2)};
    }
    updateSoundControls(s){
      const text=(name,value)=>{if(this[name])this[name].textContent=value;};
      text("env-a-rate-value",s.envARate.toFixed(1)+" Hz");text("env-b-rate-value",s.envBRate.toFixed(1)+" Hz");
      const wet=Math.round(s.envMix*100);text("env-mix-value",(100-wet)+"% A / "+wet+"% B");
      for(const channel of ["a","b"]){
        if(this["env-"+channel+"-rate"])this["env-"+channel+"-rate"].disabled=this["env-"+channel+"-shape"]?.value==="flat";
      }
      if(this["fm-controls"])this["fm-controls"].hidden=s.wave!=="fm";
      text("fm-ratio-value",s.fmRatio.toFixed(2)+"×");text("fm-index-value",s.fmIndex.toFixed(1));
      text("fm-high-value",s.fmHigh.toLocaleString("en-GB")+" Hz");text("fm-low-value",s.fmLow.toLocaleString("en-GB")+" Hz");
      text("fm-trim-value",(s.fmTrimDb>0?"+":"")+s.fmTrimDb+" dB");
      const seconds=n=>Number(n.toFixed(3))+" s";
      text("attack-value",seconds(s.attack));text("decay-value",seconds(s.decay));
      text("sustain-value",Math.round(s.sustain*100)+"%");text("release-value",seconds(s.release));
      text("pitch-amount-value",(s.pitchAmount>0?"+":"")+s.pitchAmount+" st");text("pitch-decay-value",seconds(s.pitchDecay));
      this["adsr-curve"]?.setAttribute("d",adsrCurve(s));
      const noise=isNoise(s.wave);
      if(this["pitch-amount"])this["pitch-amount"].disabled=noise;
      if(this["pitch-decay"])this["pitch-decay"].disabled=noise;
    }
    syncMetronome(){
      const checked=Boolean(this.metronomeToggle?.checked),level=clamp(Number(this["metronome-volume"]?.value??40)/100,0,1);
      if(this["metronome-volume-value"])this["metronome-volume-value"].textContent=Math.round(level*100)+"%";
      if(this["metronome-volume"])this["metronome-volume"].disabled=!checked;
      if(!checked||!this.active||!this.graph||this.stopping){
        this.metronome?.stop();this.metronome=null;this.graph?.setMetronomeVolume(0);return;
      }
      this.graph.setMetronomeVolume(level);
      if(!this.metronome){this.metronome=new Metronome(this.graph,this.env,()=>this.gridClock());this.metronome.start();}
      else this.metronome.tick();
    }
    note(){return padNote(this.x,this.keyValue,+this.octave.value);}
    tempoSettings(){
      return {enabled:Boolean(this.quantise?.checked),bpm:clamp(Number(this.gridBpm?.value)||120,40,240),
        division:clamp(Number(this.gridDivision?.value)||16,4,32),bars:clamp(Math.round(Number(this.gridBars?.value)||1),1,MAX_GRID_BARS),
        snap:Boolean(this.snapRecord?.checked),boundary:this.recordBoundary?.value||"grid",
        align:this.alignOverdub?this.alignOverdub.checked:true,correct:Boolean(this.correctOverdub?.checked)};
    }
    gridClock(){
      const s=this.tempoSettings(),t=this.graph?.loopTransport;
      const bar=t&&this.loopPlaying&&t.buffer.duration>0?t.buffer.duration/t.rate/(this.takeBeats?this.takeBeats/4:s.bars):barLength(s.bpm,1);
      return {origin:t&&this.loopPlaying?t.when-t.offset/t.rate:this.gridOrigin,bar,step:bar/s.division,bpm:240/bar};
    }
    recordClock(){
      const clock=this.gridClock(),boundary=this.tempoSettings().boundary;
      return {origin:clock.origin,beat:clock.bar/4,step:boundary==="bar"?clock.bar:boundary==="beat"?clock.bar/4:clock.step};
    }
    snapNotes(){
      const s=this.tempoSettings();
      return s.enabled||(this.recordMode==="overdub"&&s.correct);
    }
    noteStart(division=null){
      const now=this.context?.currentTime||0;
      if(!this.snapNotes()||this.mode.value!=="synth")return now;
      const grid=this.gridClock();
      const start=Math.max(now+.012,this.recordMode==="manual"?(this.recordStart||0):0);
      return gridTime(start,grid.origin,division?grid.bar/division:grid.step);
    }
    changeGrid(){
      if(this.gridBpm)this.gridBpm.value=this.tempoSettings().bpm;
      // Changing the clock while a held arpeggio is running resynchronises it.
      if(this.held&&this.arp.checked)this.refreshPerformanceMode();
      this.updateUI();
    }
    arpSettings(){
      const division=+this["arp-division"].value;
      const s={bpm:+this["arp-bpm"].value,division,direction:this["arp-direction"].value,octaves:+this["arp-octaves"].value,gate:+this["arp-gate"].value/100,pattern:this["arp-pattern"]?.value||"triad",steps:Number(this["arp-steps"]?.value)||0};
      if(this.snapNotes())s.step=this.gridClock().bar/division;
      return s;
    }
    loopOnly(){return this.loopPlaying&&this["loop-fx"].checked&&this["loop-only"].checked;}
    refreshPerformanceMode(){
      if(!this.held||!this.graph)return;
      if(this.loopOnly()&&this.latched){this.releaseNote();return;}
      this.arpeggiator?.stop();this.graph.release(this.settings(),true);
      if(!this.loopOnly())this.playHeld();
    }
    playHeld(when=null){
      if(this.loopOnly())return;
      if(this.mode.value==="synth"&&this.arp.checked){
        this.arpeggiator??=new Arpeggiator(this.graph,this.env,()=>({base:this.note(),key:this.keyValue,settings:this.settings(),arp:this.arpSettings()}));
        this.arpeggiator.start(when??(this.snapNotes()?this.noteStart(+this["arp-division"].value):undefined));
      }else this.graph.press(this.note(),this.settings(),when??this.noteStart());
    }
    apply(updateControls=true){
      this.cursor.style.left=this.x*100+"%";this.cursor.style.top=(1-this.y)*100+"%";
      const s=this.settings(),note=this.note(),isMic=this.mode.value==="microphone";
      const loopOnly=this.loopOnly(),noise=!isMic&&isNoise(s.wave),noiseName=s.wave==="pink-noise"?"Pink noise":"White noise";this.root.dataset.loopOnly=String(loopOnly);
      this.root.dataset.padWaveform=noise?"noise":"pitched";this.octave.disabled=noise;
      this.pitch.textContent=loopOnly?Math.round(cutoff(this.y))+" Hz":isMic?Math.round(cutoff(this.x))+" Hz":noise?noiseName:note.label;
      const axis=loopOnly?"Loop effects: horizontal intensity, vertical cutoff":isMic?"Effects: horizontal cutoff, vertical intensity":noise?noiseName+": vertical filter cutoff; noise has no pitch":"Synthesiser: horizontal pitch, vertical cutoff";
      this.surface.setAttribute("aria-label",this.surfaceMode==="graph"?"Graph mode. "+axis+". Enter plots, Alt-drag bends points, Space plays.":axis);
      if(updateControls)this.updateSoundControls(s);
      this.graph?.settings(s,this.x,this.y,loopOnly);this.graph?.setLoopControls(this["loop-fx"].checked,+this["loop-volume"].value/100);
      if(!loopOnly)this.graph?.move(note,s);
    }
    setSurfaceMode(mode){
      if(!["pad","graph"].includes(mode)||this.surfaceMode===mode)return;
      this.releaseNote({cancelPending:true});this.surfaceMode=mode;this.pathDrag=null;
      this.pathEditX=this.x;this.pathEditY=this.y;this.pathEditVisible=false;
      this.updatePathControls();this.renderPath();this.updateLatch();this.apply();
    }
    updatePathControls(){
      const graph=this.surfaceMode==="graph",playing=this.pathPlaying,count=this.pathPoints.length;
      this.root.dataset.padSurfaceMode=this.surfaceMode;this.root.dataset.padPathPlaying=String(playing);
      this["surface-pad"]?.setAttribute("aria-pressed",String(!graph));
      this["surface-graph"]?.setAttribute("aria-pressed",String(graph));
      for(const name of ["path-plot","path-controls","path-count"])if(this[name]){
        // SVG elements do not reflect the HTML hidden property.
        this[name].toggleAttribute?.("hidden",!graph);this[name].hidden=!graph;
      }
      if(this["path-play"]){
        this["path-play"].disabled=!playing&&(!this.active||count<2);
        this["path-play"].textContent=playing?"■ Stop path":"▶ Play path";
        this["path-play"].setAttribute("aria-pressed",String(playing));
      }
      for(const name of ["path-clear","path-undo"])if(this[name])this[name].disabled=count===0;
      if(this["path-count"])this["path-count"].textContent=count+" point"+(count===1?"":"s")+(playing?(count===1?" · holding":" · looping"):count===32?" · maximum":"");
    }
    renderPath(){
      const points=this.pathPoints,coord=p=>[p.x*100,(1-p.y)*100];
      const first=points[0],last=points[points.length-1],closing=this["path-close"];
      let main=first?"M"+pathCoordinates(first):"";
      for(let i=1;i<points.length;i++)main+=" "+pathSegmentCommand(points[i-1],points[i]);
      this["path-line"]?.setAttribute("d",main);
      if(closing){
        closing.setAttribute("visibility",points.length>1?"visible":"hidden");
        closing.setAttribute("d",points.length>1?"M"+pathCoordinates(last)+" "+pathSegmentCommand(last,first):"");
      }
      const group=this["path-points"],doc=this.surface.ownerDocument;
      if(group&&doc?.createElementNS){
        group.replaceChildren();
        const make=(tag,attributes,text)=>{
          const element=doc.createElementNS("http://www.w3.org/2000/svg",tag);
          for(const [name,value] of Object.entries(attributes))element.setAttribute(name,String(value));
          if(text)element.textContent=text;
          group.append(element);
        };
        const selected=points[this.pathSelected];
        if(selected?.handle){
          const [x1,y1]=coord(selected);
          for(const sign of [-1,1]){
            const [x2,y2]=coord(pathHandle(selected,sign));
            if(Math.hypot(x2-x1,y2-y1)<.25)continue;
            make("line",{class:"path-handle-line",x1,y1,x2,y2});
            make("circle",{class:"path-handle",cx:x2,cy:y2,r:1.55});
          }
        }
        points.forEach((p,index)=>{
          const [x,y]=coord(p),active=index===this.pathSelected;
          make("circle",{class:active?"path-point-selected":"path-point",cx:x,cy:y,r:2.4});
          make("text",{class:"path-point-label",x:clamp(x,2,98),y:clamp(y,2,98)},String(index+1));
        });
      }
      this.updatePathEditCursor();this.updatePathControls();
    }
    updatePathEditCursor(){
      const cursor=this["path-edit-cursor"];
      if(!cursor)return;
      cursor.setAttribute("visibility",this.pathPlaying&&this.pathEditVisible?"visible":"hidden");
      cursor.setAttribute("cx",String(this.pathEditX*100));
      cursor.setAttribute("cy",String((1-this.pathEditY)*100));
    }
    setPathEditPosition(x,y,keyboard=false){
      // Editing has its own coordinates; only the audio-clock playhead
      // may change the synth's XY position while the path is running.
      this.pathEditX=x;this.pathEditY=y;this.pathEditVisible=keyboard;
      if(!this.pathPlaying){this.x=x;this.y=y;this.apply(false);}
      this.updatePathEditCursor();
    }
    addPathPoint(x=this.pathEditX,y=this.pathEditY){
      if(this.pathPoints.length>=32)return false;
      this.pathPoints.push({x:clamp(x,0,1),y:clamp(y,0,1)});
      this.pathSelected=this.pathPoints.length-1;this.renderPath();return true;
    }
    undoPath(){
      if(!this.pathPoints.length)return;
      this.pathPoints.pop();this.pathSelected=Math.min(this.pathSelected,this.pathPoints.length-1);
      if(this.pathDrag!==null&&this.pathDrag>=this.pathPoints.length){this.pathDrag=null;this.pathDragKind=null;this.pathDragStart=null;}
      if(!this.pathPoints.length&&this.pathPlaying)this.releaseNote({cancelPending:true});
      this.renderPath();
    }
    clearPath(){
      this.pathPoints=[];this.pathSelected=-1;
      if(this.pathPlaying)this.releaseNote({cancelPending:true});
      this.renderPath();
    }
    pathEventPosition(e,rect=this.surface.getBoundingClientRect()){
      return {x:clamp((e.clientX-rect.left)/rect.width,0,1),y:1-clamp((e.clientY-rect.top)/rect.height,0,1)};
    }
    setPathHandle(index,x,y){
      const point=this.pathPoints[index];if(!point)return;
      if(Math.hypot(x,y)<.005)delete point.handle;
      else point.handle={x:clamp(x,-1,1),y:clamp(y,-1,1)};
      this.renderPath();
    }
    pathPointerDown(e){
      if(this.pointer!==null||e.isPrimary===false||(e.button!==undefined&&e.button!==0))return;
      e.preventDefault();this.pointer=e.pointerId;this.surface.setPointerCapture(e.pointerId);
      const rect=this.surface.getBoundingClientRect(),xy=this.pathEventPosition(e,rect);
      this.pathDragKind=null;this.pathDragStart={x:e.clientX,y:e.clientY,moved:false};
      const distanceTo=p=>Math.hypot((p.x-xy.x)*rect.width,(p.y-xy.y)*rect.height);
      let nearest=-1,distance=13;
      this.pathPoints.forEach((p,i)=>{
        const d=distanceTo(p);if(d<distance){nearest=i;distance=d;}
      });
      // Once visible, the handle tips can also be dragged directly.
      const selected=this.pathPoints[this.pathSelected];
      if(!e.altKey&&selected?.handle){
        for(const sign of [-1,1]){
          const d=distanceTo(pathHandle(selected,sign));
          if(d<Math.min(11,distance)){
            nearest=this.pathSelected;distance=d;this.pathDragKind="handle";this.pathDragSign=sign;
          }
        }
      }
      if(nearest>=0){
        this.pathDrag=this.pathSelected=nearest;
        if(!this.pathDragKind){this.pathDragKind=e.altKey?"bend":"point";this.pathDragSign=1;}
        const point=this.pathPoints[nearest];this.setPathEditPosition(point.x,point.y);this.renderPath();
      }else if(!e.altKey){
        this.setPathEditPosition(xy.x,xy.y);
        this.pathDrag=this.addPathPoint(xy.x,xy.y)?this.pathPoints.length-1:null;this.pathDragKind="point";
      }else{
        this.pathDrag=null;
      }
    }
    pathPointerMove(e){
      if(this.pointer!==e.pointerId||this.pathDrag===null)return;
      const xy=this.pathEventPosition(e),start=this.pathDragStart,point=this.pathPoints[this.pathDrag];
      if(!point||!start)return;
      if(Math.hypot(e.clientX-start.x,e.clientY-start.y)>2)start.moved=true;
      if(!start.moved)return;
      if(this.pathDragKind==="bend"||this.pathDragKind==="handle"){
        const sign=this.pathDragSign||1;
        this.setPathHandle(this.pathDrag,(xy.x-point.x)*sign,(xy.y-point.y)*sign);
      }else{
        this.setPathEditPosition(xy.x,xy.y);
        // Preserve the tangent when moving an already curved anchor.
        point.x=xy.x;point.y=xy.y;this.renderPath();
      }
    }
    finishPathDrag(){
      // Alt-click without moving restores a corner.
      if(this.pathDragKind==="bend"&&this.pathDragStart&&!this.pathDragStart.moved&&this.pathDrag!==null){
        this.setPathHandle(this.pathDrag,0,0);
      }
      this.pointer=null;this.pathDrag=null;this.pathDragKind=null;this.pathDragStart=null;
    }
    pathKey(e){
      if(!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Enter"," ","Delete","Backspace","Escape"].includes(e.key))return;
      e.preventDefault();
      if(e.key==="Escape"){this.releaseNote({cancelPending:true});return;}
      if(e.key===" "){if(!e.repeat){if(this.pathPlaying)this.releaseNote({cancelPending:true});else this.startPath();}return;}
      if(e.key==="Enter"){if(!e.repeat)this.addPathPoint();return;}
      if(e.key==="Delete"||e.key==="Backspace"){
        if(!e.repeat){if(e.altKey&&this.pathSelected>=0)this.setPathHandle(this.pathSelected,0,0);else this.undoPath();}
        return;
      }
      if(e.altKey&&this.pathSelected>=0){
        const handle=this.pathPoints[this.pathSelected].handle||{x:0,y:0};
        this.setPathHandle(this.pathSelected,handle.x+(e.key==="ArrowRight"?.05:e.key==="ArrowLeft"?-.05:0),
          handle.y+(e.key==="ArrowUp"?.05:e.key==="ArrowDown"?-.05:0));return;
      }
      this.setPathEditPosition(clamp(this.pathEditX+(e.key==="ArrowRight"?.05:e.key==="ArrowLeft"?-.05:0),0,1),
        clamp(this.pathEditY+(e.key==="ArrowUp"?.05:e.key==="ArrowDown"?-.05:0),0,1),true);
    }
    pathDuration(){
      const beats=clamp(Number(this["path-beats"]?.value)||4,1,32),bar=this.gridClock().bar;
      return Math.max(.025,beats*bar/4);
    }
    startPath(){
      if(!this.active||!this.graph||this.surfaceMode!=="graph"||this.pathPlaying||this.pathPoints.length<2)return;
      this.releaseNote({cancelPending:true});
      this.pathEditX=this.x;this.pathEditY=this.y;this.pathEditVisible=false;
      const first=this.pathPoints[0];this.x=first.x;this.y=first.y;this.apply(false);
      this.pathPlaying=true;this.pathPhase=0;this.pathIndex=0;
      this.pathLastTime=this.mode.value==="synth"?this.noteStart(this.arp.checked?+this["arp-division"].value:null):this.context.currentTime;
      this.trigger(this.pathLastTime);this.pathTimer=this.env.setInterval(()=>this.tickPath(),25);
      this.renderPath();
    }
    tickPath(){
      if(!this.pathPlaying||!this.active||!this.context)return;
      const now=this.context.currentTime;
      if(now<this.pathLastTime)return;
      this.pathPhase=mod(this.pathPhase+(now-this.pathLastTime)/this.pathDuration(),1);this.pathLastTime=now;
      const motion=this["path-motion"]?.value||"trace",point=pathPosition(this.pathPoints,this.pathPhase,motion);
      if(!point){this.releaseNote({cancelPending:true});return;}
      const retrigger=motion==="step"&&point.index!==this.pathIndex&&this.mode.value==="synth"&&!this.arp.checked&&!this.loopOnly();
      if(retrigger)this.graph.release({...this.settings(),release:Math.min(.05,this.settings().release)},true);
      this.pathIndex=point.index;this.x=point.x;this.y=point.y;this.apply(false);
      if(retrigger)this.graph.press(this.note(),this.settings(),now);
    }
    stopPath(){
      if(this.pathTimer!==null)this.env.clearInterval(this.pathTimer);
      this.pathTimer=null;this.pathPlaying=false;this.pathIndex=-1;this.pathDrag=null;this.pathDragKind=null;this.pathDragStart=null;
      this.pathEditX=this.x;this.pathEditY=this.y;this.pathEditVisible=false;this.renderPath();
    }
    position(e){const rect=this.surface.getBoundingClientRect();this.x=clamp((e.clientX-rect.left)/rect.width,0,1);this.y=1-clamp((e.clientY-rect.top)/rect.height,0,1);this.apply();}
    eventTime(e){return Number.isFinite(e.timeStamp)?e.timeStamp:this.env.performance.now();}
    pointerDown(e){
      if(this.surfaceMode==="graph"){this.pathPointerDown(e);return;}
      if(!this.graph||!this.active||this.pointer!==null||e.isPrimary===false||(e.button!==undefined&&e.button!==0))return;
      e.preventDefault();this.pointer=e.pointerId;
      this.gesture={x:e.clientX,y:e.clientY,at:this.eventTime(e),type:e.pointerType||"mouse",moved:false};
      this.surface.setPointerCapture(e.pointerId);this.position(e);this.trigger();
    }
    pointerMove(e){
      if(this.surfaceMode==="graph"){this.pathPointerMove(e);return;}
      if(this.pointer!==e.pointerId)return;
      if(this.gesture&&Math.hypot(e.clientX-this.gesture.x,e.clientY-this.gesture.y)>12){
        this.gesture.moved=true;this.lastTap=null;
      }
      this.position(e);
    }
    pointerUp(e){
      if(this.pointer!==e.pointerId)return;
      if(this.surfaceMode==="graph"){this.finishPathDrag();return;}
      const gesture=this.gesture,now=this.eventTime(e);
      this.pointer=null;this.gesture=null;
      const tap=gesture&&!gesture.moved&&now-gesture.at<=350&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<=12;
      const previous=this.lastTap;
      if(tap&&previous&&previous.type===gesture.type&&now-previous.at<=400&&
         Math.hypot(e.clientX-previous.x,e.clientY-previous.y)<=28){
        this.lastTap=null;this.lastDoubleAt=now;this.toggleLatch();
        if(this.loopOnly())this.releaseNote();
        return;
      }
      this.lastTap=tap?{x:e.clientX,y:e.clientY,at:now,type:gesture.type}:null;
      if(!this.latched)this.releaseNote({preserveTap:true});
    }
    updateLatch(){
      this.root.dataset.padLatched=String(this.latched);
      this.latch.disabled=!this.active||this.loopOnly()||this.surfaceMode==="graph";
      this.latch.setAttribute("aria-pressed",String(this.latched));
      this.latch.textContent=this.latched?"Latch on":"Latch off";
    }
    toggleLatch(){
      if(!this.active||!this.graph||this.loopOnly()||this.surfaceMode==="graph")return;
      if(this.latched){this.releaseNote({cancelPending:true});return;}
      this.latched=true;this.trigger();this.updateLatch();
    }
    trigger(when=null){if(!this.active||this.held)return;this.held=true;this.playHeld(when);this.root.dataset.padPlaying="true";}
    releaseMomentary(cancelPending=false){
      this.pointer=null;this.gesture=null;this.lastTap=null;this.pathDrag=null;this.pathDragKind=null;this.pathDragStart=null;
      if(this.pathPlaying)return;
      if(!this.latched)this.releaseNote({cancelPending});
    }
    releaseNote({preserveTap=false,cancelPending=false}={}){
      if(this.pathPlaying)this.stopPath();
      this.pointer=null;this.gesture=null;this.pathDrag=null;this.pathDragKind=null;this.pathDragStart=null;if(!preserveTap)this.lastTap=null;
      this.held=false;this.latched=false;this.arpeggiator?.stop();this.graph?.release(this.settings(),cancelPending);
      this.root.dataset.padPlaying="false";this.updateLatch();
    }
    crusherSettings(){
      return {bits:clamp(Number(this.crusherBits?.value)||8,2,16),
        reduction:clamp(Number(this.crusherRate?.value)||4,1,64),
        mix:clamp(Number(this.crusherMix?.value??100)/100,0,1)};
    }
    updateCrusher(){
      if(!this.crusherToggle)return;
      const s=this.crusherSettings(),ready=this.active&&!this.stopping&&Boolean(this.graph);
      this.crusherBitsValue.textContent=s.bits+" bit";
      const hz=this.context?.sampleRate;
      this.crusherRateValue.textContent="÷"+s.reduction+(hz?" · "+(hz/s.reduction/1000).toFixed(2)+" kHz":"");
      this.crusherMixValue.textContent=Math.round(s.mix*100)+"%";
      this.crusherToggle.disabled=!ready||this.crusherPending;
      this.crusherToggle.setAttribute("aria-pressed",String(this.crusherEnabled||this.projectCrusherRequested));
      this.crusherToggle.textContent=this.crusherPending?"Loading…":this.crusherEnabled?"Bypass":this.projectCrusherRequested?"Crusher queued":"Enable crusher";
      this.root.dataset.crusherActive=String(this.crusherEnabled&&ready);
      this.crusherStatus.textContent=this.crusherError||(!ready?(this.projectCrusherRequested?"Saved crusher will load when the Stridulator is enabled.":"Enable the Stridulator first."):this.crusherPending?"Preparing processor…":this.crusherEnabled?(this["loop-fx"].checked?"Crushing pad and processed loop output.":"Crushing pad output only."):"Bypassed");
      if(this.graph&&!this.crusherPending)this.graph.setCrusher(this.crusherEnabled&&ready,s);
    }
    async toggleCrusher(){
      if(!this.active||!this.graph||this.stopping||this.crusherPending)return;
      this.projectCrusherRequested=false;
      if(this.crusherEnabled){this.crusherEnabled=false;this.updateCrusher();return;}
      const graph=this.graph,token=this.generation;
      this.crusherPending=true;this.crusherError="";this.updateCrusher();
      try{
        const url=new URL("../assets/bitcrusher-worklet.js",this.env.location.href).href;
        const node=await graph.prepareCrusher(this.env,url,()=>{
          if(this.graph!==graph)return;
          this.crusherEnabled=false;this.crusherError="Processor error · dry output restored.";
          this.updateCrusher();
        });
        if(token!==this.generation||graph!==this.graph||!node)return;
        this.crusherEnabled=true;
      }catch(error){
        if(token===this.generation){this.crusherEnabled=false;this.crusherError=error.message||"Bitcrusher unavailable · dry output restored.";}
      }finally{
        if(token===this.generation){this.crusherPending=false;this.updateCrusher();}
      }
    }
    updateUI(){
      const mic=this.mode.value==="microphone",busy=Boolean(this.context)||this.starting||this.stopping;
      this.root.dataset.padMode=mic?"microphone":"synth";this.root.dataset.padActive=String(this.active);
      this.mode.disabled=busy;this.enable.disabled=Boolean(this.starting||this.active||this.stopping);this.enable.textContent=this.graph&&!this.active?"Enable sound":"Enable pad";
      this.stop.disabled=!busy||this.stopping;
      if(this.manualKeySelect)this.manualKeySelect.disabled=mic||this.stopping;
      this.follow.disabled=mic||this.stopping;this.follow.textContent=this.following?"Stop key detection":"Follow input key";
      this.key.textContent=mic?"Microphone FX":this.following?(this.keyValue?.name||"Estimating key…"):(this.manualKey?.name||"C major · free play");
      const recording=Boolean(this.recorder)||this.recordPreparing;
      const permission=!(mic&&!this.consent.checked);
      const tempo=this.tempoSettings(),fixed=tempo.enabled&&!tempo.snap;
      const plannedDuration=fixed?this.gridClock().bar*tempo.bars:0;
      const tooLong=plannedDuration>MAX_TAKE_SECONDS+1e-8;
      if(this.gridDuration){
        this.gridDuration.hidden=!fixed;
        this.gridDuration.textContent=fixed?"Take length: "+formatLoopTime(plannedDuration)+(tooLong?" · exceeds five-minute limit. Choose a shorter take.":""):"";
      }
      this.record.disabled=!this.active||recording||this.loopBusy||!permission||tooLong;
      this["record-stop"].disabled=!this.recorder||this.recordStopAt!==null;this["record-stop"].textContent=this.recordMode==="overdub"?"Cancel overdub":this.fixedRecording?"Cancel quantised take":"■ Stop recording";
      this.download.disabled=!this.blob||recording;
      if(this.importFile)this.importFile.disabled=recording||this.loopBusy||this.stopping;
      this.consent.disabled=!mic||recording;
      this["loop-play"].disabled=!this.active||!this.blob||this.loopBusy||recording;
      this["loop-play"].textContent=this.loopPlaying?"Ⅱ Pause":this.loopPaused?"▶ Resume":"▶ Play loop";
      this["loop-stop"].disabled=(!this.loopPlaying&&!this.loopPaused)||recording;
      if(this.loopRestart)this.loopRestart.disabled=!this.active||!this.blob||this.loopBusy||recording;
      if(this.loopFit)this.loopFit.disabled=!this.blob||this.loopBusy||recording;
      for(const control of [this.loopRate,this.loopReverse,this.loopSeek])if(control)control.disabled=!this.blob||this.loopBusy||recording;
      for(const control of [this.quantise,this.gridBpm,this.gridDivision,this.gridBars,this.alignOverdub,this.correctOverdub])if(control)control.disabled=recording;
      if(this.snapRecord)this.snapRecord.disabled=recording;
      if(this.recordBoundary)this.recordBoundary.disabled=recording||!this.snapRecord?.checked;
      this.overdub.disabled=!this.active||!this.blob||this.loopBusy||recording||!permission;
      this.undo.disabled=!this.previousBlob||recording||this.loopBusy;
      this["loop-only"].disabled=!this.loopPlaying||!this["loop-fx"].checked;
      this["loop-status"].textContent=this.blob?(this.loopPlaying?"Loop playing · ":this.loopPaused?"Paused · ":"Saved take · ")+formatTime(this.takeDuration):"No recorded take";
      this.root.dataset.loopPlaying=String(this.loopPlaying);
      for(const name of ["arp-bpm","arp-division","arp-direction","arp-octaves","arp-gate","arp-pattern","arp-steps"])if(this[name])this[name].disabled=mic||!this.arp.checked;
      if(this.snapNotes())this["arp-bpm"].disabled=true;
      this.arp.disabled=mic;this.updateLatch();this.updatePathControls();this.updateCrusher();this.updateTransport();this.syncGridAnimation();this.syncMetronome();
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
        const context=this.context=new C();this.gridOrigin=0;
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
      if(token===this.generation&&this.active&&this.projectCrusherRequested)await this.toggleCrusher();
    }
    async changeOutput(id){
      if(!this.graph||!this.audio.setSinkId)return;
      this.audio.muted=true;
      const token=this.generation;
      try{
        if(id===null)throw Error("Output disconnected");
        await this.audio.setSinkId(id);
        if(token===this.generation&&this.active)this.audio.muted=false;
      }catch{if(token===this.generation){this.active=false;this.crusherEnabled=false;this.releaseNote({cancelPending:true});this.status.textContent="Output unavailable. Choose an output, then enable sound.";this.updateUI();}}
    }
    async startFollow(){
      if(this.following||this.mode.value!=="synth"||this.stopping)return;
      this.following=true;this.keyValue=null;this.updateUI();
      const token=this.followToken=(this.followToken||0)+1;
      try{
        const session=await this.input.acquire(this);
        if(token!==this.followToken||!this.following)return;
        this.followSession=session;this.history=[];this.lastAnalysis=-Infinity;this.lastSignal=-Infinity;this.candidate=null;this.matches=0;
        this.freq=new Float32Array(session.analyser.frequencyBinCount);
        this.timeData=new Float32Array(session.analyser.fftSize);
        this.followLoop(timeNow(this.env));
      }catch(e){if(token===this.followToken){this.following=false;this.keyValue=this.manualKey;this.status.textContent=e.message||"Key detection could not start.";this.updateUI();this.apply();}}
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
      this.keyValue=this.manualKey;this.updateUI();this.apply();
    }
    inputEnded(){
      if(this.micHeld||this.mode.value==="microphone")this.shutdown(false);
      else this.stopFollow(false);
    }
    async getLoopBuffer(){
      const context=this.context,blob=this.blob;
      if(!context||!blob)throw Error("Record a take first.");
      if(this.loopBuffer?.context===context&&this.loopBuffer.blob===blob)return this.loopBuffer.buffer;
      const data=await blob.arrayBuffer();const buffer=await context.decodeAudioData(data);
      if(context!==this.context||blob!==this.blob)throw Error("Take changed before playback.");
      this.loopBuffer={context,blob,buffer};return buffer;
    }
    async playbackBuffer(){
      const buffer=await this.getLoopBuffer();
      if(!this.loopReversed)return buffer;
      if(!this.loopBuffer.reversed)this.loopBuffer.reversed=reverseAudioBuffer(this.context,buffer);
      return this.loopBuffer.reversed;
    }
    transportRate(){return clamp(Number(this.loopRate?.value)||1,.5,2);}
    updateNoteGrid(){
      if(!this.noteGrid)return;
      const tempo=this.tempoSettings(),division=tempo.division,perBeat=division/4;
      // A four-beat display with up to eight cells per beat. Only update
      // cell visibility when the user actually changes the subdivision.
      if(this.gridPaintedDivision!==division){
        this.gridPaintedDivision=division;
        this.noteGrid.style.setProperty("--steps-per-beat",perBeat);
        this.gridCells.forEach((cell,i)=>{cell.hidden=i%8>=perBeat;});
      }
      const now=this.context?.currentTime||0,clock=this.gridClock();
      const transport=this.loopPlaying?this.graph?.loopTransport:null;
      const ready=Boolean(this.active&&this.context&&this.context.state!=="suspended"&&this.context.state!=="closed");
      const waiting=ready&&Boolean(transport&&now<transport.when);
      const point=ready&&!waiting?gridPosition(now,clock,division):null;
      const cellIndex=point=>point?point.beat*8+point.step%perBeat:-1;
      const paintCell=(index,property,previous)=>{
        if(index===previous)return previous;
        if(this.gridCells[previous])this.gridCells[previous].dataset[property]="false";
        if(this.gridCells[index])this.gridCells[index].dataset[property]="true";
        return index;
      };
      this.gridActiveCell=paintCell(cellIndex(point),"active",this.gridActiveCell);
      const armed=this.recorder&&this.recordStart!==null&&now<this.recordStart;
      const stopping=this.recorder&&this.recordStopAt!==null;
      const target=ready?(stopping?this.recordStopAt:armed?this.recordStart:null):null;
      this.gridTargetCell=paintCell(cellIndex(target===null?null:gridPosition(target,clock,division)),"target",this.gridTargetCell);
      const text=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value;};
      text(this.gridSource,(transport?"Loop":"Session")+" · "+(Number.isFinite(clock.bpm)?Number(clock.bpm.toFixed(1)):tempo.bpm)+" BPM");
      text(this.gridPositionValue,point?"Beat "+(point.beat+1)+" · "+(point.step+1)+"/"+division:"Waiting");
      text(this.gridTargetValue,ready?(stopping?"Stop queued":armed?"Start queued":""):"");
      // The lower strip follows the full take or playback cycle. For an
      // open-ended recording it shows the elapsed bar and current bar phase.
      let fraction=0,totalBars=tempo.bars,bar=1,segments=totalBars,prefix="Bar";
      const takeStart=this.recorder&&(this.recordStart??(this.recorder.startFrame>0?this.recorder.startFrame/this.context.sampleRate:null));
      const actualTakeStart=typeof takeStart==="number"?takeStart:null;
      if(ready&&this.recorder&&actualTakeStart!==null&&(this.fixedRecording||this.recordMode==="overdub")){
        const duration=this.recorder.maxFrames/this.context.sampleRate;
        const elapsed=clamp(now-actualTakeStart,0,duration);
        totalBars=Math.max(1,Math.ceil(duration/clock.bar-1e-7));segments=Math.max(1,duration/clock.bar);
        bar=Math.min(totalBars,Math.floor(elapsed/clock.bar+1e-7)+1);
        fraction=duration>0?elapsed/duration:0;prefix="Take · bar";
      }else if(ready&&transport){
        const duration=transport.buffer.duration/transport.rate;
        const elapsed=(this.graph.loopPosition()||0)/transport.rate;
        totalBars=Math.max(1,Math.ceil(duration/clock.bar-1e-7));segments=Math.max(1,duration/clock.bar);
        bar=Math.min(totalBars,Math.floor(elapsed/clock.bar+1e-7)+1);
        fraction=duration>0?elapsed/duration:0;prefix="Loop · bar";
      }else if(ready&&this.recorder&&actualTakeStart!==null&&this.snapRecording){
        const elapsed=Math.max(0,now-actualTakeStart);
        bar=Math.floor(elapsed/clock.bar+1e-7)+1;
        totalBars=null;segments=1;fraction=mod(elapsed,clock.bar)/clock.bar;prefix="Take · bar";
      }else if(point){
        const elapsed=mod(now-clock.origin,clock.bar*totalBars);
        bar=Math.min(totalBars,Math.floor(elapsed/clock.bar+1e-7)+1);
        fraction=elapsed/(clock.bar*totalBars);
      }
      text(this.gridBarValue,prefix+" "+bar+(totalBars===null?"":" / "+totalBars));
      if(this.gridProgress){
        // Keep very long phrases legible: group neighbouring bars into
        // evenly spaced tick groups rather than drawing 128 tiny ticks.
        const ticks=segments/Math.max(1,Math.ceil(segments/32));
        if(this.gridPaintedTicks!==ticks){this.gridPaintedTicks=ticks;this.gridProgress.style.setProperty("--grid-segments",ticks);}
      }
      if(this.gridFill)this.gridFill.style.transform="scaleX("+clamp(fraction,0,1).toFixed(5)+")";
    }
    syncGridAnimation(){
      if(!this.noteGrid)return;
      if(!this.active||!this.context){
        if(this.noteGridFrame!==null)this.env.cancelAnimationFrame(this.noteGridFrame);
        this.noteGridFrame=null;return;
      }
      if(this.noteGridFrame!==null)return;
      const tick=()=>{
        this.noteGridFrame=null;
        if(!this.active||!this.context)return;
        this.updateNoteGrid();
        this.noteGridFrame=this.env.requestAnimationFrame(tick);
      };
      this.noteGridFrame=this.env.requestAnimationFrame(tick);
    }
    updateTransport(){
      const rate=this.transportRate(),duration=this.takeDuration||0;
      const position=this.loopPlaying?this.graph?.loopPosition()||0:this.loopOffset||0;
      if(this.loopSeek&&!this.scrubbing)this.loopSeek.value=duration>0?Math.round(clamp(position/duration,0,1)*1000):0;
      if(this.loopPositionValue)this.loopPositionValue.textContent=formatLoopTime(position/rate)+" / "+formatLoopTime(duration/rate);
      if(this.loopRateValue)this.loopRateValue.textContent=rate.toFixed(2)+"×";
      const now=this.context?.currentTime||0;
      if(this.recorder&&this.snapRecording){
        this["record-stop"].textContent=this.recordStopAt!==null?"Stopping on grid…":this.recordStart===null||this.recordStart>now?"Cancel armed recording":"■ Stop on grid";
      }
      if(this.recordPhase){
        const phase=(this.recordPreparing||(this.recorder&&this.snapRecording&&this.recordStart===null))?"Preparing recording…":this.recorder
          ?this.recordStart>now?"Armed · starts in "+(this.recordStart-now).toFixed(1)+" s"
            :this.recordStopAt!==null?"Stopping in "+Math.max(0,this.recordStopAt-now).toFixed(1)+" s"
            :this.recordMode==="overdub"?"Overdubbing one cycle":this.fixedRecording?"Recording whole bars":this.snapRecording?"Recording · grid stop":"Recording"
          :"";
        if(this.recordPhase.textContent!==phase)this.recordPhase.textContent=phase;
        this.recordPhase.hidden=!phase;
      }
      if(this.loopTempoValue){
        const s=this.tempoSettings();
        this.loopTempoValue.textContent=duration>0?((this.takeBeats||s.bars*4)*60*rate/duration).toFixed(1)+" BPM":"— BPM";
      }
      this.updateNoteGrid();
    }
    startTransportTimer(){
      if(this.transportTimer===null)this.transportTimer=this.env.setInterval(()=>this.updateTransport(),80);
    }
    stopTransportTimer(){
      if(this.transportTimer!==null)this.env.clearInterval(this.transportTimer);
      this.transportTimer=null;
    }
    beginLoop(buffer,when,{offset=this.loopOffset,rate=this.transportRate()}={}){
      this.graph.playLoop(buffer,when,{offset,rate});this.loopPlaying=true;this.loopPaused=false;
      this.startTransportTimer();this.refreshPerformanceMode();this.apply();this.updateUI();
    }
    async playLoop(){
      if(!this.active||!this.blob||this.loopBusy||this.recorder||this.recordPreparing)return;
      const token=this.generation;this.loopBusy=true;this.updateUI();
      try{const buffer=await this.playbackBuffer();if(token!==this.generation||!this.active)return;this.beginLoop(buffer);this.status.textContent="Playing the saved take on a loop.";}
      catch(e){if(token===this.generation)this.status.textContent=e.message||"Loop playback could not start.";}
      finally{if(token===this.generation){this.loopBusy=false;this.updateUI();}}
    }
    pauseLoop(){
      if(!this.loopPlaying||this.recorder||this.recordPreparing)return;
      this.loopOffset=this.graph?.loopPosition()||0;
      if(this.loopOnly())this.releaseNote({cancelPending:true});
      this.graph?.stopLoop();this.loopPlaying=false;this.loopPaused=true;this.stopTransportTimer();
      this["loop-only"].checked=false;this.apply();this.updateUI();this.status.textContent="Loop paused.";
    }
    stopLoop(){
      if(this.loopOnly())this.releaseNote({cancelPending:true});
      this.graph?.stopLoop();this.loopPlaying=false;this.loopPaused=false;this.loopOffset=0;this.stopTransportTimer();this["loop-only"].checked=false;
      this.apply();this.updateUI();
    }
    async restartLoop(){
      if(!this.active||this.recorder||this.recordPreparing||this.loopBusy||!this.blob)return;
      this.loopOffset=0;
      if(this.loopPlaying&&this.graph.loopTransport){
        this.beginLoop(this.graph.loopTransport.buffer,undefined,{offset:0});
      }else await this.playLoop();
    }
    changeLoopRate(){
      if(this.recorder||this.recordPreparing)return;
      const rate=this.transportRate();
      if(this.loopPlaying)this.graph?.setLoopRate(rate);
      if(this.held&&this.snapNotes()&&this.arp.checked)this.refreshPerformanceMode();
      this.updateTransport();this.syncMetronome();
    }
    async changeLoopDirection(){
      if(this.recorder||this.recordPreparing||this.loopBusy)return;
      this.loopReversed=Boolean(this.loopReverse?.checked);
      const old=this.loopPlaying?this.graph?.loopPosition()||0:this.loopOffset;
      this.loopOffset=this.takeDuration>0?mod(this.takeDuration-old,this.takeDuration):0;
      if(this.loopPlaying){
        await this.playLoop();
        if(this.graph?.loopTransport?.buffer!==(this.loopReversed?this.loopBuffer?.reversed:this.loopBuffer?.buffer)){
          this.loopReversed=!this.loopReversed;if(this.loopReverse)this.loopReverse.checked=this.loopReversed;
          this.loopOffset=old;
        }
      }else this.updateTransport();
    }
    seekLoop(){
      if(!this.blob||this.recorder||this.recordPreparing||this.loopBusy)return;
      this.scrubbing=false;
      this.loopOffset=(this.takeDuration||0)*clamp(Number(this.loopSeek?.value)||0,0,999)/1000;
      if(this.loopPlaying&&this.graph.loopTransport)this.beginLoop(this.graph.loopTransport.buffer,undefined,{offset:this.loopOffset});
      else {this.loopPaused=this.loopOffset>0;this.updateUI();}
    }
    fitLoopToGrid(){
      if(!this.loopRate||!this.blob||this.recorder||this.recordPreparing)return;
      const s=this.tempoSettings(),target=this.takeBeats?this.takeBeats*60/s.bpm:barLength(s.bpm,s.bars);
      const required=this.takeDuration/target;
      if(required<.5||required>2){this.status.textContent=this.takeBeats?"Choose a BPM within the 0.5–2× speed range.":"Choose a different number of bars or BPM for the 0.5–2× speed range.";return;}
      this.loopRate.value=required;
      this.changeLoopRate();this.status.textContent="Loop fitted to the tempo grid (playback speed and pitch change).";
    }
    resetTransportSettings(){
      this.loopReversed=false;if(this.loopReverse)this.loopReverse.checked=false;
      if(this.loopRate)this.loopRate.value=1;
      this.loopOffset=0;this.loopPaused=false;this.updateTransport();
    }
    async importTake(file){
      if(this.recorder||this.recordPreparing||this.loopBusy||this.stopping){if(this.importStatus)this.importStatus.textContent="Wait for the current loop operation or recording to finish before importing "+file.name+".";return;}
      const token=++this.importEpoch;this.loopBusy=true;this.updateUI();
      const report=message=>{this.status.textContent=message;if(this.importStatus)this.importStatus.textContent=message;};
      report("Decoding "+file.name+" locally…");
      try{
        const buffer=await decodeLocalAudio(file,this.env);if(token!==this.importEpoch)return;const blob=decodedWav(buffer);
        this.stopLoop();this.previousBlob=this.blob;this.previousDuration=this.takeDuration;this.previousBeats=this.takeBeats;
        this.blob=blob;this.takeDuration=buffer.duration;this.takeBeats=null;this.loopBuffer=null;this.resetTransportSettings();
        this.timer.textContent=formatTime(this.takeDuration);report("Imported "+file.name+" · "+formatTime(this.takeDuration)+". "+(this.active?"Play loop to listen.":"Enable the pad, then Play loop to listen."));
      }catch(error){if(token===this.importEpoch)report("Could not import "+file.name+" · "+(error.message||"Unknown decoding error.")+(this.blob?" Previous take retained.":" No take was loaded."));}
      finally{if(token===this.importEpoch){this.loopBusy=false;this.updateUI();}}
    }
    undoTake(){
      if(!this.previousBlob||this.recorder||this.recordPreparing||this.loopBusy)return;
      this.stopLoop();this.blob=this.previousBlob;this.takeDuration=this.previousDuration;this.takeBeats=this.previousBeats;
      this.previousBlob=null;this.previousDuration=0;this.previousBeats=null;this.loopBuffer=null;this.resetTransportSettings();
      this.timer.textContent=formatTime(this.takeDuration);this.status.textContent="Previous take restored.";this.updateUI();
    }
    async startRecording(mode="manual"){
      if(!this.active||this.recorder||this.recordPreparing||this.loopBusy||(this.mode.value==="microphone"&&!this.consent.checked))return;
      if(mode==="overdub"&&!this.blob)return;
      const token=this.generation,settings=this.tempoSettings();
      const snap=mode==="manual"&&settings.snap,fixed=mode==="manual"&&settings.enabled&&!snap;
      this.recordPreparing=true;this.recordMode=mode;this.snapRecording=snap;this.fixedRecording=fixed;this.recordStart=null;this.recordStopAt=null;this.recordGrid=null;this.timer.textContent="00:00";
      this.updateUI();this.status.textContent=mode==="overdub"?"Preparing one-loop overdub…":"Preparing WAV recorder…";
      let recorder;
      try{
        const buffer=mode==="overdub"?await this.playbackBuffer():null;
        if(token!==this.generation||!this.active)return;
        const c=this.context,rate=this.transportRate();
        const duration=buffer?buffer.length/(buffer.sampleRate||c.sampleRate)/rate:fixed?this.gridClock().bar*settings.bars:0;
        // decodeAudioData normally resamples to the current context. Some
        // implementations/mock buffers expose duration, so support either.
        const cycle=buffer?(buffer.duration||buffer.length/(buffer.sampleRate||c.sampleRate))/rate:duration;
        if(cycle>MAX_TAKE_SECONDS+1e-8)throw Error(buffer?"This loop exceeds five minutes at the selected playback speed. Increase speed to overdub.":"The selected bar count exceeds the five-minute recording limit at this tempo. Choose a shorter take.");
        recorder=this.recorder=new Recorder(this.graph,this.env,new URL("../assets/kaoss-recorder-worklet.js",this.env.location.href));
        this.recordPreparing=false;this.updateUI();
        const autoAlign=Boolean(buffer&&settings.align&&this.loopPlaying&&this.graph.loopTransport?.buffer===buffer);
        let plannedClock;
        const options=buffer?{
          frames:Math.max(1,Math.round(cycle*c.sampleRate)),
          startAt:earliest=>autoAlign?this.graph.nextLoopBoundary(earliest):earliest,
          schedule:when=>{
            this.recordStart=when;
            // An already playing loop continues without restarting.
            if(!autoAlign)this.beginLoop(buffer,when,{offset:0,rate});
            else if(this.held&&this.arp.checked&&this.snapNotes())this.refreshPerformanceMode();
          }
        }:snap?{
          lead:.03,
          startAt:earliest=>{
            plannedClock=this.recordClock();
            if(plannedClock.step>MAX_TAKE_SECONDS)throw Error("Choose a shorter recording boundary for the five-minute take limit.");
            return gridTime(earliest,plannedClock.origin,plannedClock.step);
          },
          // Keep the five-minute safety limit on a grid boundary too.
          frames:()=>Math.floor(Math.floor(MAX_TAKE_SECONDS/plannedClock.step)*plannedClock.step*c.sampleRate),
          schedule:when=>{
            this.recordStart=when;
            this.recordGrid={origin:when,step:plannedClock.step,beat:plannedClock.beat};
            if(!this.loopPlaying)this.gridOrigin=when;
            this.syncMetronome();
          }
        }:fixed?{
          frames:Math.max(1,Math.round(duration*c.sampleRate)),
          startAt:earliest=>{const clock=this.gridClock();return gridTime(earliest,clock.origin,clock.step);},
          schedule:when=>{this.recordStart=when;if(!this.loopPlaying)this.gridOrigin=when;this.syncMetronome();}
        }:{};
        let first=true;
        const started=await recorder.start(seconds=>{
          this.timer.textContent=formatTime(seconds);
          if(first){
            first=false;
            if(this.recordStopAt!==null)return;
            this.status.textContent=buffer?"Overdubbing one full loop · play or apply effects.":snap?"Recording on grid · press Stop to finish on a boundary.":fixed?"Recording "+settings.bars+" bar"+(settings.bars===1?"":"s")+" · quantised length.":"Recording pad output and any playing loop.";
          }
        },()=>this.stopRecording(true),options);
        if(started&&this.recorder===recorder)this.startTransportTimer();
        if(started&&this.recorder===recorder&&first){
          this.status.textContent=buffer?(autoAlign?"Overdub armed · waiting for next loop boundary.":"Overdub armed · starting from loop beginning."):(snap||fixed)?"Recording armed · starts on next grid point.":"Recording pad output and any playing loop.";
        }
      }catch(e){
        if(token===this.generation){
          if(recorder&&this.recorder===recorder){await recorder.stop();this.recorder=null;}
          this.recordMode=null;this.fixedRecording=false;this.snapRecording=false;this.recordStart=null;this.recordGrid=null;this.recordStopAt=null;this.status.textContent=e.message||"Recording could not start.";this.timer.textContent=formatTime(this.takeDuration);
        }
      }finally{if(token===this.generation){this.recordPreparing=false;this.updateUI();}}
    }
    requestRecordStop(){
      if(!this.recorder||this.recordingStop||this.recordStopAt!==null)return;
      if(!this.snapRecording)return this.stopRecording(this.recordMode!=="overdub"&&!this.fixedRecording);
      const now=this.context.currentTime;
      if(!this.recordGrid||this.recordStart===null||now<this.recordStart)return this.stopRecording(false);
      const {origin,step}=this.recordGrid;
      // Stop at the next grid point, at least one complete interval from
      // the start. The worklet can finish inside an audio render quantum.
      const when=gridTime(Math.max(now+1/this.context.sampleRate,origin+step),origin,step);
      this.recordStopAt=this.recorder.stopAt(when);
      if(this.recordStopAt!==null){
        this.status.textContent="Stop armed · waiting for next grid point.";
        this.updateUI();
      }
    }
    async stopRecording(commit=true){
      const r=this.recorder;if(!r)return;
      if(this.recordingStop)return this.recordingStop;
      this.recordingStop=(async()=>{
        try{
          const next=await r.stop();
          if(next&&commit){
            // An interrupted or empty recording does not destroy the previous take.
            this.stopLoop();
            this.previousBlob=this.blob;this.previousDuration=this.takeDuration;this.previousBeats=this.takeBeats;
            this.blob=next;this.takeDuration=r.frames/r.graph.context.sampleRate;
            // Variable-length snapped takes retain their actual beat count so
            // playback and later overdubs do not reinterpret them as whole bars.
            this.takeBeats=this.snapRecording&&this.recordGrid?Math.round(this.takeDuration/this.recordGrid.beat*8)/8:this.recordMode==="overdub"?this.previousBeats:null;
            this.loopBuffer=null;this.resetTransportSettings();
            this.status.textContent="New take ready. Play loop, overdub or download (WAV).";
          }else{
            if(this.recordMode==="overdub")this.stopLoop();
            this.status.textContent=commit?"No new audio recorded. Previous take retained.":"Recording cancelled. Previous take retained.";
          }
        }catch(e){
          this.status.textContent=(e.message||"Recording could not be saved.")+" Previous take retained.";
        }finally{
          this.recorder=null;this.recordMode=null;this.fixedRecording=false;this.snapRecording=false;this.recordStart=null;this.recordGrid=null;this.recordStopAt=null;this.recordingStop=null;this.timer.textContent=formatTime(this.takeDuration);if(!this.loopPlaying)this.stopTransportTimer();if(this.held&&this.arp.checked)this.refreshPerformanceMode();this.updateUI();
        }
      })();
      return this.recordingStop;
    }
    save(){
      if(!this.blob)return;const url=this.env.URL.createObjectURL(this.blob);
      const a=this.env.document.createElement("a");a.href=url;a.download="heketrocera-session-"+new Date().toISOString().replace(/[:.]/g,"-")+".wav";a.click();
      this.env.setTimeout(()=>this.env.URL.revokeObjectURL(url),1000);
    }
    async shutdown(release=true){
      if(this.stopping)return;
      this.stopping=true;++this.generation;this.active=false;this.starting=false;this.crusherEnabled=false;this.crusherPending=false;this.crusherError="";this.audio.muted=true;this.releaseNote({cancelPending:true});this.updateUI();
      this.stopFollow(release&&!this.micHeld);if(release)this.input.release(this);this.micHeld=false;
      await this.stopRecording(this.recordMode!=="overdub"&&!this.fixedRecording&&!this.snapRecording);
      if(this.loopBusy&&this.importStatus?.textContent.startsWith("Decoding "))this.importStatus.textContent="Import cancelled because the pad was stopped.";
      this.importEpoch++;this.recordPreparing=false;this.recordMode=null;this.fixedRecording=false;this.snapRecording=false;this.recordStart=null;this.recordGrid=null;this.recordStopAt=null;this.loopBusy=false;this.stopLoop();this.loopBuffer=null;this.arpeggiator=null;
      if(this.graph)this.scope?.clearPad?.(this.graph.analyser);
      this.audio.pause();this.audio.srcObject=null;
      this.graph?.dispose();this.graph=null;
      if(this.context&&this.context.state!=="closed")await this.context.close().catch(()=>{});
      this.context=null;this.stopping=false;this.status.textContent=this.blob?"Pad off · session ready to download.":"Pad off";this.updateUI();
    }
  }
  const timeNow=env=>env.performance.now();
  const formatLoopTime=seconds=>seconds<60?Math.max(0,seconds).toFixed(2)+" s":formatTime(seconds);
  const formatTime=seconds=>String(Math.floor(seconds/60)).padStart(2,"0")+":"+String(Math.floor(seconds%60)).padStart(2,"0");
  return {Pad,PadGraph,Recorder,Arpeggiator,Metronome,envelopeBlend,pinkNoise,fmParameters,adsrCurve,pathHandle,pathSegment,pathSegmentCommand,pathPosition,arpNote,arpInterval,padNote,manualKey,cutoff,encodeWav,decodeLocalAudio,decodedWav,tempoGrid,barLength,gridTime,gridPosition,loopPosition,loopBoundary,reverseAudioBuffer};
});
