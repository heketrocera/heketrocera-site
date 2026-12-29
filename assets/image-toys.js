/* Browser controller: independent typography, dock rearrangement, loop transport and exports. */
(function(root,factory){
  const common=typeof module==="object"&&module.exports;
  const api=factory(common?require("./image-toys-engine.js"):root.ImageToysEngine,common?require("./image-workspace.js"):root.ImageToysWorkspace,common?require("./image-toys-export.js"):root.ImageToysExport);
  if(typeof module==="object"&&module.exports)module.exports=api;
  else if(root.document.querySelector("[data-image-toys]"))new api.Workspace(root.document.querySelector("[data-image-toys]"),root);
})(typeof window==="object"?window:globalThis,function(E,F,X){
  "use strict";
  const SVG="http://www.w3.org/2000/svg",delay=(env,ms=0)=>new Promise(resolve=>env.setTimeout(resolve,ms));
  const dimensions=s=>String(s.resolution).split("x").map(Number);
  const clone=s=>JSON.parse(JSON.stringify(s));
  const STILL_TYPES=["png","jpeg","webp"],LOOP_TYPES=["gif","webm","animated-webp","apng","png-sequence"],
    EXTENSIONS={png:"png",jpeg:"jpg",webp:"webp",gif:"gif",webm:"webm","animated-webp":"webp",apng:"apng","png-sequence":"zip"};
  const containsAlpha=rgba=>rgba.some((v,i)=>i%4===3&&v!==255);
  function canvasBlob(canvas,type,quality){
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob&&blob.type===type?resolve(blob):reject(Error(type+" encoding unavailable in this browser")),type,quality));
  }
  const TARGET_FIELDS={"mod.target":"Dual Modulation target","xy.targetX":"XY horizontal target","xy.targetY":"XY vertical target"};
  function shuffleProperty(state,key,rng=Math.random){
    if(key==="word")state.text.word=E.randomOther(E.WORDS,state.text.word,rng);
    if(key==="colour"){
      const pair=E.randomContrastPair(state.text.colour,state.text.background,rng);
      state.text.colour=pair.text;state.text.background=pair.background;
    }
    if(key==="font")return E.randomOther(E.FONTS,state.text.font,rng);
    return state.text[key];
  }
  function moveItem(items,item,offset){
    const out=[...items],i=out.indexOf(item),j=i+offset;
    if(i>=0&&j>=0&&j<out.length)[out[i],out[j]]=[out[j],out[i]];
    return out;
  }
  function reorderLayer(items,id,target,after=false){
    if(id===target||!items.includes(id)||!items.includes(target))return [...items];
    const next=items.filter(item=>item!==id),index=next.indexOf(target)+(after?1:0);
    next.splice(index,0,id);return next;
  }
  function temporalWarmupCount(s){
    return s.effects.time.enabled&&s.effects.time.mix?Math.ceil(s.fps*E.MAX_DELAY_SECONDS)+1:0;
  }
  const LIVE_LIMIT_MS=120000,LIVE_LIMIT_BYTES=64*1024*1024,LIVE_LOCKS=["recordMode","resolution","fps","output.background"];
  function gifPlan(s){
    const [w,h]=dimensions(s),legCount=Math.max(1,Math.round(s.duration*s.fps)),pingpong=s.recordMode==="pingpong",count=legCount*(pingpong?2:1);
    return {w,h,count,legCount,pingpong,allowed:w*h*count<=25_000_000};
  }
  // Treat motion phase and elapsed history as separate clocks. Time
  // displacement always samples chronologically, including the reverse leg.
  function exportPhase(i,plan){
    const t=E.mod(i/plan.legCount,plan.pingpong?2:1);
    return E.mod(plan.pingpong&&t>1?2-t:t);
  }
  class Workspace{
    constructor(root,env){
      this.root=root;this.env=env;this.doc=root.ownerDocument;this.state=E.defaults();this.playing=false; // Let visitors read the photosensitivity warning before starting motion.
      this.phase=0;this.last=env.performance.now();this.lastRender=-Infinity;this.dirty=true;this.textDirty=true;this.exporting=null;this.liveRecording=null;
      this.q=sel=>root.querySelector(sel);this.all=sel=>Array.from(root.querySelectorAll(sel));
      this.canvas=this.q("[data-preview]");this.typeCanvas=this.q("[data-type-preview]");this.animCanvas=this.q("[data-animation-preview]");
      this.renderer=new E.Renderer(this.canvas,()=>this.doc.createElement("canvas"));
      this.uploads=this.renderer.uploads;this.projectAssets={};this.pendingProjectFont=null;this.uploadEpoch=Object.fromEntries(E.CHANNEL_IDS.map(id=>[id,0]));this.fontEpoch=0;this.fontBusy=false;this.fontSheet=null;this.selected=-1;this.gesture=null;this.xyLastTap=null;this.xyKeyHeld=false;
      this.panels=this.q("[data-panels]");this.initialPanels=Array.from(this.panels.children);this.arranging=false;this.dragPanel=null;this.dragLayer=null;
      this.free=new F.FreeLayout(this.panels,env,()=>this.syncPanelTools(),()=>this.saveImageLayout());
      this.layerStack=this.q("[data-layer-stack]");this.layerCards=new Map(this.all("[data-layer]").map(card=>[card.dataset.layer,card]));
      for(const [id,card] of this.layerCards){
        const grip=card.querySelector("[data-layer-grip]");
        grip.addEventListener("dragstart",e=>{
          if(this.exporting||!this.state.layerOrder.includes(id)){e.preventDefault();return;}
          e.stopPropagation();this.dragLayer=id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",id);
        });
        grip.addEventListener("dragend",()=>this.finishLayerDrag());
        card.addEventListener("dragover",e=>{
          if(this.dragLayer&&this.dragLayer!==id){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect="move";card.classList.add("it-layer-drag-target");}
        });
        card.addEventListener("dragleave",e=>{if(!card.contains(e.relatedTarget))card.classList.remove("it-layer-drag-target");});
        card.addEventListener("drop",e=>{
          if(this.dragLayer&&this.dragLayer!==id){
            e.preventDefault();e.stopPropagation();const r=card.getBoundingClientRect();
            this.state.layerOrder=reorderLayer(this.state.layerOrder,this.dragLayer,id,e.clientY>r.top+r.height/2);
            this.finishLayerDrag();this.renderer.reset();this.sync();
          }
        });
      }
      root.addEventListener("input",e=>this.onInput(e));root.addEventListener("click",e=>this.onClick(e));
      this.targetDialog=this.q("[data-target-dialog]");
      this.targetDialog.addEventListener("close",()=>this.targetPickerClosed());
      this.targetWindow=new F.FloatingWindow(this.targetDialog,env);
      this.targetDialog.addEventListener("keydown",e=>{if(e.key==="Escape"){e.preventDefault();e.stopPropagation();this.targetDialog.close();}});
      for(const input of this.all("[data-upload]"))input.addEventListener("change",()=>this.loadImage(input));
      this.q("[data-project-file]").addEventListener("change",e=>this.loadProject(e.target));
      this.surface=this.q("[data-xy-surface]");
      this.surface.addEventListener("pointerdown",e=>this.pointDown(e));
      this.surface.addEventListener("pointermove",e=>this.pointMove(e));
      for(const name of ["pointerup","pointercancel","lostpointercapture"])this.surface.addEventListener(name,e=>this.pointUp(e));
      this.surface.addEventListener("keydown",e=>this.keyPoint(e));
      this.surface.addEventListener("keyup",e=>this.keyPointUp(e));
      this.surface.addEventListener("blur",()=>{if(this.xyKeyHeld){this.xyKeyHeld=false;if(this.gesture?.type!=="pad")this.state.xy.held=false;this.drawPath();this.mark();}});
      this.env.addEventListener("blur",()=>this.releaseXY());
      this.env.addEventListener("pagehide",()=>this.stopLiveWebm());
      this.doc.addEventListener("visibilitychange",()=>{if(this.doc.hidden)this.stopLiveWebm();});
      for(const panel of this.initialPanels){
        const title=panel.querySelector(".it-panel-header");
        title.addEventListener("dragstart",e=>{if(!this.arranging||this.free.active||this.exporting){e.preventDefault();return;}this.dragPanel=panel;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",panel.dataset.panel);});
        title.addEventListener("dragend",()=>this.finishDrag());
        panel.addEventListener("dragover",e=>{if(this.dragPanel&&this.dragPanel!==panel){e.preventDefault();e.dataTransfer.dropEffect="move";panel.classList.add("it-drag-target");}});
        panel.addEventListener("dragleave",e=>{if(!panel.contains(e.relatedTarget))panel.classList.remove("it-drag-target");});
        panel.addEventListener("drop",e=>{if(this.dragPanel&&this.dragPanel!==panel){e.preventDefault();const before=e.clientY<panel.getBoundingClientRect().top+panel.getBoundingClientRect().height/2;this.panels.insertBefore(this.dragPanel,before?panel:panel.nextElementSibling);this.finishDrag();this.syncPanelTools();this.saveImageLayout();}});
      }
      this.webmMime=this.detectWebm();this.restoreImageLayout();
      this.env.HeketroceraCookies?.subscribe((choice,previous)=>this.onConsentChange(choice,previous));
      this.updateFontPermission();this.sync();this.render(false);
      this.doc.fonts?.ready.then(()=>this.mark(true)).catch(()=>{});
      const S=this.env.CabinetSession,groups=["Channel A","Channel B","Channel C","Channel D","Typography","Dual modulation","XY modulation","Output background",...Object.keys(this.state.effects).map(k=>"Effect: "+k)];
      const capture=()=>{const d=X.projectData(this.state,{});if(this.pendingProjectFont)d.state.text.font=this.pendingProjectFont;return d;};
      const restore=doc=>{
        const {state}=X.readProject(doc,X.rulesFromControls(this.all("[data-key]")));
        this.pendingProjectFont=E.FONTS.includes(state.text.font)?state.text.font:null;
        if(this.pendingProjectFont){state.text.font=E.defaults().text.font;}
        this.fontEpoch++;this.pendingFontSheet?.remove();this.pendingFontSheet=null;this.fontSheet?.remove();this.fontSheet=null;this.fontBusy=false;
        this.state=state;this.playing=false;this.phase=0;this.selected=-1;this.gesture=null;this.xyKeyHeld=false;
        this.renderer.reset();this.updateFontPermission();this.sync();this.render(false);
        if(this.pendingProjectFont&&this.env.HeketroceraCookies?.allows("googleFonts"))this.shuffleFont(this.pendingProjectFont);
      };
      this.session=S?.attach({root:this.root,env:this.env,kind:"optical",capture,restore,reset:restore,groups,busy:()=>!!(this.exporting||this.liveRecording),
        randomise:locks=>{
          const next=capture().state,groupFor=k=>{
            if(/^[abcd]\./.test(k))return next.layerOrder.includes(k[0])&&!["visible","transparent"].includes(k.split(".")[1])?"Channel "+k[0].toUpperCase():null;
            if(k.startsWith("effects."))return "Effect: "+k.split(".")[1];
            if(k.startsWith("text.")&&k!=="text.word")return "Typography";
            if(k.startsWith("mod."))return "Dual modulation";
            if(k.startsWith("xy."))return "XY modulation";
            if(["output.colour","output.background"].includes(k))return "Output background";
          };
          S.randomise(next,X.rulesFromControls(this.all("[data-key]")),groupFor,locks,E.get,E.set);
          if(!locks.has("XY modulation")){next.xy.x=Math.random();next.xy.y=Math.random();if(next.xy.mode==="graph")next.xy.points=Array.from({length:4},()=>({x:Math.random(),y:Math.random()}));}
          next.text.font=this.state.text.font;E.repairTargets(next);this.state=next; // Keep the current external font and local media.
          if(this.pendingProjectFont)this.state.text.font=E.defaults().text.font;
          this.renderer.reset();this.sync();this.render(false);
        }});
      this.env.requestAnimationFrame(now=>this.tick(now));
    }
    panelIds(){return this.initialPanels.map(panel=>panel.dataset.panel);}
    restoreImageLayout(){
      const saved=F.loadLayout(this.env,this.panelIds());if(!saved)return;
      const panels=new Map(this.initialPanels.map(panel=>[panel.dataset.panel,panel]));
      for(const id of saved.order)this.panels.append(panels.get(id));
      this.free.restore(saved);
    }
    saveImageLayout(){
      return F.saveLayout(this.env,{order:Array.from(this.panels.children,p=>p.dataset.panel),preferred:this.free.preferred,positions:this.free.positions},this.panelIds());
    }
    onConsentChange(choice,previous){
      if(choice?.imageWorkspace&&!previous?.imageWorkspace)this.saveImageLayout();
      this.updateFontPermission();
      this.sync();
    }
    updateFontPermission(){
      const status=this.q("[data-font-status]"),allowed=this.env.HeketroceraCookies?.allows("googleFonts")===true;
      if(!allowed){
        const external=this.fontSheet||this.pendingFontSheet||E.FONTS.includes(this.state.text.font);
        if(external||this.fontBusy){
          this.fontEpoch++;this.pendingFontSheet?.remove();this.fontSheet?.remove();this.pendingFontSheet=this.fontSheet=null;
          this.fontBusy=false;this.state.text.font=E.defaults().text.font;this.mark(true);
          if(this.exporting)this.exporting.cancelled=true;
        }
        status.textContent="Google Fonts is optional. Press Font to open cookie preferences; the local typeface still works.";
      }else if(!this.fontBusy&&!this.fontSheet)status.textContent="Google Fonts allowed · press Font to shuffle.";
    }
    detectWebm(){
      if(!this.env.MediaRecorder||typeof this.canvas.captureStream!=="function")return null;
      return this.webmCandidates()[0]||null;
    }
    webmCandidates(){
      return ["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].filter(m=>this.env.MediaRecorder?.isTypeSupported?.(m));
    }
    status(message){this.q("[data-status]").textContent=message;}
    mark(text=false){this.dirty=true;this.textDirty||=text;}
    syncTargetButtons(){
      const targets=E.activeTargets(this.state);
      for(const button of this.all("[data-target-picker]")){
        const key=button.dataset.targetPicker,name=targets[E.get(this.state,key)]?.[0]||"Choose target";
        button.querySelector("[data-target-label]").textContent=name;
        button.setAttribute("aria-label",TARGET_FIELDS[key]+": "+name);
        button.title=name;button.disabled=!!this.exporting;button.setAttribute("aria-expanded",String(!!this.targetDialog?.open&&this.targetPickerKey===key));
      }
    }
    syncTargets(){
      // Source types can change without changing layer order. Repair
      // inapplicable routes and update all three trigger labels every time.
      E.repairTargets(this.state);this.syncTargetButtons();
      if(this.targetDialog?.open&&this.targetPickerSignature!==this.pickerSignature()){
        this.renderTargetPicker();this.targetWindow?.fit();
      }
      const signature=this.state.layerOrder.join(",");
      if(signature===this.targetSignature)return;
      this.targetSignature=signature;
      const route=this.q("[data-text-route]"),previous=route.value;
      route.replaceChildren();
      for(const id of this.state.layerOrder){const opt=this.doc.createElement("option");opt.value=id;opt.textContent="Channel "+id.toUpperCase();route.append(opt);}
      route.value=this.state.layerOrder.includes(previous)?previous:this.state.layerOrder[0];
    }
    openTargetPicker(key,opener){
      if(this.exporting||!TARGET_FIELDS[key])return;
      this.targetPickerKey=key;this.targetPickerOpener=opener;
      const selected=E.get(this.state,key),groups=E.targetGroups(this.state);
      this.targetPickerGroup=groups.find(group=>group.sections.some(section=>section.targets.some(target=>target.key===selected)))?.id||groups[0]?.id;
      this.renderTargetPicker();this.targetWindow.open(opener);this.syncTargetButtons();
      this.q("[data-target-groups]").querySelector('[aria-pressed="true"]')?.scrollIntoView?.({block:"nearest"});
      this.q("[data-target-options]").querySelector('[aria-pressed="true"]')?.focus();
    }
    targetPickerClosed(){
      this.targetWindow?.finish();this.targetPickerKey=null;this.targetPickerGroup=null;this.syncTargetButtons();
      const opener=this.targetPickerOpener;this.targetPickerOpener=null;
      if(opener&&!opener.disabled)opener.focus({preventScroll:true});
    }
    pickerSignature(){
      return JSON.stringify([this.targetPickerKey,E.get(this.state,this.targetPickerKey),this.state.layerOrder.map(id=>[id,this.state[id].source]),this.state.order,!!this.exporting]);
    }
    renderTargetPicker(){
      if(!this.targetPickerKey)return;
      this.targetPickerSignature=this.pickerSignature();
      const groups=E.targetGroups(this.state),selected=E.get(this.state,this.targetPickerKey),active=E.activeTargets(this.state),
        group=groups.find(g=>g.id===this.targetPickerGroup)||groups[0],create=(tag,className,value)=>{
          const el=this.doc.createElement(tag);if(className)el.className=className;if(value!==undefined)el.textContent=value;return el;
        };
      this.targetPickerGroup=group.id;
      this.q("[data-target-title]").textContent=TARGET_FIELDS[this.targetPickerKey];
      this.q("[data-target-current]").textContent="Current: "+(active[selected]?.[0]||"None");
      const categories=this.q("[data-target-groups]"),options=this.q("[data-target-options]");
      categories.replaceChildren();options.replaceChildren();
      let category="";
      for(const g of groups){
        if(g.category!==category){category=g.category;categories.append(create("p","it-target-category-label",category));}
        const button=create("button","it-target-category");button.type="button";button.dataset.action="target-group";button.dataset.group=g.id;button.disabled=!!this.exporting;
        button.setAttribute("aria-pressed",String(g.id===group.id));
        button.append(create("span","",g.label));if(g.detail)button.append(create("small","",g.detail));
        categories.append(button);
      }
      options.append(create("h3","",group.label));
      for(const section of group.sections){
        if(group.category==="Channels")options.append(create("p","it-target-section-label",section.label));
        const grid=create("div","it-target-options-grid");
        for(const target of section.targets){
          const button=create("button","it-target-option");button.type="button";button.dataset.action="target-select";button.dataset.target=target.key;button.disabled=!!this.exporting;
          const name=active[target.key]?.[0]||target.label;
          button.setAttribute("aria-label",name);button.setAttribute("aria-pressed",String(target.key===selected));
          button.append(create("span","",target.label),create("small","",target.min+"–"+target.max+target.unit));grid.append(button);
        }
        options.append(grid);
      }
    }
    selectTargetGroup(id){
      if(!this.targetPickerKey||!E.targetGroups(this.state).some(g=>g.id===id))return;
      this.targetPickerGroup=id;this.renderTargetPicker();this.targetWindow?.fit();
      this.q("[data-target-groups]").querySelector('[aria-pressed="true"]')?.focus();
    }
    pickTarget(target){
      const key=this.targetPickerKey;
      if(this.exporting||!TARGET_FIELDS[key]||!E.activeTargets(this.state)[target])return;
      E.set(this.state,key,target);this.syncTargetButtons();this.mark();this.targetDialog.close();
    }
    syncLayers(){
      const order=this.state.layerOrder,desired=[...order,...E.CHANNEL_IDS.filter(id=>!order.includes(id))],
        reorder=desired.some((id,i)=>this.layerStack.children[i]?.dataset.layer!==id);
      for(const id of desired){
        const card=this.layerCards.get(id),i=order.indexOf(id),source=this.state[id].source;
        if(reorder)this.layerStack.append(card);
        card.hidden=i<0;
        this.q('[data-layer-position="'+id+'"]').textContent=i===0?"Top":i===order.length-1?"Bottom":"Layer "+(i+1);
        card.querySelector('[data-action="layer-up"]').disabled=!!this.exporting||i<=0;
        card.querySelector('[data-action="layer-down"]').disabled=!!this.exporting||i<0||i===order.length-1;
        card.querySelector('[data-action="remove-layer"]').disabled=!!this.exporting||order.length<=1||i<0;
        const grip=card.querySelector("[data-layer-grip]");grip.disabled=!!this.exporting||i<0;grip.draggable=!grip.disabled;
        this.q('[data-upload-wrap="'+id+'"]').hidden=source!=="image";
        this.q('[data-transparent-wrap="'+id+'"]').hidden=!["text","image"].includes(source);
        for(const key of ["frequency","distortion","angle","cycles"])this.q('[data-key="'+id+"."+key+'"]').disabled=!!this.exporting||["text","image","solid"].includes(source);
        const keys=new Set(E.sourceParameterDefs(source).map(def=>def[0]));
        card.querySelector("[data-source-parameters]").hidden=keys.size===0;
        for(const [key] of E.SOURCE_PARAMETER_DEFS){
          const label=card.querySelector('[data-source-param="'+key+'"]'),control=this.q('[data-key="'+id+"."+key+'"]');
          label.hidden=!keys.has(key);control.disabled=!!this.exporting||!keys.has(key)||i<0;
        }
      }
      this.q("[data-layer-count]").textContent=order.length+" / 4 channels";
      const add=this.q('[data-action="add-layer"]');add.disabled=!!this.exporting||order.length>=E.CHANNEL_IDS.length;
      add.textContent=order.length>=E.CHANNEL_IDS.length?"4 channels · maximum":"+ Add channel";
      this.q("[data-text-route]").disabled=!!this.exporting;
    }
    finishLayerDrag(){this.dragLayer=null;for(const card of this.layerCards.values())card.classList.remove("it-layer-drag-target");}
    clearUpload(id){
      this.uploadEpoch[id]++;this.uploads[id]=null;if(this.projectAssets)delete this.projectAssets[id];
      this.q('[data-upload="'+id+'"]').value="";this.q('[data-upload-name="'+id+'"]').textContent="No file selected";const feedback=this.q('[data-upload-status="'+id+'"]');if(feedback)feedback.textContent="";
    }
    syncTextBackground(){
      const {background,noFill}=this.state.text,swatch=this.q("[data-background-swatch]");
      this.root.dataset.textNoFill=String(!!noFill);
      swatch.dataset.noFill=String(!!noFill);swatch.style.backgroundColor=noFill?"":background;
      this.q("[data-background-value]").textContent=noFill?"No fill":background.toUpperCase();
      this.q('[data-key="text.noFill"]').checked=!!noFill;
    }
    syncOutput(){
      const transparent=this.state.output.background==="transparent";
      this.q("[data-output-monitor]").dataset.transparent=String(transparent);
      this.q("[data-output-colour]").hidden=this.state.output.background!=="colour";
      this.q("[data-gif-threshold]").hidden=!transparent;
      this.q("[data-alpha-note]").hidden=!transparent;
      this.q('[data-key="output.colour"]').disabled=!!this.exporting||this.state.output.background!=="colour";
      this.q('[data-key="output.gifThreshold"]').disabled=!!this.exporting||!transparent;
    }
    sync(){
      this.syncTargets();
      for(const el of this.all("[data-key]")){
        const v=E.get(this.state,el.dataset.key);
        if(el.type==="checkbox")el.checked=!!v;
        else if(el.value!==String(v))el.value=String(v);
        if(el.type==="range"){
          const out=this.q('[data-value="'+el.dataset.key+'"]');
          if(out)out.textContent=String(v)+(el.dataset.unit||"");
        }
      }
      this.syncLayers();
      this.syncTextBackground();this.syncOutput();
      this.q("[data-feedback-warning]").hidden=!this.state.effects.feedback.enabled;
      const play=this.q('[data-action="play"]');play.textContent=this.playing?"Pause":"Play";play.setAttribute("aria-pressed",String(this.playing));
      this.q('[data-action="font"]').disabled=!!this.exporting||this.fontBusy;
      const live=this.liveRecording,manual=this.state.recordMode==="continuous",webm=this.q('[data-action="webm"]');
      webm.disabled=!!this.exporting||!!live||!this.webmMime;webm.textContent=manual?"Record WebM":"WebM";
      const stop=this.q('[data-action="stop-record"]');stop.hidden=!manual;stop.disabled=!live||live.stopping;
      this.q("[data-live-record-time]").hidden=!live;
      this.q("[data-loop-note]").textContent=manual?"Record the live preview, with controls editable, for up to two minutes. Stop to download WebM.":this.state.recordMode==="pingpong"?"Forward and reverse passes · "+(this.state.duration*2)+" s total.":"One pass of the selected loop duration.";
      for(const key of LIVE_LOCKS)this.q('[data-key="'+key+'"]').disabled=!!this.exporting||!!live;
      if(!this.webmMime)this.q('[data-action="webm"]').title="WebM recording is unavailable in this browser. GIF and PNG export still work.";
      const savedFont=this.q('[data-action="project-font"]');savedFont.hidden=!this.pendingProjectFont;savedFont.disabled=!!this.exporting||this.fontBusy;
      if(this.pendingProjectFont)savedFont.textContent="Load "+this.pendingProjectFont;
      for(const name of ["word","colour",...STILL_TYPES,...LOOP_TYPES.filter(type=>type!=="webm"),"save-project","load-project","restart","reset-feedback","route-text","play","arrange","reset-layout"])this.q('[data-action="'+name+'"]').disabled=!!this.exporting;
      for(const name of [...STILL_TYPES,...LOOP_TYPES.filter(type=>type!=="webm"),"load-project"])this.q('[data-action="'+name+'"]').disabled=!!this.exporting||!!live||(manual&&LOOP_TYPES.includes(name));
      this.q("[data-font-name]").textContent=this.state.text.font;
      const link=this.q("[data-font-link]");link.hidden=!E.FONTS.includes(this.state.text.font);
      if(!link.hidden)link.href="https://fonts.google.com/specimen/"+encodeURIComponent(this.state.text.font).replace(/%20/g,"+");
      const m=this.state.mod;
      this.q("[data-wave-curve]").setAttribute("points",Array.from({length:151},(_,i)=>{
        const t=i/150,v=E.wave(m.shapeA,t*m.cyclesA)*(1-m.mix/100)+E.wave(m.shapeB,t*m.cyclesB)*m.mix/100;
        return (i*2)+","+((40-v*m.depth*.35).toFixed(2));
      }).join(" "));
      const rack=this.q("[data-effect-rack]");
      const reorder=this.state.order.some((name,i)=>rack.children[i]?.dataset.effect!==name);
      this.state.order.forEach((name,i)=>{
        const card=rack.querySelector('[data-effect="'+name+'"]');if(reorder)rack.append(card);
        card.querySelector('[data-action="effect-up"]').disabled=!!this.exporting||i===0;
        card.querySelector('[data-action="effect-down"]').disabled=!!this.exporting||i===this.state.order.length-1;
      });
      this.syncPanelTools();this.drawPath();this.mark(true);
    }
    onInput(e){
      if(this.exporting)return;
      const el=e.target,key=el.dataset.key;
      if(el.hasAttribute("data-scrub")){
        this.phase=Number(el.value)/1000%1;this.renderer.reset();this.mark();this.render(false);return;
      }
      if(!key||(this.liveRecording&&LIVE_LOCKS.includes(key)))return;
      const prev=E.get(this.state,key),value=el.type==="checkbox"?el.checked:typeof prev==="number"?Number(el.value):el.value;
      if(typeof prev==="number"&&!Number.isFinite(value))return;
      E.set(this.state,key,value);
      if(key==="text.background")this.state.text.noFill=false;
      if(key==="text.background"||key==="text.noFill")this.syncTextBackground();
      if(key==="resolution"||key==="effects.feedback.enabled"||key==="effects.time.enabled"||key==="output.background"||key==="output.colour")this.renderer.reset();
      if(key==="output.background")this.syncOutput();
      if(key==="xy.mode"){this.selected=-1;this.releaseXY(true);this.gesture=null;}
      if(key==="xy.enabled"&&!value)this.releaseXY(true);
      if(key==="xy.arp.enabled"&&value)this.state.xy.arp.startPhase=this.phase;
      if(key.startsWith("xy.")||key==="duration"||key==="fps"){this.syncXYControls();this.updateCursor();}
      // Do not detach and reappend the effect controls while a slider is being dragged.
      const out=this.q('[data-value="'+key+'"]');if(out)out.textContent=String(value)+(el.dataset.unit||"");
      if(/^[abcd]\.source$/.test(key)||["recordMode","duration","xy.mode","effects.feedback.enabled","mod.shapeA","mod.shapeB","mod.cyclesA","mod.cyclesB","mod.mix","mod.depth"].includes(key))this.sync();
      else this.mark(key.startsWith("text."));
    }
    onClick(e){
      const button=e.target.closest("button[data-action]");if(!button||button.disabled)return;
      const action=button.dataset.action;
      if(action==="stop-record"){this.stopLiveWebm();return;}
      if(action==="cancel-export"){if(this.exporting)this.exporting.cancelled=true;return;}
      if(action==="target-close"){this.targetDialog.close();return;}
      if(this.exporting)return;
      if(action==="target-open")this.openTargetPicker(button.dataset.targetPicker,button);
      else if(action==="target-group")this.selectTargetGroup(button.dataset.group);
      else if(action==="target-select")this.pickTarget(button.dataset.target);
      else if(["word","colour"].includes(action)){shuffleProperty(this.state,action);this.sync();}
      else if(action==="font")this.shuffleFont();
      else if(action==="project-font"&&this.pendingProjectFont)this.shuffleFont(this.pendingProjectFont);
      else if(action==="save-project")this.saveProject();
      else if(action==="load-project")this.q("[data-project-file]").click();
      else if(action==="route-text"){
        const id=this.q("[data-text-route]").value;
        if(this.state.layerOrder.includes(id)){this.state[id].source="text";this.status("Typography routed to channel "+id.toUpperCase()+".");this.sync();}
      }
      else if(action==="add-layer"){
        const id=E.addLayer(this.state);
        if(id){this.clearUpload(id);this.layerCards.get(id).querySelector("details").open=false;this.renderer.reset();this.sync();this.status("Channel "+id.toUpperCase()+" added above the stack.");this.layerCards.get(id).querySelector("[data-layer-grip]").focus();}
      }
      else if(action==="remove-layer"){
        const id=button.closest("[data-layer]").dataset.layer;
        if(E.removeLayer(this.state,id)){this.clearUpload(id);this.renderer.reset();this.sync();this.status("Channel "+id.toUpperCase()+" removed.");}
      }
      else if(action==="layer-up"||action==="layer-down"){
        const id=button.closest("[data-layer]").dataset.layer;
        this.state.layerOrder=moveItem(this.state.layerOrder,id,action==="layer-up"?-1:1);this.renderer.reset();this.sync();
        this.layerCards.get(id).querySelector("[data-layer-grip]").focus();
      }
      else if(action==="play"){if(this.liveRecording)this.stopLiveWebm();this.playing=!this.playing;this.last=this.env.performance.now();this.sync();}
      else if(action==="restart"){this.phase=0;this.state.xy.arp.startPhase=0;this.renderer.reset();this.mark();this.render(false);}
      else if(action==="reset-feedback"){this.renderer.reset();this.mark();this.render(false);this.status("Temporal history cleared.");}
      else if(action==="effect-up"||action==="effect-down"){this.state.order=moveItem(this.state.order,button.closest("[data-effect]").dataset.effect,action==="effect-up"?-1:1);this.renderer.reset();this.sync();}
      else if(action==="xy-latch")this.toggleXYLatch();
      else if(action==="xy-release")this.releaseXY(true);
      else if(action==="xy-path-play")this.toggleXYPath();
      else if(action==="undo-point"||action==="clear-points"){if(action==="undo-point")this.state.xy.points.pop();else this.state.xy.points=[];this.selected=-1;this.sync();}
      else if(action==="arrange"){this.arranging=!this.arranging;if(!this.arranging)this.finishDrag();this.syncPanelTools();}
      else if(action==="free-drag"){
        if(!this.free.canFree())return;
        this.arranging=true;this.finishDrag();this.free.setPreferred(!this.free.preferred);
        this.status(this.free.active?"Free drag · move or resize windows with their handles.":"Docked layout restored.");
      }
      else if(action==="reset-layout"){this.free.reset();for(const p of this.initialPanels)this.panels.append(p);this.syncPanelTools();this.saveImageLayout();this.status("Default window layout restored.");}
      else if(action==="panel-up"||action==="panel-down"){const p=button.closest("[data-panel]"),items=Array.from(this.panels.children),next=moveItem(items,p,action==="panel-up"?-1:1);for(const n of next)this.panels.append(n);this.syncPanelTools();this.saveImageLayout();button.focus();}
      else if([...STILL_TYPES,...LOOP_TYPES].includes(action))this.export(action);
    }
    async shuffleFont(requested=null){
      if(this.fontBusy)return;
      const consent=this.env.HeketroceraCookies;consent?.refresh?.();
      if(consent?.allows("googleFonts")!==true){
        this.q("[data-font-status]").textContent="Allow Google Fonts in Cookie preferences, then press Font again.";
        consent?.openPreferences?.(this.q('[data-action="font"]'));return;
      }
      const font=E.FONTS.includes(requested)?requested:shuffleProperty(this.state,"font"),token=++this.fontEpoch,link=this.doc.createElement("link"),status=this.q("[data-font-status]");
      this.fontBusy=true;this.pendingFontSheet=link;this.sync();status.textContent="Loading "+font+"…";
      link.rel="stylesheet";link.referrerPolicy="no-referrer";link.href="https://fonts.googleapis.com/css2?family="+encodeURIComponent(font).replace(/%20/g,"+")+"&display=swap";
      try{
        const loading=new Promise((resolve,reject)=>{
          link.addEventListener("load",resolve,{once:true});link.addEventListener("error",()=>reject(Error("Stylesheet could not load")),{once:true});
          this.doc.head.append(link);
        });
        const timeout=delay(this.env,10000).then(()=>{throw Error("Font request timed out");});
        await Promise.race([loading,timeout]);
        if(token!==this.fontEpoch||consent.allows("googleFonts")!==true){link.remove();return;}
        const faces=await Promise.race([this.doc.fonts.load('32px "'+font+'"',"Aa"),timeout]);
        if(!faces.length||!faces.some(face=>face.status==="loaded"))throw Error("Typeface was not available");
        if(token!==this.fontEpoch||consent.allows("googleFonts")!==true){link.remove();return;}
        this.fontSheet?.remove();this.fontSheet=link;this.state.text.font=font;this.pendingProjectFont=null;status.textContent="Google Fonts · loaded";this.session?.save();
      }catch(err){link.remove();if(token===this.fontEpoch)status.textContent="Could not load "+font+". Kept the previous typeface; press Font to try another.";}
      finally{if(this.pendingFontSheet===link)this.pendingFontSheet=null;if(token===this.fontEpoch){this.fontBusy=false;this.sync();}}
    }
    async loadImage(input){
      const file=input.files?.[0],id=input.dataset.upload;input.value="";if(!file)return;
      const feedback=this.q('[data-upload-status="'+id+'"]'),label=this.q('[data-upload-name="'+id+'"]'),token=++this.uploadEpoch[id];
      const report=message=>{if(feedback)feedback.textContent=message;this.status(message);};
      if(this.exporting){report("Wait for export to finish before importing "+file.name+".");return;}
      const fail=message=>report("Could not import "+file.name+" · "+message+(this.uploads[id]?" Previous image retained.":""));
      if(!file.size){fail("The file is empty.");return;}
      if(file.size>25*1024*1024){fail("File is "+(file.size/1024/1024).toFixed(1)+" MiB; maximum 25 MiB.");return;}
      if(/^(audio|video)\//.test(file.type||"")){fail("This source accepts still images, not audio or video. Export a PNG, JPEG or WebP frame.");return;}
      report("Decoding "+file.name+"…");
      let url;
      try{
        url=this.env.URL.createObjectURL(file);
        const image=new this.env.Image();
        try{if(image.decode){image.src=url;await image.decode();}else await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});}
        catch{throw Error("The browser could not decode this image format, or the file is damaged. Try PNG, JPEG or WebP.");}
        if(!image.naturalWidth||!image.naturalHeight)throw Error("Image has no readable dimensions.");
        if(image.naturalWidth*image.naturalHeight>40_000_000)throw Error("Image is "+image.naturalWidth+" × "+image.naturalHeight+" pixels; maximum 40 megapixels.");
        if(token!==this.uploadEpoch[id])return;
        // Only publish a decoded image. Exports snapshot the upload references.
        this.uploads[id]=image;(this.projectAssets??={})[id]=file.name;this.session?.save();label.textContent=file.name;this.renderer.reset();report("Loaded "+image.naturalWidth+" × "+image.naturalHeight+" pixels locally.");this.mark();
      }catch(err){if(token===this.uploadEpoch[id])fail(err.message||"Unknown image decoding error.");}
      finally{if(url)this.env.URL.revokeObjectURL(url);}
    }
    saveProject(){
      const document=X.projectData(this.state,this.projectAssets);
      if(this.pendingProjectFont)document.state.text.font=this.pendingProjectFont;
      this.download(new Blob([JSON.stringify(document,null,2)],{type:"application/json"}),"json");
      this.status("Project saved. Uploaded media is not embedded.");
    }
    async loadProject(input){
      const file=input.files?.[0];input.value="";if(!file)return;
      const feedback=this.q("[data-project-upload-status]"),report=message=>{if(feedback)feedback.textContent=message;this.status(message);};
      if(this.exporting||this.liveRecording){report("Stop recording or export before opening "+file.name+".");return;}
      report("Reading "+file.name+"…");
      try{
        if(!file.size)throw Error("The file is empty.");
        if(file.size>1024*1024)throw Error("Project JSON exceeds 1 MiB.");
        let parsed;try{parsed=JSON.parse(await file.text());}catch{throw Error("Invalid JSON. Select a Cabinet project exported as JSON.");}
        const data=X.readProject(parsed,X.rulesFromControls(this.all("[data-key]")));
        if(this.exporting||this.liveRecording){report("Opening cancelled because recording or export started.");return;}
        const savedFont=data.state.text.font,hasFont=savedFont===this.state.text.font&&(!E.FONTS.includes(savedFont)||
          this.fontSheet&&this.env.HeketroceraCookies?.allows("googleFonts")===true);
        this.fontEpoch++;this.pendingFontSheet?.remove();this.pendingFontSheet=null;this.fontBusy=false;
        this.pendingProjectFont=null;
        if(!hasFont){
          this.fontSheet?.remove();this.fontSheet=null;
          if(E.FONTS.includes(savedFont))this.pendingProjectFont=savedFont;
          data.state.text.font=E.defaults().text.font;
        }
        for(const id of E.CHANNEL_IDS)this.clearUpload(id);
        this.projectAssets=data.assets;
        for(const [id,name] of Object.entries(data.assets))this.q('[data-upload-name="'+id+'"]').textContent="Reattach: "+name;
        this.state=data.state;this.playing=false;this.phase=0;this.selected=-1;this.gesture=null;this.xyKeyHeld=false;
        this.renderer.reset();this.updateFontPermission();this.sync();this.render(false);
        this.session?.save();report("Project opened"+(Object.keys(data.assets).length?" · reattach the named media":"")+(this.pendingProjectFont?" · load saved typeface if wanted":"")+".");
      }catch(err){report("Could not open "+file.name+" · "+(err.message||"Invalid JSON")+". Current project retained.");}
    }
    syncPanelTools(){
      const free=this.free.active;
      this.free.setArranging(this.arranging);this.free.setLocked(!!this.exporting);
      this.panels.dataset.arranging=String(this.arranging);
      const arrange=this.q('[data-action="arrange"]'),freeButton=this.q('[data-action="free-drag"]');
      arrange.setAttribute("aria-pressed",String(this.arranging));arrange.textContent=this.arranging?"Done arranging":"Arrange windows";
      freeButton.disabled=!!this.exporting||!this.free.canFree();freeButton.setAttribute("aria-pressed",String(free));
      freeButton.title=this.free.canFree()?"Switch between free-position and docked layouts":"Free drag is available on desktop-width windows.";
      const help=this.q("[data-layout-help]");help.hidden=!this.arranging;
      help.textContent=free?"Drag a window's grip to move it. Drag ↔ to resize it. Arrow keys also work.":"Drag window grips or use the arrow buttons to arrange windows.";
      Array.from(this.panels.children).forEach((p,i)=>{
        p.querySelector(".it-panel-tools").hidden=!this.arranging;
        p.querySelector(".it-panel-header").draggable=this.arranging&&!free&&!this.exporting;
        const up=p.querySelector('[data-action="panel-up"]'),down=p.querySelector('[data-action="panel-down"]'),
          grip=p.querySelector("[data-free-move]"),resize=p.querySelector("[data-free-resize]");
        up.hidden=down.hidden=free;up.disabled=!!this.exporting||i===0;down.disabled=!!this.exporting||i===this.panels.children.length-1;
        grip.draggable=this.arranging&&!free&&!this.exporting;grip.disabled=resize.disabled=!!this.exporting;
        resize.hidden=!free;
      });
    }
    finishDrag(){this.dragPanel=null;for(const p of this.initialPanels)p.classList.remove("it-drag-target");}
    coords(e){
      const rect=this.surface.getBoundingClientRect();
      return {x:E.clamp((e.clientX-rect.left)/rect.width),y:E.clamp(1-(e.clientY-rect.top)/rect.height)};
    }
    nearPoint(pos){
      const rect=this.surface.getBoundingClientRect();let index=-1,best=13;
      this.state.xy.points.forEach((p,i)=>{const d=Math.hypot((p.x-pos.x)*rect.width,(p.y-pos.y)*rect.height);if(d<best){index=i;best=d;}});
      return index;
    }
    beginXYHold(){
      const xy=this.state.xy;if(!xy.enabled||xy.mode!=="pad")return;
      if(!xy.held&&!xy.latched)xy.arp.startPhase=this.phase;
      xy.held=true;
    }
    releaseXY(includeLatch=false){
      const xy=this.state.xy;
      if(this.gesture?.type==="pad"){
        const id=this.gesture.id;this.gesture=null;
        if(this.surface.hasPointerCapture?.(id))this.surface.releasePointerCapture(id);
      }
      this.xyKeyHeld=false;xy.held=false;this.xyLastTap=null;
      if(includeLatch)xy.latched=false;
      this.drawPath();this.mark();
    }
    toggleXYLatch(){
      const xy=this.state.xy;if(this.exporting||!xy.enabled||xy.mode!=="pad")return;
      if(xy.latched){xy.latched=false;}
      else {if(!xy.held)xy.arp.startPhase=this.phase;xy.latched=true;}
      this.xyLastTap=null;this.drawPath();this.mark();
    }
    toggleXYPath(){
      const xy=this.state.xy;
      if(this.exporting||!xy.enabled||xy.mode!=="graph"||!xy.points.length)return;
      xy.graphPlaying=!xy.graphPlaying;this.drawPath();this.mark();
    }
    syncXYControls(){
      const xy=this.state.xy,graph=xy.mode==="graph",locked=!!this.exporting,count=xy.points.length,
        available=xy.enabled&&!locked,hold=xy.held||xy.latched;
      this.q("[data-graph-tools]").hidden=!graph;
      this.q("[data-pad-tools]").hidden=graph;
      const points=this.q("[data-point-count]");points.hidden=!graph;points.textContent=count+" point"+(count===1?"":"s");
      this.q('[data-key="xy.motion"]').disabled=locked||!graph;
      const latch=this.q('[data-action="xy-latch"]');latch.disabled=!available||graph;latch.textContent=xy.latched?"Latch on":"Latch off";latch.setAttribute("aria-pressed",String(xy.latched));
      this.q('[data-action="xy-release"]').disabled=!available||graph||!hold;
      const play=this.q('[data-action="xy-path-play"]'),running=xy.enabled&&count>0&&xy.graphPlaying;
      play.disabled=!available||!graph||!count;play.textContent=running?"Pause path":"Play path";play.setAttribute("aria-pressed",String(running));
      for(const key of ["undo-point","clear-points"])this.q('[data-action="'+key+'"]').disabled=locked||!count;
      for(const el of this.all('[data-key^="xy.arp."]:not([data-key="xy.arp.enabled"])'))el.disabled=locked||!xy.arp.enabled;
      const plan=E.arpPlan(xy.arp),steps=plan.length*plan.cycles,seconds=this.state.duration/steps;
      this.q("[data-xy-arp-info]").textContent=steps+" steps / loop · "+seconds.toFixed(3)+" s / step"+(seconds*this.state.fps<1?" · faster than frame rate":"");
      if(graph){
        this.q("[data-xy-help]").textContent="Click to plot; drag anchors to move. Alt/Option-drag bends a point; Alt-click removes its curve. Edit while running. Space plays or pauses the path.";
        this.surface.setAttribute("aria-label","XY graph. Arrow keys move the selected point; Enter adds one; Alt and arrows bend it; Space toggles path playback.");
      }else{
        this.q("[data-xy-help]").textContent="Enable XY, then hold and drag to modulate. Release returns to the base settings. Double-tap or use Latch to keep playing, including during exports. Space holds; L toggles latch.";
        this.surface.setAttribute("aria-label","XY pad. Hold to modulate; Space holds, L toggles latch, Escape releases. Arrow keys move the pad.");
      }
    }
    pointDown(e){
      if(this.exporting||this.gesture||e.button!==0||e.isPrimary===false)return;
      e.preventDefault();this.surface.focus({preventScroll:true});const pos=this.coords(e),xy=this.state.xy;
      if(xy.mode==="pad"){
        xy.x=pos.x;xy.y=pos.y;this.beginXYHold();
        this.gesture={id:e.pointerId,type:"pad",startX:e.clientX,startY:e.clientY,started:this.env.performance.now(),moved:false};
      }
      else{
        const target=e.target.dataset||{};let index=target.anchor!==undefined?Number(target.anchor):target.handle!==undefined?this.selected:this.nearPoint(pos);
        const isHandle=target.handle!==undefined;
        if(index<0){if(xy.points.length>=32){this.status("The graph supports 32 points.");return;}xy.points.push({...pos});index=xy.points.length-1;this.gesture={id:e.pointerId,type:"move",index,start:pos,moved:false};}
        else this.gesture={id:e.pointerId,type:isHandle||e.altKey?"curve":"move",index,sign:isHandle?Number(target.handle):1,removeOnClick:!isHandle&&e.altKey,start:pos,moved:false};
        this.selected=index;xy.x=pos.x;xy.y=pos.y;
      }
      this.surface.setPointerCapture(e.pointerId);this.drawPath();this.mark();
    }
    pointMove(e){
      const g=this.gesture;if(!g||g.id!==e.pointerId||this.exporting)return;
      const pos=this.coords(e),xy=this.state.xy;xy.x=pos.x;xy.y=pos.y;
      if(g.type==="pad"){
        if(Math.hypot(e.clientX-g.startX,e.clientY-g.startY)>12)g.moved=true;
        this.drawPath();this.mark();return;
      }
      if(Math.hypot(pos.x-(g.start?.x??pos.x),pos.y-(g.start?.y??pos.y))>.004)g.moved=true;
      const point=xy.points[g.index];
      if(point&&g.type==="move"){point.x=pos.x;point.y=pos.y;}
      else if(point&&g.type==="curve"&&g.moved){point.handle={x:(pos.x-point.x)*g.sign,y:(pos.y-point.y)*g.sign};}
      this.drawPath();this.mark();
    }
    pointUp(e){
      const g=this.gesture;if(!g||g.id!==e.pointerId)return;
      if(g.type==="pad"){
        this.gesture=null;const xy=this.state.xy,now=this.env.performance.now(),prior=this.xyLastTap;
        const tap=e.type==="pointerup"&&!g.moved&&now-g.started<350&&xy.enabled&&!this.exporting;
        if(tap&&prior&&now-prior.time<400&&Math.hypot(e.clientX-prior.x,e.clientY-prior.y)<28){
          // Toggle before releasing the hold so a newly latched pattern keeps its clock.
          this.toggleXYLatch();
        }else this.xyLastTap=tap?{time:now,x:e.clientX,y:e.clientY}:null;
        xy.held=this.xyKeyHeld;this.drawPath();this.mark();return;
      }
      if(e.type==="pointerup"&&g.type==="curve"&&!g.moved&&g.removeOnClick&&this.state.xy.points[g.index])delete this.state.xy.points[g.index].handle;
      this.gesture=null;this.drawPath();this.mark();
    }
    keyPoint(e){
      if(this.exporting)return;
      const xy=this.state.xy,delta=e.shiftKey ? .05 : .01,dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key],p=xy.points[this.selected];
      if(xy.mode==="pad"&&[" ","Enter"].includes(e.key)){
        e.preventDefault();if(!e.repeat){this.xyKeyHeld=true;this.beginXYHold();}
      }else if(xy.mode==="pad"&&e.key.toLowerCase()==="l"){
        e.preventDefault();if(!e.repeat)this.toggleXYLatch();return;
      }else if(xy.mode==="pad"&&e.key==="Escape"){
        e.preventDefault();this.releaseXY(true);return;
      }else if(xy.mode==="graph"&&e.key===" "){
        e.preventDefault();if(!e.repeat)this.toggleXYPath();return;
      }else if(dir){
        e.preventDefault();
        if(xy.mode==="graph"&&p&&e.altKey){p.handle??={x:0,y:0};p.handle.x=E.clamp(p.handle.x+dir[0]*delta,-1,1);p.handle.y=E.clamp(p.handle.y+dir[1]*delta,-1,1);}
        else {xy.x=E.clamp(xy.x+dir[0]*delta);xy.y=E.clamp(xy.y+dir[1]*delta);if(xy.mode==="graph"&&p){p.x=E.clamp(p.x+dir[0]*delta);p.y=E.clamp(p.y+dir[1]*delta);xy.x=p.x;xy.y=p.y;}}
      }else if(xy.mode==="graph"&&e.key==="Enter"){e.preventDefault();if(xy.points.length<32){xy.points.push({x:xy.x,y:xy.y});this.selected=xy.points.length-1;}}
      else if(xy.mode==="graph"&&["Backspace","Delete"].includes(e.key)){e.preventDefault();if(this.selected>=0)xy.points.splice(this.selected,1);else xy.points.pop();this.selected=-1;}
      else if(e.key==="Escape")this.selected=-1;
      else return;
      this.drawPath();this.mark();
    }
    keyPointUp(e){
      if(![" ","Enter"].includes(e.key)||!this.xyKeyHeld)return;
      e.preventDefault();this.xyKeyHeld=false;
      if(this.gesture?.type!=="pad")this.state.xy.held=false;
      this.drawPath();this.mark();
    }
    svg(tag,attrs){const el=this.doc.createElementNS(SVG,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el;}
    drawPath(){
      const xy=this.state.xy,points=xy.mode==="graph"?xy.points:[],line=this.q("[data-xy-line]"),group=this.q("[data-xy-points]");
      const coord=p=>p.x*100+","+(1-p.y)*100;
      line.setAttribute("d",points.length?"M"+coord(points[0])+points.slice(1).map((p,i)=>" "+E.path.pathSegmentCommand(points[i],p)).join("")+(points.length>1?" "+E.path.pathSegmentCommand(points.at(-1),points[0]):""):"");
      group.replaceChildren();
      const selected=points[this.selected];
      if(selected?.handle)for(const sign of [-1,1]){
        const h=E.path.pathHandle(selected,sign),x1=selected.x*100,y1=(1-selected.y)*100,x2=h.x*100,y2=(1-h.y)*100;
        if(Math.hypot(x2-x1,y2-y1)<.25)continue;
        group.append(this.svg("line",{class:"path-handle-line",x1,y1,x2,y2}));
        group.append(this.svg("circle",{class:"path-handle",cx:x2,cy:y2,r:1.55,"data-handle":sign}));
      }
      points.forEach((p,i)=>{
        const x=p.x*100,y=(1-p.y)*100;
        group.append(this.svg("circle",{class:i===this.selected?"path-point-selected":"path-point",cx:x,cy:y,r:2.4,"data-anchor":i}));
        const label=this.svg("text",{class:"path-point-label",x:E.clamp(x,2,98),y:E.clamp(y,2,98)});label.textContent=String(i+1);group.append(label);
      });
      this.syncXYControls();this.updateCursor();
    }
    updateCursor(){
      const xy=this.state.xy,p=E.xyPosition(xy,this.phase),cursor=this.q("[data-xy-cursor]"),anchor=this.q("[data-xy-anchor]");
      cursor.setAttribute("cx",String(p.x*100));cursor.setAttribute("cy",String((1-p.y)*100));
      anchor.setAttribute("cx",String(p.baseX*100));anchor.setAttribute("cy",String((1-p.baseY)*100));
      anchor.setAttribute("visibility",p.active&&xy.arp.enabled?"visible":"hidden");
      this.surface.dataset.active=String(p.active);
      this.surface.dataset.latched=String(xy.mode==="pad"&&xy.latched);
      const status=!xy.enabled?"Disabled":xy.mode==="graph"?!xy.points.length?"Plot points":xy.graphPlaying?"Path running":"Path paused":xy.latched?"Latched":xy.held?"Held":"Ready · hold pad";
      const update=(sel,value)=>{const el=this.q(sel);if(el.textContent!==value)el.textContent=value;};
      update("[data-xy-status]",status);
      update("[data-xy-values]","X "+Math.round(p.x*100)+"% · Y "+Math.round(p.y*100)+"%");
      update("[data-xy-step]",p.step?p.step+" / "+p.total+(p.gateOpen?"":" · rest"):"—");
    }
    render(advance){
      const [w,h]=dimensions(this.state);this.renderer.resize(w,h);
      this.renderer.render(this.state,this.phase,advance);
      const t=E.parameters(this.state,this.phase).text;
      if(this.textDirty){E.paintText(this.typeCanvas.getContext("2d"),this.typeCanvas.width,this.typeCanvas.height,this.state.text,0,false);this.textDirty=false;}
      E.paintText(this.animCanvas.getContext("2d"),this.animCanvas.width,this.animCanvas.height,t,this.phase);
      this.q("[data-time]").textContent=(this.phase*this.state.duration).toFixed(2)+" / "+this.state.duration.toFixed(2)+" s";
      this.q("[data-scrub]").value=Math.round(this.phase*1000);this.updateCursor();this.dirty=false;
    }
    tick(now){
      const elapsed=Math.max(0,(now-this.last)/1000);this.last=now;
      if(!this.exporting){
        if(this.playing)this.phase=E.mod(this.phase+elapsed/this.state.duration);
        if(this.dirty||(this.playing&&now-this.lastRender>=1000/this.state.fps-2)){this.render(this.playing);this.lastRender=now;}
      }
      this.updateLiveReadout(now);
      this.env.requestAnimationFrame(t=>this.tick(t));
    }
    lockExport(value){
      for(const el of this.all("[data-key], [data-upload], [data-scrub], [data-text-route], [data-project-file]"))el.disabled=value;
      this.q("[data-export-progress]").hidden=!value;this.q('[data-action="cancel-export"]').hidden=!value;this.sync();
    }
    download(blob,ext){
      const url=this.env.URL.createObjectURL(blob),a=this.doc.createElement("a");a.href=url;a.download="image-toys-"+new Date().toISOString().replace(/[:.]/g,"-")+"."+ext;this.doc.body.append(a);a.click();a.remove();
      this.env.setTimeout(()=>this.env.URL.revokeObjectURL(url),30000);
    }
    async export(type){
      if(this.exporting||this.liveRecording)return;
      if(this.fontBusy){this.status("Wait for the selected font to finish loading.");return;}
      if(this.state.recordMode==="continuous"&&LOOP_TYPES.includes(type)){
        if(type==="webm")return this.startLiveWebm();
        this.status("Choose Linked or Ping-pong for an animated-image export.");return;
      }
      const state=clone(this.state),plan=gifPlan(state),still=STILL_TYPES.includes(type),quality=state.output.quality/100;
      if(!still&&type!=="webm"&&!plan.allowed){this.status("Offline loops are limited to 25 million frame pixels. Reduce resolution, duration or frame rate, or use WebM.");return;}
      if(type==="webm"&&!this.webmMime){this.status("WebM is unavailable in this browser.");return;}
      if(still&&this.dirty)this.render(false);
      const token={cancelled:false};this.exporting=token;this.lockExport(true);this.q("[data-export-progress]").value=0;
      const progress=(n,total)=>{this.q("[data-export-progress]").value=n/total;this.status("Rendering "+type.toUpperCase()+" · "+n+" / "+total+" frames");};
      try{
        let blob;
        if(still){
          let canvas=this.canvas;
          if(type==="jpeg"&&state.output.background==="transparent"){
            canvas=this.doc.createElement("canvas");canvas.width=this.canvas.width;canvas.height=this.canvas.height;
            const ctx=canvas.getContext("2d");ctx.fillStyle="#000000";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(this.canvas,0,0);
          }
          blob=await canvasBlob(canvas,"image/"+type,quality);
          if(type==="webp"&&state.output.background==="transparent"&&containsAlpha(canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data)&&
              !X.webpParts(new Uint8Array(await blob.arrayBuffer()),canvas.width,canvas.height).alpha)throw Error("Browser WebP encoder discarded transparency");
        }else{
          let webmMime=this.webmMime;
          if(type==="webm"&&state.output.background==="transparent"){
            this.status("Checking browser WebM alpha support…");
            if(this.alphaWebmMime===undefined){
              this.alphaWebmMime=null;
              for(const candidate of this.webmCandidates()){
                if(token.cancelled){delete this.alphaWebmMime;break;}
                if(await this.probeWebmAlpha(candidate)){this.alphaWebmMime=candidate;break;}
              }
            }
            webmMime=this.alphaWebmMime;
            if(!webmMime&&!token.cancelled)throw Error("This browser could not verify WebM transparency. Use APNG, animated WebP or a PNG sequence, or choose a solid output background.");
          }
          const canvas=this.doc.createElement("canvas"),renderer=new E.Renderer(canvas,()=>this.doc.createElement("canvas"));
          renderer.uploads={...this.uploads};renderer.resize(plan.w,plan.h);
          const warmup=temporalWarmupCount(state);
          for(let i=warmup;i>0&&!token.cancelled;i--){
            this.status("Preparing time displacement · "+(warmup-i+1)+" / "+warmup);
            renderer.render(state,exportPhase(-i,plan),true,-i/plan.legCount);await delay(this.env);
          }
          if(!token.cancelled&&type==="webm")blob=await this.recordWebm(renderer,state,plan,token,progress,webmMime);
          else if(!token.cancelled){
            const writer=type==="gif"?new E.GifWriter(plan.w,plan.h,100/state.fps,state.output.background==="transparent",state.output.gifThreshold):
              type==="apng"?new X.ApngWriter(plan.w,plan.h,plan.count,state.fps):
              type==="animated-webp"?new X.AnimatedWebpWriter(plan.w,plan.h):new X.ZipWriter();
            for(let i=0;i<plan.count;i++){
              if(token.cancelled)break;
              const frame=renderer.render(state,exportPhase(i,plan),true,i/plan.legCount);
              if(type==="gif")writer.add(frame.data,Math.round((i+1)*100/state.fps)-Math.round(i*100/state.fps));
              else if(type==="apng")await writer.add(frame.data);
              else if(type==="animated-webp"){
                const encoded=await canvasBlob(canvas,"image/webp",quality);
                writer.add(new Uint8Array(await encoded.arrayBuffer()),Math.round((i+1)*1000/state.fps)-Math.round(i*1000/state.fps),state.output.background==="transparent"&&containsAlpha(frame.data));
              }else writer.add("frame-"+String(i+1).padStart(5,"0")+".png",await X.pngFrame(frame.data,plan.w,plan.h));
              progress(i+1,plan.count);await delay(this.env);
            }
            if(!token.cancelled)blob=writer.finish();
          }
        }
        if(token.cancelled)this.status("Export cancelled.");
        else if(blob){this.download(blob,EXTENSIONS[type]);this.status(type.toUpperCase()+" export ready · "+(blob.size/1024/1024).toFixed(2)+" MB"+(!still&&state.effects.feedback.enabled?" · feedback may have a visible loop seam.":"."));}
        else throw Error("No export was produced");
      }catch(err){this.status(token.cancelled?"Export cancelled.":"Export failed: "+(err.message||"Try a smaller output."));}
      finally{this.exporting=null;this.lockExport(false);this.last=this.env.performance.now();this.mark();}
    }
    updateLiveReadout(now=this.env.performance.now()){
      const s=this.liveRecording;if(!s)return;
      const elapsed=s.startedAt===undefined?0:Math.min(LIVE_LIMIT_MS,Math.max(0,now-s.startedAt)),seconds=Math.floor(elapsed/1000);
      this.q("[data-live-record-time]").textContent=(s.stopping?"Finishing…":s.startedAt===undefined?"Preparing…":"● Recording · ")+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0")+" / 2:00";
    }
    async startLiveWebm(){
      if(this.liveRecording||this.exporting||!this.webmMime)return;
      const s={chunks:[],size:0,stopping:false,failed:false};this.liveRecording=s;this.sync();this.updateLiveReadout();
      try{
        let mime=this.webmMime;
        if(this.state.output.background==="transparent"){
          this.status("Checking browser WebM alpha support…");
          if(this.alphaWebmMime===undefined){
            let supported=null;
            for(const candidate of this.webmCandidates()){
              if(await this.probeWebmAlpha(candidate)){supported=candidate;break;}
              if(s.stopping)return;
            }
            if(s.stopping)return;this.alphaWebmMime=supported;
          }
          mime=this.alphaWebmMime;if(!mime)throw Error("This browser could not verify WebM transparency. Choose a solid output background or a linked alpha image export.");
        }
        if(s.stopping||this.liveRecording!==s)return;
        this.render(false);s.stream=this.canvas.captureStream(this.state.fps);
        const recorder=s.recorder=new this.env.MediaRecorder(s.stream,{mimeType:mime,videoBitsPerSecond:4_000_000});
        recorder.ondataavailable=e=>{
          if(e.data?.size){s.chunks.push(e.data);s.size+=e.data.size;}
          if(s.size>LIVE_LIMIT_BYTES)this.stopLiveWebm();
        };
        recorder.onerror=()=>{s.failed=true;this.stopLiveWebm();};
        recorder.onstop=()=>{
          this.env.clearTimeout(s.timer);s.stream.getTracks().forEach(track=>track.stop());
          if(this.liveRecording!==s)return;
          this.liveRecording=null;this.sync();
          if(s.failed||!s.size){this.status("Recording failed or was empty.");return;}
          const blob=new Blob(s.chunks,{type:recorder.mimeType||mime});
          this.download(blob,"webm");this.status("WebM recording ready · "+(blob.size/1024/1024).toFixed(2)+" MB.");
        };
        recorder.start(1000);s.startedAt=this.env.performance.now();this.last=s.startedAt;
        this.playing=true;this.sync();this.status("Recording live preview…");this.updateLiveReadout();
        s.timer=this.env.setTimeout(()=>this.stopLiveWebm(),LIVE_LIMIT_MS);
      }catch(error){
        s.stream?.getTracks().forEach(track=>track.stop());
        if(this.liveRecording===s){this.liveRecording=null;this.status("Recording unavailable: "+error.message);this.sync();}
      }
    }
    stopLiveWebm(){
      const s=this.liveRecording;if(!s||s.stopping)return;s.stopping=true;this.env.clearTimeout(s.timer);
      if(!s.recorder){this.liveRecording=null;this.status("Recording cancelled.");this.sync();return;}
      this.sync();this.updateLiveReadout();
      try{if(s.recorder.state!=="inactive")s.recorder.stop();}
      catch{s.stream?.getTracks().forEach(track=>track.stop());this.liveRecording=null;this.sync();this.status("Recording failed.");}
    }
    async probeWebmAlpha(mime){
      // Only offer transparent video after a real local encode/decode check.
      const canvas=this.doc.createElement("canvas");canvas.width=canvas.height=16;
      const ctx=canvas.getContext("2d");ctx.clearRect(0,0,16,16);ctx.fillStyle="#f00";ctx.fillRect(8,0,8,16);
      let stream,recorder,video,url;
      const timeout=ms=>delay(this.env,ms).then(()=>{throw Error("WebM alpha check timed out");});
      try{
        stream=canvas.captureStream(10);recorder=new this.env.MediaRecorder(stream,{mimeType:mime});
        const chunks=[],finished=new Promise((resolve,reject)=>{recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onstop=()=>resolve(new Blob(chunks,{type:mime}));recorder.onerror=()=>reject(Error("WebM alpha check failed"));});
        finished.catch(()=>{});recorder.start();await delay(this.env,120);
        ctx.fillRect(8,0,8,16);stream.getVideoTracks()[0]?.requestFrame?.();await delay(this.env,150);recorder.stop();
        const blob=await Promise.race([finished,timeout(4000)]);
        video=this.doc.createElement("video");video.muted=true;video.playsInline=true;video.preload="auto";
        const decoded=new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=()=>reject(Error("Could not decode WebM probe"));});
        url=this.env.URL.createObjectURL(blob);video.src=url;video.load();await Promise.race([decoded,timeout(4000)]);
        ctx.clearRect(0,0,16,16);ctx.drawImage(video,0,0);
        const clear=ctx.getImageData(4,8,1,1).data,red=ctx.getImageData(12,8,1,1).data;
        return clear[3]<20&&red[3]>235&&red[0]>120;
      }catch{return false;}
      finally{
        if(recorder&&recorder.state!=="inactive")recorder.stop();for(const track of stream?.getTracks()||[])track.stop();
        if(video){video.removeAttribute("src");video.load();}if(url)this.env.URL.revokeObjectURL(url);
      }
    }
    async recordWebm(renderer,state,plan,token,progress,mime=this.webmMime){
      renderer.render(state,exportPhase(0,plan),true,0);
      const stream=renderer.canvas.captureStream(state.fps),chunks=[];
      let recorder;
      try{
        recorder=new this.env.MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:4_000_000});
        const finished=new Promise((resolve,reject)=>{
          recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
          recorder.onstop=()=>resolve(new Blob(chunks,{type:recorder.mimeType||mime}));
          recorder.onerror=e=>reject(e.error||Error("WebM recorder error"));
        });
        // Attach a rejection handler immediately, even while the loop is scheduling.
        finished.catch(()=>{token.cancelled=true;});
        recorder.start();const start=this.env.performance.now();
        for(let i=0;i<plan.count;i++){
          if(token.cancelled||recorder.state==="inactive")break;
          if(i)renderer.render(state,exportPhase(i,plan),true,i/plan.legCount);
          progress(i+1,plan.count);
          await delay(this.env,Math.max(0,start+(i+1)*1000/state.fps-this.env.performance.now()));
        }
        if(recorder.state!=="inactive")recorder.stop();
        return await finished;
      }finally{
        if(recorder&&recorder.state!=="inactive")recorder.stop();
        for(const track of stream.getTracks())track.stop();
      }
    }
  }
  return {Workspace,shuffleProperty,moveItem,reorderLayer,gifPlan,exportPhase,dimensions,temporalWarmupCount};
});
