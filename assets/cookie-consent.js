/* Privacy choices for the static Heketrocera site. Non-essential storage
   and external media are fail-closed until the visitor opts in. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else root.HeketroceraCookies=api.mount(root);
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const KEY="heketrocera.cookie-preferences.v1";
  const VERSION=5,TTL=90*24*60*60*1000;
  const CATEGORIES=["youtube","adobe","workspace","imageWorkspace","signalWorkspace","compressionWorkspace","googleFonts","cabinetSessions"];
  const LEGACY_CATEGORIES={1:["youtube","adobe","workspace"],2:["youtube","adobe","workspace","imageWorkspace","googleFonts"],3:["youtube","adobe","workspace","imageWorkspace","signalWorkspace","googleFonts"],4:["youtube","adobe","workspace","imageWorkspace","signalWorkspace","compressionWorkspace","googleFonts"]};
  const WORKSPACE_KEYS=["heketrocera.audio-workspace.layout.v1","heketrocera.audio-workspace.free.v1"];
  const IMAGE_WORKSPACE_KEY="heketrocera.image-workspace.layout.v1";
  const SIGNAL_WORKSPACE_KEY="heketrocera.signal-workspace.layout.v1";
  const COMPRESSION_WORKSPACE_KEY="heketrocera.compression-workspace.layout.v1";
  const CABINET_SESSION_KEYS=["acoustic","optical","synaesthetic","compression"].map(kind=>"heketrocera.cabinet-session."+kind+".v1");
  const all=value=>Object.fromEntries(CATEGORIES.map(key=>[key,value===true]));
  function createConsent(storage,now=Date.now){
    const subscribers=new Set();
    const remove=key=>{try{storage?.removeItem(key);}catch{}};
    const clearDisallowed=value=>{
      if(!value?.workspace)WORKSPACE_KEYS.forEach(remove);
      if(!value?.imageWorkspace)remove(IMAGE_WORKSPACE_KEY);
      if(!value?.signalWorkspace)remove(SIGNAL_WORKSPACE_KEY);
      if(!value?.compressionWorkspace)remove(COMPRESSION_WORKSPACE_KEY);
      if(!value?.cabinetSessions)CABINET_SESSION_KEYS.forEach(remove);
    };
    function read(){
      let raw;
      try{raw=storage?.getItem(KEY);}catch{return undefined;}
      if(!raw)return null;
      try{
        const value=JSON.parse(raw);
        if(!Number.isFinite(value?.expiresAt)||value.expiresAt<=now()){
          remove(KEY);clearDisallowed(null);return null;
        }
        // Preserve existing decisions and their original expiry. New uses
        // require their own opt-in, rather than inheriting older acceptance.
        const legacy=LEGACY_CATEGORIES[value.version];
        if(legacy&&legacy.every(key=>typeof value[key]==="boolean")){
          const migrated={version:VERSION,expiresAt:value.expiresAt,...all(false),...Object.fromEntries(legacy.map(key=>[key,value[key]]))};
          try{storage?.setItem(KEY,JSON.stringify(migrated));}catch{}
          clearDisallowed(migrated);return migrated;
        }
        if(value.version!==VERSION||!CATEGORIES.every(key=>typeof value[key]==="boolean")){
          remove(KEY);clearDisallowed(null);return null;
        }
        return {version:VERSION,expiresAt:value.expiresAt,...Object.fromEntries(CATEGORIES.map(key=>[key,value[key]]))};
      }catch{remove(KEY);clearDisallowed(null);return null;}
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
      clearDisallowed(choice);
      notify(previous);
      return {...choice};
    }
    function refresh(fromStorage=false){
      const previous=choice,expired=choice&&choice.expiresAt<=now();
      if(fromStorage||expired){
        const next=read();
        if(expired&&next===undefined){
          choice=null;clearDisallowed(null);notify(previous);
        }else if(next!==undefined&&JSON.stringify(next)!==JSON.stringify(choice)){
          choice=next;
          clearDisallowed(choice);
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
        <p>Allow optional media, Google Fonts and saved instrument layouts? I remember your choices for 90 days.</p>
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
          <label><input type="checkbox" data-cookie-category-choice="workspace"> Remember Acoustic Cabinet layout</label>
          <label><input type="checkbox" data-cookie-category-choice="imageWorkspace"> Remember Optical Cabinet layout</label>
          <label><input type="checkbox" data-cookie-category-choice="signalWorkspace"> Remember Synaesthetic Cabinet layout</label>
          <label><input type="checkbox" data-cookie-category-choice="compressionWorkspace"> Remember Compression Cabinet layout</label>
          <label><input type="checkbox" data-cookie-category-choice="cabinetSessions"> Remember Cabinet sessions (settings and locks only)</label>
          <label><input type="checkbox" data-cookie-category-choice="googleFonts"> Google Fonts typeface requests</label>
          <button type="button" data-cookie-save>Save preferences</button>
        </div>
      </div>
      <img class="cookie-moth-art" data-cookie-art alt="" width="188" height="448">
    `;
    const get=name=>floater.querySelector("[data-cookie-"+name+"]");
    get("art").src=assetURL("images/PhospherMothBat4.svg");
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
    let expiryTimer=null;
    function scheduleExpiry(){
      if(expiryTimer!==null)env.clearTimeout(expiryTimer);
      const choice=consent.get();
      if(choice)expiryTimer=env.setTimeout(()=>{consent.refresh();scheduleExpiry();},Math.max(1,Math.min(2147483647,choice.expiresAt-Date.now()+1)));
    }
    consent.subscribe(choice=>{
      if(choice)close();else open();
      applyMedia(document,consent,env);scheduleExpiry();
    });
    env.addEventListener("storage",event=>{if(event.key===KEY||event.key===null)consent.refresh(true);});
    env.addEventListener("pageshow",()=>consent.refresh());
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)consent.refresh();});
    if(!consent.get())open(null,false);
    applyMedia(document,consent,env);scheduleExpiry();
    return Object.assign(consent,{openPreferences:trigger=>open(trigger,true)});
  }
  return {KEY,TTL,VERSION,CATEGORIES,WORKSPACE_KEYS,IMAGE_WORKSPACE_KEY,SIGNAL_WORKSPACE_KEY,COMPRESSION_WORKSPACE_KEY,CABINET_SESSION_KEYS,all,createConsent,applyMedia,mount};
});
