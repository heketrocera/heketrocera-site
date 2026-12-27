/* A user-initiated, tab-session preference for decorative motion.
   No third-party requests and no persistent storage or cookies. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;else root.HeketroceraMotion=api.mount(root);
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const KEY="heketrocera.motion-paused.v1";
  function createPreference(storage){
    const read=()=>{try{return storage?storage.getItem(KEY)==="true":undefined;}catch{return undefined;}};
    let paused=read()??false;
    const listeners=new Set();
    const notify=()=>listeners.forEach(fn=>fn(paused));
    const set=value=>{
      const next=value===true;if(next===paused)return;paused=next;
      try{if(paused)storage?.setItem(KEY,"true");else storage?.removeItem(KEY);}catch{}
      notify();
    };
    const refresh=()=>{const next=read();if(next!==undefined&&next!==paused){paused=next;notify();}};
    return {paused:()=>paused,set,refresh,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);}};
  }
  function mount(env){
    let storage;try{storage=env.sessionStorage;}catch{}
    const pref=createPreference(storage),doc=env.document;
    const apply=()=>{doc.documentElement.dataset.motionPaused=String(pref.paused());for(const button of doc.querySelectorAll("[data-site-motion]")){
      button.textContent=pref.paused()?"Resume motion":"Pause motion";
      button.setAttribute("aria-pressed",String(pref.paused()));button.hidden=false;
    }};
    pref.subscribe(apply);apply();
    // Returning via the browser's history can restore an older document
    // from the back-forward cache, after this tab's choice changed.
    env.addEventListener("pageshow",pref.refresh);
    for(const button of doc.querySelectorAll("[data-site-motion]"))button.addEventListener("click",()=>pref.set(!pref.paused()));
    return pref;
  }
  return {KEY,createPreference,mount};
});
