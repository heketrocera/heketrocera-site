/* Privacy choices for the static Heketrocera site. Non-essential storage
   and external media are fail-closed until the visitor opts in. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.HeketroceraCookies=api.mount(root);
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const KEY="heketrocera.cookie-preferences.v1";
  const VERSION=1,TTL=90*24*60*60*1000;
  const CATEGORIES=["youtube","adobe","workspace"];
  const WORKSPACE_KEYS=["heketrocera.audio-workspace.layout.v1","heketrocera.audio-workspace.free.v1"];
  const all=value=>Object.fromEntries(CATEGORIES.map(key=>[key,value===true]));
  function createConsent(storage,now=Date.now){
    const subscribers=new Set();
    const remove=key=>{try{storage?.removeItem(key);}catch{}};
    const clearWorkspace=()=>WORKSPACE_KEYS.forEach(remove);
    function read(){
      let raw;
      try{raw=storage?.getItem(KEY);}catch{return undefined;}
      if(!raw)return null;
      try{
        const value=JSON.parse(raw);
        if(value?.version!==VERSION||!Number.isFinite(value.expiresAt)||value.expiresAt<=now()||
            !CATEGORIES.every(key=>typeof value[key]==="boolean")){
          remove(KEY);clearWorkspace();return null;
        }
        return {version:VERSION,expiresAt:value.expiresAt,...Object.fromEntries(CATEGORIES.map(key=>[key,value[key]]))};
      }catch{remove(KEY);return null;}
    }
    let choice=read()??null;
    function get(){
      return choice&&choice.expiresAt>now()?{...choice}:null;
    }
    function notify(previous){
      const current=get();
      for(const fn of subscribers)fn(current,previous);
    }
    function set(values){
      const previous=get();
      choice={version:VERSION,expiresAt:now()+TTL,...Object.fromEntries(CATEGORIES.map(key=>[key,values[key]===true]))};
      try{storage?.setItem(KEY,JSON.stringify(choice));}catch{}
      if(!choice.workspace)clearWorkspace();
      notify(previous);
      return {...choice};
    }
    function refresh(fromStorage=false){
      const previous=choice,expired=choice&&choice.expiresAt<=now();
      if(fromStorage||expired){
        const next=read();
        if(expired&&next===undefined){
          choice=null;clearWorkspace();notify(previous);
        }else if(next!==undefined&&JSON.stringify(next)!==JSON.stringify(choice)){
          choice=next;
          if(!choice?.workspace)clearWorkspace();
          notify(previous);
        }
      }
    }
    return {get,allows:key=>get()?.[key]===true,set,refresh,subscribe(fn){subscribers.add(fn);return()=>subscribers.delete(fn);}};
  }
  // Only deferred, explicitly marked embeds can be activated. The
  // television script is kept intact and is not even loaded before consent.
  function applyMedia(document,consent,env){
    for(const gate of document.querySelectorAll("[data-cookie-gate]"))gate.hidden=consent.allows(gate.dataset.cookieGate);
    for(const frame of document.querySelectorAll("iframe[data-cookie-src]")){
      const allowed=consent.allows(frame.dataset.cookieCategory);
      frame.hidden=!allowed;
      if(allowed){
        if(frame.getAttribute("src")!==frame.dataset.cookieSrc)frame.setAttribute("src",frame.dataset.cookieSrc);
      }else if(frame.hasAttribute("src")){
        // Detach the provider document and stop its scripts and playback.
        frame.removeAttribute("src");
      }
    }
    let reload=false;
    for(const mount of document.querySelectorAll("[data-cookie-script]")){
      const allowed=consent.allows(mount.dataset.cookieCategory);
      if(allowed&&mount.dataset.cookieStarted!=="true"){
        mount.dataset.cookieStarted="true";
        const message=mount.querySelector("[data-tv-message]");
        if(message)message.textContent="Tuning…";
        const script=document.createElement("script");
        script.src=mount.dataset.cookieScript;
        script.addEventListener("error",()=>{
          script.remove();delete mount.dataset.cookieStarted;
          if(message)message.textContent="External media unavailable";
        });
        document.head.append(script);
      }else if(!allowed&&mount.dataset.cookieStarted==="true"){
        // A loaded provider script cannot be unloaded reliably on the same
        // document. Remove its iframe immediately and reload with the
        // persisted refusal, which prevents the script loading at all.
        mount.querySelector("[data-tv-player]")?.replaceChildren();
        reload=true;
      }
    }
    if(reload)env.location.reload();
  }
  function mount(env){
    const document=env.document;
    let storage;
    try{storage=env.localStorage;}catch{}
    const consent=createConsent(storage);
    const scriptURL=document.currentScript?.src||new URL("assets/cookie-consent.js",document.baseURI).href;
    const assetURL=path=>new URL(path,scriptURL).href;

    const floater=document.createElement("aside");
    floater.className="cookie-moth";floater.hidden=true;floater.setAttribute("aria-label","Cookie preferences");
    floater.innerHTML=`
      <div class="cookie-moth-bubble">
        <h2 tabindex="-1" data-cookie-heading>May I use optional cookies?</h2>
        <p>Allow YouTube and Adobe embeds and remember your Audio Toys layout? I remember your choice for 90 days.</p>
        <div class="cookie-choice-buttons">
          <button type="button" data-cookie-accept>Accept</button>
          <button type="button" data-cookie-decline>Decline</button>
        </div>
        <div class="cookie-choice-links">
          <button type="button" data-cookie-toggle aria-expanded="false" aria-controls="cookie-moth-options">Preferences</button>
          <a data-cookie-policy>Privacy policy</a>
          <button type="button" data-cookie-close hidden>Close</button>
        </div>
        <div class="cookie-options" id="cookie-moth-options" data-cookie-options hidden>
          <p>Choose which optional features you allow:</p>
          <label><input type="checkbox" data-cookie-category-choice="youtube"> YouTube television embeds</label>
          <label><input type="checkbox" data-cookie-category-choice="adobe"> Adobe CV and zine embeds</label>
          <label><input type="checkbox" data-cookie-category-choice="workspace"> Remember Audio Toys layout</label>
          <button type="button" data-cookie-save>Save preferences</button>
        </div>
      </div>
      <img class="cookie-moth-art" data-cookie-art alt="" width="274" height="442">
    `;
    const get=name=>floater.querySelector("[data-cookie-"+name+"]");
    get("art").src=assetURL("images/PhospherMothBat2.svg");
    get("policy").href=assetURL("../privacy-policy/");
    const options=get("options"),toggle=get("toggle");
    const boxes=Array.from(floater.querySelectorAll("[data-cookie-category-choice]"));
    let opener=null;
    function populate(){
      const choice=consent.get();
      for(const box of boxes)box.checked=choice?.[box.dataset.cookieCategoryChoice]===true;
    }
    function expand(value){
      options.hidden=!value;toggle.setAttribute("aria-expanded",String(value));
    }
    function open(trigger=null,advanced=true){
      opener=trigger;populate();expand(advanced);get("close").hidden=!consent.get();floater.hidden=false;
      if(trigger)get("heading").focus({preventScroll:true});
    }
    function close(){
      floater.hidden=true;expand(false);
      if(opener?.isConnected&&!opener.hidden)opener.focus({preventScroll:true});
      opener=null;
    }
    get("accept").addEventListener("click",()=>consent.set(all(true)));
    get("decline").addEventListener("click",()=>consent.set(all(false)));
    get("close").addEventListener("click",close);
    toggle.addEventListener("click",()=>expand(options.hidden));
    get("save").addEventListener("click",()=>consent.set(Object.fromEntries(boxes.map(box=>[box.dataset.cookieCategoryChoice,box.checked]))));
    document.body.append(floater);
    for(const control of document.querySelectorAll("[data-cookie-settings]")){
      control.hidden=false;control.addEventListener("click",()=>open(control,true));
    }
    consent.subscribe(choice=>{
      if(choice)close();else open();
      applyMedia(document,consent,env);
    });
    env.addEventListener("storage",event=>{if(event.key===KEY||event.key===null)consent.refresh(true);});
    env.addEventListener("pageshow",()=>consent.refresh());
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)consent.refresh();});
    if(!consent.get())open(null,false);
    applyMedia(document,consent,env);
    return consent;
  }
  return {KEY,TTL,CATEGORIES,WORKSPACE_KEYS,all,createConsent,applyMedia,mount};
});
