/* Acoustic Cabinet: explicit local project files, never capture or start audio. */
(function(root,factory){
  const common=typeof module==="object"&&module.exports,api=factory(common?require("./kaoss-pad.js"):root.AudioToysPad);
  if(common)module.exports=api;else root.AudioToysProject=api;
})(typeof window==="object"?window:globalThis,function(Pad){
  "use strict";
  const FORMAT="heketrocera-audio-toys",VERSION=1,clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  // Keep the allowlist deliberately separate from permissions, device IDs,
  // buttons, recording blobs and transport state.
  const PAD_CONTROLS=[
    "mode","manual-key","path-beats","path-motion","wave","octave","filter","effect","resonance","feedback","wet","volume",
    "attack","decay","sustain","release","pitch-amount","pitch-decay",
    "fm-wave","fm-ratio","fm-index","fm-high","fm-low","fm-trim",
    "env-a-shape","env-a-rate","env-b-shape","env-b-rate","env-mix",
    "arp","arp-bpm","arp-division","arp-direction","arp-pattern","arp-steps","arp-octaves","arp-gate",
    "crusher-bits","crusher-rate","crusher-mix","quantise","grid-bpm","metronome","metronome-volume","grid-bars","grid-division",
    "snap-record","record-boundary","align-overdub","overdub-quantise","loop-rate","loop-reverse","loop-fx","loop-volume"
  ];
  const ATTRIBUTES=[...PAD_CONTROLS.map(name=>"data-pad-"+name),"data-audio-input","data-monitor-volume","data-scope-time","data-scope-gain","data-spectrum-range"];
  const number=(value,fallback,lo,hi)=>typeof value==="number"&&Number.isFinite(value)?clamp(value,lo,hi):fallback;
  const point=(p)=>({x:number(p?.x,.5,0,1),y:number(p?.y,.55,0,1)});
  function cleanPoints(points){
    if(!Array.isArray(points))return [];
    return points.slice(0,32).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)).map(p=>{
      const q=point(p);
      if(Number.isFinite(p.handle?.x)&&Number.isFinite(p.handle?.y)){
        const handle={x:clamp(p.handle.x,-1,1),y:clamp(p.handle.y,-1,1)};
        if(Math.hypot(handle.x,handle.y)>=.005)q.handle=handle;
      }
      return q;
    });
  }
  function fields(root){
    return ATTRIBUTES.flatMap(attribute=>{
      const control=root.querySelector("["+attribute+"]");if(!control)return [];
      if(control.type==="checkbox")return [{attribute,control,type:"boolean",initial:!!control.defaultChecked}];
      if(control.tagName==="SELECT"){
        const options=Array.from(control.options,o=>o.value),
          initial=Array.from(control.options).find(o=>o.defaultSelected)?.value??options[0];
        return [{attribute,control,type:"select",options,initial}];
      }
      if(control.type==="range"||control.type==="number"){
        const lo=Number(control.min),hi=Number(control.max),step=control.step==="any"?null:Number(control.step||1);
        if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo)return [];
        const initial=Number(control.defaultValue);
        return [{attribute,control,type:"number",lo,hi,step,initial:Number.isFinite(initial)?clamp(initial,lo,hi):lo}];
      }
      return [];
    });
  }
  function validValue(field,value){
    if(field.type==="boolean")return typeof value==="boolean"?value:field.initial;
    if(field.type==="select")return field.options.includes(value)?value:field.initial;
    const v=number(value,field.initial,field.lo,field.hi);
    // Numeric controls follow their HTML step grid; preserve arbitrary
    // loop rates and decimal values without floating-point UI artefacts.
    if(field.step>0)return clamp(Number((field.lo+Math.round((v-field.lo)/field.step)*field.step).toFixed(8)),field.lo,field.hi);
    return v;
  }
  function projectData(root,pad,key,spectrum){
    const controls=Object.fromEntries(fields(root).map(field=>{
      const el=field.control,value=field.type==="boolean"?el.checked:field.type==="number"?Number(el.value):el.value;
      return [field.attribute,validValue(field,value)];
    }));
    return {format:FORMAT,version:VERSION,controls,pad:{
      surfaceMode:pad.surfaceMode==="graph"?"graph":"pad",position:point(pad),
      pathPoints:cleanPoints(pad.pathPoints),crusherEnabled:!!(pad.crusherEnabled||pad.projectCrusherRequested)
    },view:{keyMode:key?.mode==="camelot"?"camelot":"chromatic",spectrumHold:!!spectrum?.holding}};
  }
  function readProject(data,root){
    if(!data||data.format!==FORMAT||data.version!==VERSION||!data.controls||typeof data.controls!=="object"||Array.isArray(data.controls))
      throw Error("Not a supported Acoustic Cabinet project");
    const controls=Object.fromEntries(fields(root).map(field=>[field.attribute,validValue(field,Object.hasOwn(data.controls,field.attribute)?data.controls[field.attribute]:undefined)]));
    return {format:FORMAT,version:VERSION,controls,pad:{
      surfaceMode:data.pad?.surfaceMode==="graph"?"graph":"pad",position:point(data.pad?.position),
      pathPoints:cleanPoints(data.pad?.pathPoints),crusherEnabled:data.pad?.crusherEnabled===true
    },view:{keyMode:data.view?.keyMode==="camelot"?"camelot":"chromatic",spectrumHold:data.view?.spectrumHold===true}};
  }
  function audioBusy({pad,monitor,input,key,scope,spectrum}){
    return !!(pad.active||pad.context||pad.starting||pad.stopping||pad.following||pad.recorder||pad.recordPreparing||pad.recordingStop||pad.loopBusy||pad.loopPlaying||
      ["pending","ready","playing"].includes(monitor?.phase)||monitor?.switching||input?.pending||input?.session||input?.clients?.size||
      [key,scope,spectrum].some(view=>view?.running||view?.pending));
  }
  function applyProject(project,{root,pad,input,monitor,key,scope,spectrum}){
    if(audioBusy({pad,monitor,input,key,scope,spectrum}))throw Error("Stop the pad, monitor and listening instruments before opening a project.");
    // Use only controls validated by the reader, and never dispatch
    // button events or request permission as part of restoring a file.
    for(const field of fields(root)){
      const value=validValue(field,project.controls[field.attribute]);
      if(field.type==="boolean")field.control.checked=value;else field.control.value=String(value);
    }
    if(input){
      input.mode=input.select.value==="tab"?"tab":"microphone";input.refreshControls();
    }
    monitor?.updateVolume?.();
    pad.releaseNote({cancelPending:true});
    pad.manualKey=Pad.manualKey(pad.manualKeySelect?.value);pad.keyValue=pad.manualKey;
    pad.x=project.pad.position.x;pad.y=project.pad.position.y;
    pad.surfaceMode=project.pad.surfaceMode;pad.pathPoints=cleanPoints(project.pad.pathPoints);
    pad.pathSelected=-1;pad.pathDrag=null;pad.pathDragKind=null;pad.pathDragStart=null;
    pad.pathEditX=pad.x;pad.pathEditY=pad.y;pad.pathEditVisible=false;
    pad.pathPhase=0;pad.pathIndex=-1;pad.pathPlaying=false;pad.held=false;pad.latched=false;pad.pointer=null;pad.gesture=null;
    pad.loopReversed=Boolean(pad.loopReverse?.checked);pad.loopOffset=0;pad.loopPaused=false;
    if(pad["loop-only"])pad["loop-only"].checked=false;
    if(pad.consent)pad.consent.checked=false;
    pad.crusherEnabled=false;pad.crusherError="";pad.projectCrusherRequested=project.pad.crusherEnabled;
    pad.renderPath();pad.apply();pad.updateUI();
    pad.status.textContent=pad.blob?"Pad off · existing WAV take retained.":"Pad off · project settings restored.";
    key?.selectMode?.(project.view.keyMode);spectrum?.setPeakHold?.(project.view.spectrumHold);
    if(scope){scope.historyCache=null;scope.updateHistoryInfo?.();scope.render?.();}
  }
  class ProjectController{
    constructor(options){
      Object.assign(this,options);
      const get=name=>this.root.querySelector("[data-audio-project-"+name+"]");
      this.saveButton=get("save");this.openButton=get("open");this.file=get("file");this.status=get("status");this.epoch=0;
      if(!this.saveButton||!this.openButton||!this.file||!this.status)return;
      this.saveButton.addEventListener("click",()=>this.save());
      this.openButton.addEventListener("click",()=>{
        if(audioBusy(this)){this.status.textContent="Stop the pad, monitor and listening instruments before opening a project.";return;}
        this.file.click();
      });
      this.file.addEventListener("change",()=>this.open());
      const groups={"Oscillator":["wave","octave","manual-key"],"Filter & effects":["filter","effect","resonance","feedback","wet"],"Note & pitch envelope":["attack","decay","sustain","release","pitch-amount","pitch-decay"],"FM":["fm-wave","fm-ratio","fm-index","fm-high","fm-low"],"Dual envelope":["env-a-shape","env-a-rate","env-b-shape","env-b-rate","env-mix"],"Arpeggiator":["arp","arp-bpm","arp-division","arp-direction","arp-pattern","arp-steps","arp-octaves","arp-gate"],"Bitcrusher":["crusher-bits","crusher-rate","crusher-mix"],"Pad / graph":["path-beats","path-motion"]};
      const capture=()=>projectData(this.root,this.pad,this.key,this.spectrum),restore=document=>applyProject(readProject(document,this.root),this);
      this.session=this.env.CabinetSession?.attach({root:this.root,env:this.env,kind:"acoustic",capture,restore,reset:restore,busy:()=>audioBusy(this),
        groups:Object.keys(groups),randomise:locks=>{
          const doc=capture(),S=this.env.CabinetSession;
          S.randomise(doc.controls,fields(this.root),key=>Object.keys(groups).find(g=>groups[g].includes(key.replace("data-pad-",""))),locks);
          if(!locks.has("Pad / graph")){doc.pad.position={x:Math.random(),y:Math.random()};if(doc.pad.surfaceMode==="graph")doc.pad.pathPoints=Array.from({length:4},()=>({x:.1+.8*Math.random(),y:.1+.8*Math.random()}));}
          if(!locks.has("Bitcrusher"))doc.pad.crusherEnabled=Math.random()<.5;
          restore(doc);
        }});
    }
    save(){
      try{
        const document=projectData(this.root,this.pad,this.key,this.spectrum),blob=new Blob([JSON.stringify(document,null,2)],{type:"application/json"}),
          url=this.env.URL.createObjectURL(blob),a=this.env.document.createElement("a");
        a.href=url;a.download="heketrocera-audio-project-"+new Date().toISOString().replace(/[:.]/g,"-")+".json";
        a.click();this.env.setTimeout(()=>this.env.URL.revokeObjectURL(url),1000);
        this.status.textContent="Project settings saved as JSON. Download recorded audio (WAV) separately.";
      }catch(error){this.status.textContent="Could not save project: "+(error.message||"Unknown error");}
    }
    async open(){
      const file=this.file.files?.[0];this.file.value="";if(!file)return;
      const token=++this.epoch;
      try{
        if(audioBusy(this))throw Error("Stop the pad, monitor and listening instruments before opening a project.");
        if(file.size>1024*1024)throw Error("Project JSON exceeds 1 MB.");
        const project=readProject(JSON.parse(await file.text()),this.root);
        if(token!==this.epoch)return;
        applyProject(project,this);this.session?.save();
        this.status.textContent="Project opened. Audio remains off."+ (this.pad.blob?" Existing WAV take retained; the project does not contain audio.":"");
      }catch(error){if(token===this.epoch)this.status.textContent="Could not open project: "+(error.message||"Invalid JSON");}
    }
  }
  return {ATTRIBUTES,fields,projectData,readProject,applyProject,audioBusy,ProjectController};
});
