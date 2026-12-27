/* Synaesthetic Cabinet: shared clock, validated project settings and bounded cross-modulation.
   Both directions use measurements from the previous visual frame; no raw pixel
   values ever enter an audio-rate signal path. */
(function(root,factory){
  const api=factory(typeof module==="object"&&module.exports?require("./kaoss-pad.js"):root.AudioToysPad,typeof module==="object"&&module.exports?require("./image-toys-engine.js"):root.ImageToysEngine);
  if(typeof module==="object"&&module.exports)module.exports=api;else root.SignalToysEngine=api;
})(typeof window==="object"?window:globalThis,function(Pad,Image){
  "use strict";
  const clamp=(v,min=0,max=1)=>Math.min(max,Math.max(min,v)),mod=(v,n=1)=>((v%n)+n)%n;
  const choices=(initial,options)=>({initial,options}),num=(initial,min,max,step)=>({initial,min,max,step}),bool=initial=>({initial,boolean:true}),color=initial=>({initial,color:true});
  const shapes=["sine","triangle","square","saw","flat"];
  const sources=["julia","mandelbrot","sierpinski","carpet","hexagonal","truchet",...Image.TUNNEL_SOURCES,"interference","radial","spiral","stripes","grid","checker","noise","grain","solid","text","image"];
  // Keep the original A recursion-depth key for saved version-one projects.
  const parameterKey=(channel,key)=>channel==="B"?key+"B":["triangleDepth","carpetDepth"].includes(key)?"depth":key;
  // Intrinsic source motion is independent of rotation, zoom and distortion.
  const MOTION_SOURCES=sources.filter(source=>!["julia","solid","text","image",...Image.TUNNEL_SOURCES].includes(source));
  const parameterDefs=[...Image.SOURCE_PARAMETER_DEFS,
    ["juliaOrbit","Seed orbit radius",0,.6,"",.01,.18,["julia"]],
    ["juliaCycles","Seed orbits per loop",1,8,"",1,1,["julia"]],
    ["sourceMotion","Motion amount",0,100,"%",1,65,MOTION_SOURCES],
    ["sourceMotionCycles","Motion cycles per loop",1,8,"",1,1,MOTION_SOURCES],
    ["tunnelSpeed","Travel speed multiplier",0,12,"×",.05,1,Image.TUNNEL_SOURCES]
  ];
  const sourceFields=Object.fromEntries(parameterDefs.flatMap(([key,,min,max,,step,initial])=>["A","B"].map(channel=>[parameterKey(channel,key),num(initial,min,max,step)])));
  const sourceParameterKeys=(channel,source)=>parameterDefs.filter(def=>def[7].includes(source)).map(([key])=>parameterKey(channel,key));
  const procedural=source=>!["solid","text","image"].includes(source);
  const schema={
    recordMode:choices("continuous",["continuous","linked","pingpong"]),bpm:num(100,40,240,1),bars:num(2,1,8,1),division:choices("8",["4","8","16","32"]),arp:bool(true),steps:num(8,1,16,1),octaves:num(2,1,4,1),direction:choices("updown",["up","down","updown"]),pattern:choices("triad",["triad","scale","fifths","octaves"]),gate:num(72,15,100,1),
    mode:choices("pad",["pad","graph"]),motion:choices("trace",["trace","step"]),x:num(.38,0,1,.01),y:num(.55,0,1,.01),
    shapeA:choices("sine",shapes),shapeB:choices("triangle",shapes),rateA:num(1,.125,4,.125),rateB:num(.5,.125,4,.125),blend:num(.35,0,1,.01),smooth:num(.72,0,.95,.01),
    wave:choices("fm",["sine","triangle","square","sawtooth","fm","noise","pink-noise"]),key:choices("0:minor",Array.from({length:12},(_,i)=>["major","minor"].map(m=>i+":"+m)).flat()),octave:num(3,2,5,1),pitch:num(.35,0,1,.01),volume:num(.22,0,.4,.01),filter:choices("lowpass",["lowpass","highpass"]),cutoff:num(.6,0,1,.01),resonance:num(.7,.1,9,.1),
    fmWave:choices("sine",["sine","triangle","square","sawtooth"]),fmRatio:num(2,.25,8,.05),fmIndex:num(2,0,8,.05),fmHigh:num(20,20,2000,10),fmLow:num(16000,100,18000,100),fmTrimDb:num(6,-12,12,1),
    attack:num(.025,.005,1,.005),decay:num(.12,.005,1,.005),sustain:num(.7,0,1,.01),release:num(.15,.02,1,.01),pitchAmount:num(0,-24,24,1),pitchDecay:num(.15,.005,2,.005),effect:choices("none",["none","delay","chorus","flanger"]),wet:num(.25,0,.85,.01),feedback:num(.32,0,.65,.01),crusherEnabled:bool(false),crusherBits:num(8,2,16,1),crusherReduction:num(4,1,64,1),crusherMix:num(1,0,1,.01),
    sourceA:choices("julia",sources),sourceB:choices("radial",sources),layerB:bool(false),blendA:choices("normal",Image.BLEND_MODES.map(([key])=>key)),opacityA:num(.75,0,1,.01),blendB:choices("screen",Image.BLEND_MODES.map(([key])=>key)),opacity:num(.35,0,1,.01),frequency:num(5,1,24,.1),frequencyB:num(8,1,24,.1),angle:num(0,0,360,1),angleB:num(0,0,360,1),distortion:num(22,0,100,1),distortionB:num(12,0,100,1),...sourceFields,power:num(2,2,5,1),iterations:num(24,4,40,1),juliaReal:num(-.745,-1.5,1.5,.001),juliaImag:num(.14,-1.5,1.5,.001),mandelX:num(-.65,-2,1,.01),mandelY:num(0,-1.5,1,.01),depth:num(4,0,6,1),low:color("#100D14"),high:color("#F4D997"),lowB:color("#110E23"),highB:color("#83B2C5"),rgb:num(0,0,100,1),pixel:num(1,1,16,1),pixelBits:num(8,1,8,1),text:{initial:"Chrysalis",text:true},textAmount:num(45,0,100,1),textMode:choices("wave",["wave","rotate","scale","typewriter","scatter"]),resolution:choices("320x240",["320x240","480x270","480x480","640x360"])
  };
  const SOURCE_LABELS={x:"XY · X",y:"XY · Y",lfoA:"Envelope A",lfoB:"Envelope B",lfo:"Envelope blend",step:"Arpeggiator step",gate:"Arpeggiator gate",beat:"Beat phase",rms:"Audio · level",bass:"Audio · bass",mid:"Audio · midrange",treble:"Audio · treble",note:"Audio · generated pitch",brightness:"Image · brightness",hue:"Image · hue",contrast:"Image · contrast"};
  const parameterTargets=Object.fromEntries(parameterDefs.flatMap(([key,label])=>["A","B"].map(channel=>[parameterKey(channel,key),"Image · "+channel+" "+label.toLowerCase()])));
  const soundTargets={pitch:"Sound · pitch",cutoff:"Sound · filter cutoff",volume:"Sound · volume",fmIndex:"Sound · FM index",fmRatio:"Sound · FM ratio",wet:"Sound · FX mix",resonance:"Sound · resonance"},crusherTargets={crusherBits:"Sound · crusher bit depth",crusherReduction:"Sound · crusher sample-rate divisor",crusherMix:"Sound · crusher wet mix"};
  const TARGET_LABELS={...soundTargets,...crusherTargets,...parameterTargets,frequency:"Image · A spatial frequency / zoom",distortion:"Image · A distortion",angle:"Image · A rotation",frequencyB:"Image · B spatial frequency / zoom",angleB:"Image · B rotation",distortionB:"Image · B distortion",opacityA:"Image · A opacity",opacity:"Image · B opacity",hue:"Image · A highlight hue",rgb:"Image · RGB split",pixel:"Image · pixel size",pixelBits:"Image · bit depth",textAmount:"Image · text motion"};
  function targetGroups(v){
    const channel=(id,source)=>{
      const suffix=id==="A"?"":"B",keys=procedural(source)?["frequency","distortion","angle"].map(key=>key+suffix):[];
      keys.push(...sourceParameterKeys(id,source));
      if(v.layerB)keys.push(id==="A"?"opacityA":"opacity");
      if(id==="A"&&(procedural(source)||source==="solid"))keys.push("hue");
      return ["Channel "+id,keys];
    };
    return [["Sound",[...Object.keys(soundTargets),...(v.crusherEnabled?Object.keys(crusherTargets):[])]],channel("A",v.sourceA),...(v.layerB?[channel("B",v.sourceB)]:[]),["Visual effects",["rgb","pixel","pixelBits"]],...(v.sourceA==="text"||(v.layerB&&v.sourceB==="text")?[["Typography",["textAmount"]]]:[])].filter(([,keys])=>keys.length);
  }
  const activeTargets=v=>new Set(targetGroups(v).flatMap(([,keys])=>keys));
  const route=(source,target,lo=0,hi=1,depth=1)=>({source,target,lo,hi,depth,enabled:true});
  function defaults(){return {values:Object.fromEntries(Object.entries(schema).map(([k,d])=>[k,d.initial])),points:[{x:.18,y:.3},{x:.71,y:.3,handle:{x:.15,y:.1}},{x:.67,y:.76},{x:.24,y:.7}],routes:[route("x","pitch",.18,.62),route("y","cutoff",.25,.85),route("x","juliaReal",.19,.43,.8),route("y","juliaImag",.42,.65,.8),{...route("lfo","frequency",.08,.35,.7),enabled:false},route("lfo","volume",.2,.8,.45),route("brightness","fmIndex",.05,.55,.6),route("rms","rgb",0,.4,.65),{...route("step","angle",0,.55,.8),enabled:false}]};}
  function field(key,value){
    const d=schema[key];if(!d)return undefined;
    if(d.options)return d.options.includes(value)?value:d.initial;
    if(d.boolean)return typeof value==="boolean"?value:d.initial;
    if(d.color)return typeof value==="string"&&/^#[0-9a-f]{6}$/i.test(value)?value:d.initial;
    if(d.text)return typeof value==="string"?value.slice(0,120):d.initial;
    if(typeof value!=="number"||!Number.isFinite(value))return d.initial;
    return d.step===1?Math.round(clamp(value,d.min,d.max)):clamp(value,d.min,d.max);
  }
  const finite=(v,fallback=0)=>typeof v==="number"&&Number.isFinite(v)?v:fallback;
  function validate(input){
    if(!input||input.format!=="heketrocera-signal-toys"||input.version!==1||!input.values||typeof input.values!=="object"||Array.isArray(input.values))throw Error("Not a supported Synaesthetic Cabinet project.");
    const base=defaults(),values=Object.fromEntries(Object.keys(schema).map(k=>[k,field(k,input.values[k])]));
    const points=Array.isArray(input.points)?input.points.slice(0,32).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)).map(p=>({x:clamp(p.x),y:clamp(p.y),...(p.handle&&Number.isFinite(p.handle.x)&&Number.isFinite(p.handle.y)?{handle:{x:clamp(p.handle.x,-1,1),y:clamp(p.handle.y,-1,1)}}:{})})):base.points;
    const routes=Array.isArray(input.routes)?input.routes.slice(0,16).filter(r=>r&&Object.hasOwn(SOURCE_LABELS,r.source)&&Object.hasOwn(TARGET_LABELS,r.target)).map(r=>({source:r.source,target:r.target,lo:clamp(finite(r.lo)),hi:clamp(finite(r.hi,1)),depth:clamp(finite(r.depth,1)),enabled:r.enabled!==false})):base.routes;
    return {values,points,routes};
  }
  const project=state=>({format:"heketrocera-signal-toys",version:1,values:{...state.values},points:state.points,routes:state.routes});
  function timing(v,beats){const subdiv=4/Number(v.division),index=Math.floor(Math.max(0,beats)/subdiv+1e-8),step=mod(index,v.steps);
    return {phase:mod(beats,v.bars*4)/(v.bars*4),index,step,stepValue:v.steps>1?step/(v.steps-1):0,gate:mod(beats,subdiv)/subdiv<v.gate/100?1:0,beat:mod(beats)};
  }
  function recordPlan(v){
    const mode=field("recordMode",v.recordMode),loopBeats=v.bars*4,totalBeats=mode==="continuous"?null:loopBeats*(mode==="pingpong"?2:1);
    return {mode,loopBeats,totalBeats,limitMs:totalBeats===null?120000:totalBeats*60000/v.bpm};
  }
  function recordPosition(beat,plan){
    if(plan?.mode!=="pingpong")return beat;
    const t=clamp(beat,0,plan.totalBeats);return t<=plan.loopBeats?t:plan.totalBeats-t;
  }
  function recordNoteIndex(index,division,plan){
    if(plan?.mode!=="pingpong")return index;
    const count=plan.loopBeats*Number(division)/4;
    return index<count?index:Math.max(0,2*count-1-index);
  }
  function recordTiming(v,beats,plan){
    const t=timing(v,beats);if(plan?.mode!=="pingpong")return t;
    const logical=timing(v,recordPosition(beats,plan)),step=mod(recordNoteIndex(t.index,v.division,plan),v.steps);
    return {...t,phase:logical.phase,beat:logical.beat,step,stepValue:v.steps>1?step/(v.steps-1):0};
  }
  function signals(state,beats,measurements={},plan){
    const v=state.values,t=recordTiming(v,beats,plan),p=v.mode==="graph"?Pad.pathPosition(state.points,t.phase,v.motion)||v:v;
    const logical=recordPosition(beats,plan),a=(Image.wave(v.shapeA,logical*v.rateA)+1)/2,b=(Image.wave(v.shapeB,logical*v.rateB)+1)/2;
    return {...measurements,x:p.x,y:p.y,lfoA:a,lfoB:b,lfo:a*(1-v.blend)+b*v.blend,step:v.arp?t.stepValue:undefined,gate:v.arp?t.gate:undefined,beat:t.beat};
  }
  function routed(state,inputs){
    const values={...state.values},swatch=Image.hexToHsl(values.high),available=activeTargets(values);
    for(const r of state.routes){
      if(!r.enabled||!Number.isFinite(inputs[r.source])||!available.has(r.target))continue;
      const m=r.lo+(r.hi-r.lo)*clamp(inputs[r.source]);
      if(r.target==="hue"){swatch.hue=mod(swatch.hue*(1-r.depth)+m*360*r.depth,360);continue;}
      const d=schema[r.target],target=d.min+m*(d.max-d.min);
      values[r.target]=field(r.target,values[r.target]*(1-r.depth)+target*r.depth);
    }
    values.high=Image.hslToHex(swatch);return values;
  }
  // Keep travel phase continuous when the speed, direction, tempo,
  // loop length or routed signal changes. This is transport-only state.
  function tunnelClock(){return {beat:0,phase:{a:0,b:0},rate:{a:0,b:0}};}
  function advanceTunnelClock(clock,v,beat,plan){
    const now=Math.max(0,finite(beat)),delta=plan?.mode==="pingpong"?recordPosition(now,plan)-recordPosition(clock.beat,plan):Math.max(0,now-clock.beat);
    for(const id of ["A","B"]){
      const k=id.toLowerCase(),suffix=id==="A"?"":"B",active=Image.TUNNEL_SOURCES.includes(v["source"+id])&&(id==="A"||v.layerB);
      clock.phase[k]=mod(clock.phase[k]+delta*clock.rate[k]);
      clock.rate[k]=active?field("tunnelTravel"+suffix,v["tunnelTravel"+suffix])*field("tunnelSpeed"+suffix,v["tunnelSpeed"+suffix])/(field("bars",v.bars)*4):0;
    }
    clock.beat=now;return {...clock.phase};
  }
  function visualState(v,hasUpload,phase=0,tunnelPhases){
    const s=Image.defaults();s.layerOrder=v.layerB?["a","b"]:["a"];
    Object.assign(s.a,{source:v.sourceA==="image"&&!hasUpload?"solid":v.sourceA,frequency:v.frequency,distortion:v.distortion,angle:v.angle,cycles:Image.TUNNEL_SOURCES.includes(v.sourceA)?1:0,opacity:v.layerB?v.opacityA*100:100,blendMode:v.layerB?v.blendA:"normal",low:v.low,high:v.high});
    Object.assign(s.b,{source:v.sourceB==="image"&&!hasUpload?"solid":v.sourceB,frequency:v.frequencyB,distortion:v.distortionB,angle:v.angleB,cycles:Image.TUNNEL_SOURCES.includes(v.sourceB)?1:0,opacity:v.opacity*100,blendMode:v.blendB,low:v.lowB,high:v.highB});
    for(const [key] of Image.SOURCE_PARAMETER_DEFS)for(const id of ["A","B"]){const k=parameterKey(id,key);s[id.toLowerCase()][key]=field(k,v[k]);}
    for(const id of ["A","B"]){
      const k=id.toLowerCase(),layer=s[k],read=key=>field(parameterKey(id,key),v[parameterKey(id,key)]);
      if(layer.source==="julia"){
        const radius=read("juliaOrbit"),theta=mod(finite(phase)*read("juliaCycles"))*2*Math.PI;
        layer.juliaReal=clamp(layer.juliaReal+radius*Math.cos(theta),-1.5,1.5);
        layer.juliaImag=clamp(layer.juliaImag+radius*Math.sin(theta),-1.5,1.5);
      }else if(MOTION_SOURCES.includes(layer.source)){
        layer.intrinsicMotion={amount:read("sourceMotion")/100,phase:mod(finite(phase)*read("sourceMotionCycles"))};
      }else if(Image.TUNNEL_SOURCES.includes(layer.source)){
        layer.tunnelSpeed=read("tunnelSpeed");
        if(Number.isFinite(tunnelPhases?.[k]))layer.tunnelPhase=tunnelPhases[k];
      }
    }
    Object.assign(s.text,{word:v.text,mode:v.textMode,amount:v.textAmount,noFill:true,font:"WF Schelter Antiqua"});
    Object.assign(s.effects.rgb,{enabled:v.rgb>0,amount:v.rgb,feather:2});
    const bits=field("pixelBits",v.pixelBits);
    Object.assign(s.effects.bitcrusher,{enabled:v.pixel>1||bits<8,bits,block:v.pixel,mix:100});
    s.duration=v.bars*4*60/v.bpm;s.resolution=v.resolution;return s;
  }
  function crusherSettings(v){return {bits:field("crusherBits",v.crusherBits),reduction:field("crusherReduction",v.crusherReduction),mix:field("crusherMix",v.crusherMix)};}
  function sampleImage(frame,phase){
    const {width:w,height:h,data}=frame;if(!w||!h||!data?.length)return {};
    const y=Math.min(h-1,Math.floor(mod(phase)*h)),count=Math.min(w,64);let sum=0,sq=0,r=0,g=0,b=0;
    for(let k=0;k<count;k++){const i=(y*w+Math.floor(k*w/count))*4,alpha=data[i+3]/255,red=data[i]*alpha/255,green=data[i+1]*alpha/255,blue=data[i+2]*alpha/255,l=.2126*red+.7152*green+.0722*blue;sum+=l;sq+=l*l;r+=red;g+=green;b+=blue;}
    const mean=sum/count,hex="#"+[r,g,b].map(x=>Math.round(x/count*255).toString(16).padStart(2,"0")).join("");
    return {brightness:mean,contrast:clamp(Math.sqrt(Math.max(0,sq/count-mean*mean))*2),hue:Image.hexToHsl(hex).hue/360};
  }
  function audioFeatures(analyser,sampleRate,wave,bins){
    analyser.getFloatTimeDomainData(wave);analyser.getByteFrequencyData(bins);
    let energy=0;for(const x of wave)energy+=x*x;
    const bands={bass:[20,250],mid:[250,2000],treble:[2000,8000]},out={rms:clamp(Math.sqrt(energy/wave.length)*8)};
    for(const [key,[lo,hi]] of Object.entries(bands)){let sum=0,n=0;for(let i=Math.max(1,Math.ceil(lo*analyser.fftSize/sampleRate));i<Math.min(bins.length,Math.ceil(hi*analyser.fftSize/sampleRate));i++){sum+=bins[i]**2;n++;}out[key]=n?Math.sqrt(sum/n)/255:0;}
    return out;
  }
  function smoothFeatures(previous,next,amount){return Object.fromEntries(Object.entries(next).filter(([,v])=>Number.isFinite(v)).map(([k,v])=>[k,Number.isFinite(previous[k])?previous[k]*amount+v*(1-amount):v]));}
  function noteFor(v,index){const key=Pad.manualKey(v.key),base=Pad.padNote(v.pitch,key,v.octave);return v.arp?Pad.arpNote(base,key,index,v.octaves,v.direction,v.pattern,v.steps):base;}
  // The shared XY position still controls the routing matrix. Draw a
  // separate, relative pitch cursor using the same musical sequence and
  // clock as note scheduling, rather than modifying the control position.
  function arpDisplay(v,base,t,playing){
    const active=!!v.arp&&playing,result={active,x:base.x,y:base.y,baseX:base.x,baseY:base.y,step:t.step+1,total:v.steps,gateOpen:false};
    if(!active||!t.gate)return result;
    const notes=Array.from({length:v.steps},(_,i)=>noteFor(v,i)),pitches=notes.map(n=>n.midi),lo=Math.min(...pitches),hi=Math.max(...pitches),note=notes[t.step];
    result.gateOpen=true;result.note=note.label;
    if(hi>lo){
      const span=Math.min(.85,(hi-lo)/36),left=clamp(base.x-span/2,0,1-span);
      result.x=left+span*(note.midi-lo)/(hi-lo);
    }
    return result;
  }
  return {schema,defaults,field,validate,project,SOURCE_LABELS,TARGET_LABELS,parameterDefs,MOTION_SOURCES,parameterKey,sourceParameterKeys,procedural,targetGroups,activeTargets,route,timing,recordPlan,recordPosition,recordNoteIndex,recordTiming,signals,routed,tunnelClock,advanceTunnelClock,visualState,crusherSettings,sampleImage,audioFeatures,smoothFeatures,noteFor,arpDisplay,clamp};
});
