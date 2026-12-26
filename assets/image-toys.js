/* Browser controller: independent typography, dock rearrangement, loop transport and exports. */
(function(root,factory){
  const api=factory(typeof module==="object"&&module.exports?require("./image-toys-engine.js"):root.ImageToysEngine);
  if(typeof module==="object"&&module.exports)module.exports=api;
  else if(root.document.querySelector("[data-image-toys]"))new api.Workspace(root.document.querySelector("[data-image-toys]"),root);
})(typeof window==="object"?window:globalThis,function(E){
  "use strict";
  const SVG="http://www.w3.org/2000/svg",delay=(env,ms=0)=>new Promise(resolve=>env.setTimeout(resolve,ms));
  const dimensions=s=>String(s.resolution).split("x").map(Number);
  const clone=s=>JSON.parse(JSON.stringify(s));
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
  function gifPlan(s){
    const [w,h]=dimensions(s),count=Math.round(s.duration*s.fps);
    return {w,h,count,allowed:w*h*count<=25_000_000};
  }
  class Workspace{
    constructor(root,env){
      this.root=root;this.env=env;this.doc=root.ownerDocument;this.state=E.defaults();this.playing=!env.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      this.phase=0;this.last=env.performance.now();this.lastRender=-Infinity;this.dirty=true;this.textDirty=true;this.exporting=null;
      this.q=sel=>root.querySelector(sel);this.all=sel=>Array.from(root.querySelectorAll(sel));
      this.canvas=this.q("[data-preview]");this.typeCanvas=this.q("[data-type-preview]");this.animCanvas=this.q("[data-animation-preview]");
      this.renderer=new E.Renderer(this.canvas,()=>this.doc.createElement("canvas"));
      this.uploads=this.renderer.uploads;this.uploadEpoch={a:0,b:0};this.fontEpoch=0;this.fontBusy=false;this.fontSheet=null;this.selected=-1;this.gesture=null;
      this.panels=this.q("[data-panels]");this.initialPanels=Array.from(this.panels.children);this.arranging=false;this.dragPanel=null;
      for(const select of this.all("[data-targets]"))for(const [value,[name]] of Object.entries(E.TARGETS)){
        const opt=this.doc.createElement("option");opt.value=value;opt.textContent=name;select.append(opt);
      }
      root.addEventListener("input",e=>this.onInput(e));root.addEventListener("click",e=>this.onClick(e));
      for(const input of this.all("[data-upload]"))input.addEventListener("change",()=>this.loadImage(input));
      this.surface=this.q("[data-xy-surface]");
      this.surface.addEventListener("pointerdown",e=>this.pointDown(e));
      this.surface.addEventListener("pointermove",e=>this.pointMove(e));
      for(const name of ["pointerup","pointercancel","lostpointercapture"])this.surface.addEventListener(name,e=>this.pointUp(e));
      this.surface.addEventListener("keydown",e=>this.keyPoint(e));
      for(const panel of this.initialPanels){
        const title=panel.querySelector(".it-panel-header");
        title.addEventListener("dragstart",e=>{if(!this.arranging||this.exporting){e.preventDefault();return;}this.dragPanel=panel;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",panel.dataset.panel);});
        title.addEventListener("dragend",()=>this.finishDrag());
        panel.addEventListener("dragover",e=>{if(this.dragPanel&&this.dragPanel!==panel){e.preventDefault();e.dataTransfer.dropEffect="move";panel.classList.add("it-drag-target");}});
        panel.addEventListener("dragleave",e=>{if(!panel.contains(e.relatedTarget))panel.classList.remove("it-drag-target");});
        panel.addEventListener("drop",e=>{if(this.dragPanel&&this.dragPanel!==panel){e.preventDefault();const before=e.clientY<panel.getBoundingClientRect().top+panel.getBoundingClientRect().height/2;this.panels.insertBefore(this.dragPanel,before?panel:panel.nextElementSibling);this.finishDrag();this.syncPanelTools();}});
      }
      this.webmMime=this.detectWebm();this.sync();this.render(false);
      this.doc.fonts?.ready.then(()=>this.mark(true)).catch(()=>{});
      this.env.requestAnimationFrame(now=>this.tick(now));
    }
    detectWebm(){
      if(!this.env.MediaRecorder||typeof this.canvas.captureStream!=="function")return null;
      return ["video/webm;codecs=vp9","video/webm;codecs=vp8","video/webm"].find(m=>this.env.MediaRecorder.isTypeSupported?.(m))||null;
    }
    status(message){this.q("[data-status]").textContent=message;}
    mark(text=false){this.dirty=true;this.textDirty||=text;}
    sync(){
      for(const el of this.all("[data-key]")){
        const v=E.get(this.state,el.dataset.key);
        if(el.type==="checkbox")el.checked=!!v;
        else if(el.value!==String(v))el.value=String(v);
        if(el.type==="range"){
          const out=this.q('[data-value="'+el.dataset.key+'"]');
          if(out)out.textContent=String(v)+(el.dataset.unit||"");
        }
      }
      for(const id of ["a","b"]){
        this.q('[data-upload-wrap="'+id+'"]').hidden=this.state[id].source!=="image";
        for(const key of ["frequency","distortion","angle","cycles"])this.q('[data-key="'+id+"."+key+'"]').disabled=!!this.exporting||["text","image","solid"].includes(this.state[id].source);
      }
      this.q("[data-feedback-warning]").hidden=!this.state.effects.feedback.enabled;
      this.q("[data-graph-tools]").hidden=this.state.xy.mode!=="graph";
      this.q("[data-point-count]").textContent=this.state.xy.points.length+" point"+(this.state.xy.points.length===1?"":"s");
      this.q('[data-key="xy.motion"]').disabled=!!this.exporting||this.state.xy.mode!=="graph";
      this.q("[data-xy-help]").textContent=this.state.xy.mode==="graph"?"Click to plot; drag anchors to move. Alt/Option-drag bends a point; Alt-click removes its curve. Edit during playback.":"Drag to assign horizontal and vertical values. Enable XY modulation to apply them.";
      this.q('[data-action="undo-point"]').disabled=!!this.exporting||!this.state.xy.points.length;
      this.q('[data-action="clear-points"]').disabled=!!this.exporting||!this.state.xy.points.length;
      const play=this.q('[data-action="play"]');play.textContent=this.playing?"Pause":"Play";play.setAttribute("aria-pressed",String(this.playing));
      this.q('[data-action="font"]').disabled=!!this.exporting||this.fontBusy;
      this.q('[data-action="webm"]').disabled=!!this.exporting||!this.webmMime;
      if(!this.webmMime)this.q('[data-action="webm"]').title="WebM recording is unavailable in this browser. GIF and PNG export still work.";
      for(const name of ["word","colour","png","gif","restart","reset-feedback","text-a","text-b","play","arrange","reset-layout"])this.q('[data-action="'+name+'"]').disabled=!!this.exporting;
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
      if(!key)return;
      const prev=E.get(this.state,key),value=el.type==="checkbox"?el.checked:typeof prev==="number"?Number(el.value):el.value;
      if(typeof prev==="number"&&!Number.isFinite(value))return;
      E.set(this.state,key,value);
      if(key==="resolution"||key==="effects.feedback.enabled")this.renderer.reset();
      if(key==="xy.mode")this.selected=-1;
      // Do not detach and reappend the effect controls while a slider is being dragged.
      const out=this.q('[data-value="'+key+'"]');if(out)out.textContent=String(value)+(el.dataset.unit||"");
      if(["a.source","b.source","xy.mode","effects.feedback.enabled","mod.shapeA","mod.shapeB","mod.cyclesA","mod.cyclesB","mod.mix","mod.depth"].includes(key))this.sync();
      else this.mark(key.startsWith("text."));
    }
    onClick(e){
      const button=e.target.closest("button[data-action]");if(!button||button.disabled)return;
      const action=button.dataset.action;
      if(action==="cancel-export"){if(this.exporting)this.exporting.cancelled=true;return;}
      if(this.exporting)return;
      if(["word","colour"].includes(action)){shuffleProperty(this.state,action);this.sync();}
      else if(action==="font")this.shuffleFont();
      else if(action==="text-a"||action==="text-b"){const id=action.slice(-1);this.state[id].source="text";this.state.blend=id==="a"?0:100;this.state.blendMode="mix";this.status("Typography routed to channel "+id.toUpperCase()+".");this.sync();}
      else if(action==="play"){this.playing=!this.playing;this.last=this.env.performance.now();this.sync();}
      else if(action==="restart"){this.phase=0;this.renderer.reset();this.mark();this.render(false);}
      else if(action==="reset-feedback"){this.renderer.reset();this.mark();this.render(false);}
      else if(action==="effect-up"||action==="effect-down"){this.state.order=moveItem(this.state.order,button.closest("[data-effect]").dataset.effect,action==="effect-up"?-1:1);this.renderer.reset();this.sync();}
      else if(action==="undo-point"||action==="clear-points"){if(action==="undo-point")this.state.xy.points.pop();else this.state.xy.points=[];this.selected=-1;this.sync();}
      else if(action==="arrange"){this.arranging=!this.arranging;this.syncPanelTools();}
      else if(action==="reset-layout"){for(const p of this.initialPanels)this.panels.append(p);this.syncPanelTools();}
      else if(action==="panel-up"||action==="panel-down"){const p=button.closest("[data-panel]"),items=Array.from(this.panels.children),next=moveItem(items,p,action==="panel-up"?-1:1);for(const n of next)this.panels.append(n);this.syncPanelTools();button.focus();}
      else if(["png","gif","webm"].includes(action))this.export(action);
    }
    async shuffleFont(){
      if(this.fontBusy)return;
      const font=shuffleProperty(this.state,"font"),token=++this.fontEpoch,link=this.doc.createElement("link"),status=this.q("[data-font-status]");
      this.fontBusy=true;this.sync();status.textContent="Loading "+font+"…";
      link.rel="stylesheet";link.referrerPolicy="no-referrer";link.href="https://fonts.googleapis.com/css2?family="+encodeURIComponent(font).replace(/%20/g,"+")+"&display=swap";
      try{
        const loading=new Promise((resolve,reject)=>{
          link.addEventListener("load",resolve,{once:true});link.addEventListener("error",()=>reject(Error("Stylesheet could not load")),{once:true});
          this.doc.head.append(link);
        });
        const timeout=delay(this.env,10000).then(()=>{throw Error("Font request timed out");});
        await Promise.race([loading,timeout]);
        const faces=await Promise.race([this.doc.fonts.load('32px "'+font+'"',"Aa"),timeout]);
        if(!faces.length||!faces.some(face=>face.status==="loaded"))throw Error("Typeface was not available");
        if(token!==this.fontEpoch)return;
        this.fontSheet?.remove();this.fontSheet=link;this.state.text.font=font;status.textContent="Google Fonts · loaded";
      }catch(err){link.remove();status.textContent="Could not load "+font+". Kept the previous typeface; press Font to try another.";}
      finally{if(token===this.fontEpoch){this.fontBusy=false;this.sync();}}
    }
    async loadImage(input){
      const file=input.files?.[0],id=input.dataset.upload;if(!file||this.exporting)return;
      const token=++this.uploadEpoch[id],label=this.q('[data-upload-name="'+id+'"]');
      if(file.size>25*1024*1024){this.status("Choose an image smaller than 25 MB.");return;}
      const url=this.env.URL.createObjectURL(file);
      try{
        const image=new this.env.Image();
        if(image.decode){image.src=url;await image.decode();}else await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});
        if(image.naturalWidth*image.naturalHeight>40_000_000)throw Error("Image exceeds 40 megapixels");
        if(token!==this.uploadEpoch[id])return;
        // Only publish a decoded image. Animation exports snapshot the upload references.
        this.uploads[id]=image;label.textContent=file.name;this.renderer.reset();if(!this.exporting)this.status("Image loaded locally into channel "+id.toUpperCase()+".");this.mark();
      }catch(err){if(token===this.uploadEpoch[id])this.status("Could not open that image. Try a PNG, JPEG or WebP.");}
      finally{this.env.URL.revokeObjectURL(url);}
    }
    syncPanelTools(){
      this.panels.dataset.arranging=String(this.arranging);this.q('[data-action="arrange"]').setAttribute("aria-pressed",String(this.arranging));
      Array.from(this.panels.children).forEach((p,i)=>{
        p.querySelector(".it-panel-tools").hidden=!this.arranging;
        p.querySelector(".it-panel-header").draggable=this.arranging&&!this.exporting;
        p.querySelector('[data-action="panel-up"]').disabled=!!this.exporting||i===0;
        p.querySelector('[data-action="panel-down"]').disabled=!!this.exporting||i===this.panels.children.length-1;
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
    pointDown(e){
      if(this.exporting||e.button!==0||e.isPrimary===false)return;
      e.preventDefault();this.surface.focus({preventScroll:true});const pos=this.coords(e),xy=this.state.xy;
      if(xy.mode==="pad"){xy.x=pos.x;xy.y=pos.y;this.gesture={id:e.pointerId,type:"pad"};}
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
      if(Math.hypot(pos.x-(g.start?.x??pos.x),pos.y-(g.start?.y??pos.y))>.004)g.moved=true;
      const point=xy.points[g.index];
      if(point&&g.type==="move"){point.x=pos.x;point.y=pos.y;}
      else if(point&&g.type==="curve"&&g.moved){point.handle={x:(pos.x-point.x)*g.sign,y:(pos.y-point.y)*g.sign};}
      this.drawPath();this.mark();
    }
    pointUp(e){
      const g=this.gesture;if(!g||g.id!==e.pointerId)return;
      if(e.type==="pointerup"&&g.type==="curve"&&!g.moved&&g.removeOnClick&&this.state.xy.points[g.index])delete this.state.xy.points[g.index].handle;
      this.gesture=null;this.drawPath();this.mark();
    }
    keyPoint(e){
      if(this.exporting)return;
      const xy=this.state.xy,delta=e.shiftKey ? .05 : .01,dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key],p=xy.points[this.selected];
      if(dir){
        e.preventDefault();
        if(xy.mode==="graph"&&p&&e.altKey){p.handle??={x:0,y:0};p.handle.x=E.clamp(p.handle.x+dir[0]*delta,-1,1);p.handle.y=E.clamp(p.handle.y+dir[1]*delta,-1,1);}
        else {xy.x=E.clamp(xy.x+dir[0]*delta);xy.y=E.clamp(xy.y+dir[1]*delta);if(xy.mode==="graph"&&p){p.x=E.clamp(p.x+dir[0]*delta);p.y=E.clamp(p.y+dir[1]*delta);xy.x=p.x;xy.y=p.y;}}
      }else if(xy.mode==="graph"&&e.key==="Enter"){e.preventDefault();if(xy.points.length<32){xy.points.push({x:xy.x,y:xy.y});this.selected=xy.points.length-1;}}
      else if(xy.mode==="graph"&&["Backspace","Delete"].includes(e.key)){e.preventDefault();if(this.selected>=0)xy.points.splice(this.selected,1);else xy.points.pop();this.selected=-1;}
      else if(e.key==="Escape")this.selected=-1;
      else return;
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
        const h=E.path.pathHandle(selected,sign);group.append(this.svg("line",{x1:selected.x*100,y1:(1-selected.y)*100,x2:h.x*100,y2:(1-h.y)*100,stroke:"#b5a17c","stroke-width":.45,"stroke-dasharray":"1 1"}));
        group.append(this.svg("circle",{cx:h.x*100,cy:(1-h.y)*100,r:1.7,fill:"#c1a86a","data-handle":sign}));
      }
      points.forEach((p,i)=>group.append(this.svg("circle",{cx:p.x*100,cy:(1-p.y)*100,r:i===this.selected?2.1:1.6,fill:i===this.selected?"#ffffff":"#d5a84e",stroke:"#3e2c14","stroke-width":.4,"data-anchor":i})));
      this.q("[data-point-count]").textContent=xy.points.length+" point"+(xy.points.length===1?"":"s");
      for(const key of ["undo-point","clear-points"])this.q('[data-action="'+key+'"]').disabled=!!this.exporting||!xy.points.length;
      this.updateCursor();
    }
    updateCursor(){
      const xy=this.state.xy,p=xy.mode==="graph"?E.path.pathPosition(xy.points,this.phase,xy.motion)||xy:xy,cursor=this.q("[data-xy-cursor]");
      cursor.setAttribute("cx",String(p.x*100));cursor.setAttribute("cy",String((1-p.y)*100));
      cursor.setAttribute("pointer-events","none");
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
      this.env.requestAnimationFrame(t=>this.tick(t));
    }
    lockExport(value){
      for(const el of this.all("[data-key], [data-upload], [data-scrub]"))el.disabled=value;
      this.q("[data-export-progress]").hidden=!value;this.q('[data-action="cancel-export"]').hidden=!value;this.sync();
    }
    download(blob,ext){
      const url=this.env.URL.createObjectURL(blob),a=this.doc.createElement("a");a.href=url;a.download="image-toys-"+new Date().toISOString().replace(/[:.]/g,"-")+"."+ext;this.doc.body.append(a);a.click();a.remove();
      this.env.setTimeout(()=>this.env.URL.revokeObjectURL(url),30000);
    }
    async export(type){
      if(this.exporting)return;
      if(this.fontBusy){this.status("Wait for the selected font to finish loading.");return;}
      const state=clone(this.state),plan=gifPlan(state);
      if(type==="gif"&&!plan.allowed){this.status("GIF is limited to 25 million frame pixels. Reduce the resolution, duration or frame rate, or use WebM.");return;}
      if(type==="webm"&&!this.webmMime){this.status("WebM is unavailable in this browser.");return;}
      if(type==="png"&&this.dirty)this.render(false);
      const token={cancelled:false};this.exporting=token;this.lockExport(true);this.q("[data-export-progress]").value=0;
      const progress=(n,total)=>{this.q("[data-export-progress]").value=n/total;this.status("Rendering "+type.toUpperCase()+" · "+n+" / "+total+" frames");};
      try{
        let blob;
        if(type==="png"){blob=await new Promise((resolve,reject)=>this.canvas.toBlob(b=>b?resolve(b):reject(Error("PNG creation failed")),"image/png"));}
        else{
          const canvas=this.doc.createElement("canvas"),renderer=new E.Renderer(canvas,()=>this.doc.createElement("canvas"));
          renderer.uploads={...this.uploads};renderer.resize(plan.w,plan.h);
          if(type==="gif"){
            const writer=new E.GifWriter(plan.w,plan.h,100/state.fps);
            for(let i=0;i<plan.count;i++){
              if(token.cancelled)break;
              const frame=renderer.render(state,i/plan.count);
              writer.add(frame.data,Math.round((i+1)*100/state.fps)-Math.round(i*100/state.fps));
              progress(i+1,plan.count);await delay(this.env);
            }
            if(!token.cancelled)blob=writer.finish();
          }else blob=await this.recordWebm(renderer,state,plan,token,progress);
        }
        if(token.cancelled)this.status("Export cancelled.");
        else if(blob){this.download(blob,type);this.status(type.toUpperCase()+" export ready · "+(blob.size/1024/1024).toFixed(2)+" MB"+(type!=="png"&&state.effects.feedback.enabled?" · feedback may have a visible loop seam.":"."));}
        else throw Error("No export was produced");
      }catch(err){this.status("Export failed: "+(err.message||"Try a smaller output."));}
      finally{this.exporting=null;this.lockExport(false);this.last=this.env.performance.now();this.mark();}
    }
    async recordWebm(renderer,state,plan,token,progress){
      renderer.render(state,0);
      const stream=renderer.canvas.captureStream(state.fps),chunks=[];
      let recorder;
      try{
        recorder=new this.env.MediaRecorder(stream,{mimeType:this.webmMime,videoBitsPerSecond:4_000_000});
        const finished=new Promise((resolve,reject)=>{
          recorder.ondataavailable=e=>{if(e.data?.size)chunks.push(e.data);};
          recorder.onstop=()=>resolve(new Blob(chunks,{type:recorder.mimeType||this.webmMime}));
          recorder.onerror=e=>reject(e.error||Error("WebM recorder error"));
        });
        // Attach a rejection handler immediately, even while the loop is scheduling.
        finished.catch(()=>{token.cancelled=true;});
        recorder.start();const start=this.env.performance.now();
        for(let i=0;i<plan.count;i++){
          if(token.cancelled||recorder.state==="inactive")break;
          if(i)renderer.render(state,i/plan.count);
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
  return {Workspace,shuffleProperty,moveItem,gifPlan,dimensions};
});
