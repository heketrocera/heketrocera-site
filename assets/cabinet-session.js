/* Consent-gated settings snapshots and bounded creative randomisation.
   Imported media, playback state and permission grants are never persisted. */
(function(root,factory){
  const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else root.CabinetSession=api;
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const kinds=["acoustic","optical","synaesthetic","compression"],key=kind=>"heketrocera.cabinet-session."+kind+".v1";
  const layoutKeys={acoustic:"workspace",optical:"imageWorkspace",synaesthetic:"signalWorkspace",compression:"compressionWorkspace"};
  const clone=value=>JSON.parse(JSON.stringify(value));
  function randomValue(rule,previous,rng=Math.random){
    if(rule.type==="boolean"||rule.boolean)return rng()<.5;
    if(rule.type==="colour"||rule.color)return "#"+Math.floor(rng()*0x1000000).toString(16).padStart(6,"0");
    if(rule.options){
      const options=rule.options.filter(v=>!["image","microphone","tab"].includes(v));
      if(!options.length)return previous;
      const v=options[Math.min(options.length-1,Math.floor(rng()*options.length))];
      return typeof previous==="number"?Number(v):v;
    }
    const lo=rule.lo??rule.min,hi=rule.hi??rule.max,step=rule.step;
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||hi<lo)return previous;
    // Bias away from extremes, especially on sound and feedback parameters.
    const v=lo+(hi-lo)*(.12+.76*rng());
    return step>0?Math.min(hi,Math.max(lo,Number((lo+Math.round((v-lo)/step)*step).toFixed(8)))):v;
  }
  function randomise(target,rules,groupFor,locks,get=(obj,k)=>obj[k],set=(obj,k,v)=>obj[k]=v,rng=Math.random){
    for(const rule of rules){
      const k=rule.key??rule.attribute,group=groupFor(k);
      if(!group||locks.has(group))continue;
      const prior=get(target,k);
      // Keep a user-selected uploaded source rather than replacing it.
      if(prior==="image")continue;
      set(target,k,randomValue(rule,prior,rng));
    }
    return target;
  }
  function read(storage,kind,groups){
    const raw=storage.getItem(key(kind));if(!raw)return null;
    if(raw.length>1024*1024)throw Error("Session exceeds 1 MiB");
    const data=JSON.parse(raw);
    if(data.version!==1||!data.project||!Array.isArray(data.locks))throw Error("Unsupported session");
    return {project:data.project,locks:new Set(data.locks.filter(g=>groups.includes(g)))};
  }
  function attach({root,env,kind,capture,restore,reset,randomise:shuffle,groups,busy=()=>false}){
    const toolbar=root.querySelector("[data-cabinet-session]");if(!toolbar||!kinds.includes(kind))return null;
    const consent=env.HeketroceraCookies,doc=toolbar.ownerDocument,find=n=>toolbar.querySelector('[data-session-action="'+n+'"]');
    const remember=find("remember"),layout=find("layout"),status=toolbar.querySelector("[data-session-status]"),lockList=toolbar.querySelector("[data-session-locks]");
    const say=message=>{status.textContent=message;};
    const initial=clone(capture()),locks=new Set();let timer=null,dirty=false,lastSnapshot=null;
    const allowed=()=>consent?.allows("cabinetSessions")===true;
    function reflect(){
      remember.setAttribute("aria-pressed",String(allowed()));remember.disabled=!consent?.set;
      if(layout){layout.setAttribute("aria-pressed",String(consent?.allows(layoutKeys[kind])===true));layout.disabled=!consent?.set;}
    }
    function reflectLocks(){for(const box of lockList.querySelectorAll("input"))box.checked=locks.has(box.value);}
    for(const group of groups){
      const label=doc.createElement("label"),box=doc.createElement("input");box.type="checkbox";box.value=group;
      box.addEventListener("change",()=>{if(box.checked)locks.add(group);else locks.delete(group);schedule();});
      label.append(box,doc.createTextNode(" "+group));lockList.append(label);
    }
    function save(force=false){
      if(!allowed()||(!dirty&&!force))return;
      try{const raw=JSON.stringify({version:1,project:capture(),locks:[...locks]});
        if(raw.length>1024*1024)throw Error("Session exceeds 1 MiB");
        if(force||raw!==lastSnapshot){env.localStorage.setItem(key(kind),raw);lastSnapshot=raw;}dirty=false;
      }catch{say("Session could not be saved in browser storage.");}
    }
    function schedule(){if(!allowed())return;dirty=true;env.clearTimeout(timer);timer=env.setTimeout(()=>save(),350);}
    if(allowed()){
      try{const saved=read(env.localStorage,kind,groups);if(saved){restore(saved.project);for(const lock of saved.locks)locks.add(lock);say("Session restored · playback remains off. Reattach any imported media.");}}
      catch{say("Saved session could not be restored; using defaults.");}
    }
    lastSnapshot=JSON.stringify({version:1,project:capture(),locks:[...locks]});
    reflect();reflectLocks();
    consent?.subscribe?.((choice,previous)=>{
      reflect();if(!choice?.cabinetSessions){dirty=false;env.clearTimeout(timer);}
      else if(!previous?.cabinetSessions){say("Session remembering enabled for all cabinets.");try{if(!env.localStorage.getItem(key(kind)))save(true);}catch{}}
    });
    remember.addEventListener("click",()=>{
      consent?.refresh?.(true);const on=!allowed();consent?.set({...consent.get(),cabinetSessions:on});
      if(on){say("Session remembering enabled for all cabinets. Media stays separate.");save(true);}
      else say("Saved sessions removed. Current settings retained.");
    });
    layout?.addEventListener("click",()=>{consent?.refresh?.(true);const k=layoutKeys[kind];consent?.set({...consent.get(),[k]:!consent.allows(k)});});
    find("reset").addEventListener("click",()=>{
      if(busy()){say("Stop playback, recording or export before resetting the session.");return;}
      try{reset(clone(initial));locks.clear();reflectLocks();say("Session reset · window arrangement retained.");save(true);}
      catch(e){say("Could not reset: "+e.message);}
    });
    find("randomise").addEventListener("click",()=>{
      if(busy()){say("Stop playback, recording or export before randomising.");return;}
      if(groups.every(g=>locks.has(g))){say("All randomisable functions are locked.");return;}
      try{shuffle(locks);say("Unlocked functions randomised.");save(true);}catch(e){say("Could not randomise: "+e.message);}
    });
    for(const event of ["input","change","click","pointerup","keyup","drop"])root.addEventListener(event,e=>{
      if(!toolbar.contains(e.target))schedule();
    });
    env.addEventListener("pagehide",()=>{env.clearTimeout(timer);save();});
    return {save:()=>save(true),schedule,locks};
  }
  return {kinds,key,randomValue,randomise,read,attach};
});
