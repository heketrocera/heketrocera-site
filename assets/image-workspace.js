/* Free-position layout for Image Toys. Shares the Audio Toys position
   and resize geometry without moving, cloning or restarting live panels. */
(function(root,factory){
  const api=factory(typeof module==="object"&&module.exports?require("./audio-workspace.js"):root.HeketroceraAudioWorkspace);
  if(typeof module==="object"&&module.exports)module.exports=api;else root.ImageToysWorkspace=api;
})(typeof window==="object"?window:globalThis,function(geometry){
  "use strict";
  const {freeBounds,fixedPlace}=geometry,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const STORAGE="heketrocera.image-workspace.layout.v1",SIGNAL_STORAGE="heketrocera.signal-workspace.layout.v1",COMPRESSION_STORAGE="heketrocera.compression-workspace.layout.v1";
  function normaliseLayout(input,ids){
    const order=[],positions={};
    for(const id of [...(Array.isArray(input?.order)?input.order:[]),...ids])if(ids.includes(id)&&!order.includes(id))order.push(id);
    for(const id of ids){
      const p=input?.positions?.[id];if(!p||![p.x,p.y,p.w,p.z].every(Number.isFinite))continue;
      const w=clamp(p.w,0,1);
      positions[id]={x:clamp(p.x,0,1-w),y:clamp(p.y,0,20000),w,z:clamp(Math.round(p.z),1,1000)};
      if(Number.isFinite(p.pixelLeft)&&Number.isFinite(p.pixelWidth)){
        positions[id].pixelLeft=clamp(p.pixelLeft,0,20000);positions[id].pixelWidth=clamp(p.pixelWidth,220,20000);
      }
    }
    return {order,preferred:input?.preferred===true,positions};
  }
  function loadStoredLayout(env,ids,category,key){
    if(env.HeketroceraCookies?.allows(category)!==true)return null;
    try{const raw=env.localStorage.getItem(key);return raw?normaliseLayout(JSON.parse(raw),ids):null;}catch{return null;}
  }
  function saveStoredLayout(env,value,ids,category,key){
    if(env.HeketroceraCookies?.allows(category)!==true)return false;
    try{env.localStorage.setItem(key,JSON.stringify(normaliseLayout(value,ids)));return true;}catch{return false;}
  }
  const loadLayout=(env,ids)=>loadStoredLayout(env,ids,"imageWorkspace",STORAGE),
    saveLayout=(env,value,ids)=>saveStoredLayout(env,value,ids,"imageWorkspace",STORAGE),
    loadSignalLayout=(env,ids)=>loadStoredLayout(env,ids,"signalWorkspace",SIGNAL_STORAGE),
    saveSignalLayout=(env,value,ids)=>saveStoredLayout(env,value,ids,"signalWorkspace",SIGNAL_STORAGE),
    loadCompressionLayout=(env,ids)=>loadStoredLayout(env,ids,"compressionWorkspace",COMPRESSION_STORAGE),
    saveCompressionLayout=(env,value,ids)=>saveStoredLayout(env,value,ids,"compressionWorkspace",COMPRESSION_STORAGE);
  class FreeLayout{
    constructor(grid,env,onChange=()=>{},onPersist=()=>{}){
      this.grid=grid;this.env=env;this.onChange=onChange;this.onPersist=onPersist;this.panels=new Map(Array.from(grid.children,p=>[p.dataset.panel,p]));
      this.positions={};this.active=false;this.preferred=false;this.arranging=false;this.locked=false;this.gesture=null;
      this.grid.dataset.layoutMode="docked";
      for(const [id,panel] of this.panels){
        for(const [key,kind] of [["[data-free-move]","move"],["[data-free-resize]","resize"]]){
          const handle=panel.querySelector(key);
          handle.addEventListener("pointerdown",e=>this.start(e,id,kind,handle));
          handle.addEventListener("pointermove",e=>this.move(e));
          for(const type of ["pointerup","pointercancel","lostpointercapture"])handle.addEventListener(type,e=>{if(this.gesture?.pointerId===e.pointerId)this.finish();});
          handle.addEventListener("keydown",e=>this.key(e,id,kind));
        }
        panel.addEventListener("pointerdown",()=>{if(this.active&&!this.locked)this.bringFront(id);});
      }
      env.addEventListener?.("resize",()=>{this.syncMode();if(this.active)this.apply();});
      if(env.ResizeObserver){
        this.observer=new env.ResizeObserver(()=>{
          if(!this.active)return;
          if(this.appliedWidth!==this.width())this.apply();else this.updateHeight();
        });
        this.observer.observe(grid);for(const panel of this.panels.values())this.observer.observe(panel);
      }
    }
    restore(layout){this.positions=layout.positions;this.preferred=layout.preferred;this.syncMode();}
    canFree(){return (this.env.innerWidth??0)>=1024;}
    width(){return Math.max(1,this.grid.clientWidth||this.grid.getBoundingClientRect().width);}
    setArranging(value){this.arranging=!!value;if(!this.arranging)this.finish();}
    setLocked(value){this.locked=!!value;if(this.locked)this.finish();}
    setPreferred(value){this.preferred=!!value;this.syncMode();this.onPersist();}
    syncMode(){
      const next=this.preferred&&this.canFree();
      if(next&&!this.active)this.enter();
      else if(!next&&this.active)this.exit();
      this.onChange();
    }
    measure(){
      const rect=this.grid.getBoundingClientRect(),width=this.width(),out={};
      Array.from(this.grid.children).forEach((panel,i)=>{
        if(panel.hidden)return;const id=panel.dataset.panel,b=panel.getBoundingClientRect();
        out[id]=fixedPlace({z:i+1},width,b.left-rect.left,b.top-rect.top,b.width,id);
      });
      return out;
    }
    enter(){
      this.positions={...this.measure(),...this.positions};this.active=true;
      this.grid.dataset.layoutMode="free";this.apply();
    }
    exit(){
      this.finish();this.active=false;this.grid.dataset.layoutMode="docked";
      this.grid.style.height="";
      for(const panel of this.panels.values())for(const key of ["left","top","width","zIndex"])panel.style[key]="";
    }
    reset(){this.finish();this.preferred=false;this.positions={};if(this.active)this.exit();this.onChange();}
    applyPanel(id){
      const p=this.positions[id],panel=this.panels.get(id);if(!p||!panel||panel.hidden)return;
      const b=freeBounds(p,this.width());
      Object.assign(panel.style,{left:b.left+"px",top:b.top+"px",width:b.width+"px",zIndex:String(b.z)});
    }
    apply(){
      if(!this.active)return;
      this.appliedWidth=this.width();
      for(const id of this.panels.keys())this.applyPanel(id);
      this.updateHeight();
    }
    updateHeight(){
      if(!this.active)return;
      let height=360;
      for(const [id,panel] of this.panels)if(!panel.hidden)height=Math.max(height,(this.positions[id]?.y??0)+panel.offsetHeight+20);
      const h=Math.ceil(height)+"px";if(this.grid.style.height!==h)this.grid.style.height=h;
    }
    bringFront(id){
      if(!this.active||!this.positions[id])return;
      const order=Object.keys(this.positions).sort((a,b)=>this.positions[a].z-this.positions[b].z);
      if(order.at(-1)===id)return;
      order.splice(order.indexOf(id),1);order.push(id);
      order.forEach((key,i)=>{this.positions[key].z=i+1;this.panels.get(key).style.zIndex=String(i+1);});this.onPersist();
    }
    start(e,id,kind,handle){
      if(!this.active||!this.arranging||this.locked||this.gesture||e.isPrimary===false||e.button!==0)return;
      e.preventDefault();e.stopPropagation();handle.focus({preventScroll:true});this.bringFront(id);
      const panel=this.panels.get(id),rect=panel.getBoundingClientRect(),b=freeBounds(this.positions[id],this.width());
      this.gesture={id,kind,handle,pointerId:e.pointerId,grabX:e.clientX-rect.left,grabY:e.clientY-rect.top,
        edgeOffset:rect.right-e.clientX,left:b.left,top:b.top,x:e.clientX,y:e.clientY};
      panel.classList.add("it-free-moving");handle.setPointerCapture?.(e.pointerId);this.autoScroll();
    }
    move(e){
      const g=this.gesture;if(!g||g.pointerId!==e.pointerId)return;
      e.preventDefault();g.x=e.clientX;g.y=e.clientY;this.position(g);
    }
    position(g){
      const rect=this.grid.getBoundingClientRect(),width=this.width(),p=this.positions[g.id],b=freeBounds(p,width);
      if(g.kind==="move")this.positions[g.id]=fixedPlace(p,width,g.x-rect.left-g.grabX,g.y-rect.top-g.grabY,b.width,g.id);
      else{
        const w=clamp(g.x-rect.left-g.left+g.edgeOffset,Math.min(220,width),Math.max(Math.min(220,width),width-g.left));
        this.positions[g.id]=fixedPlace(p,width,g.left,g.top,w,g.id);
      }
      this.applyPanel(g.id);this.updateHeight();
    }
    autoScroll(){
      if(!this.gesture||!this.env.requestAnimationFrame)return;
      this.scrollFrame=this.env.requestAnimationFrame(()=>{
        const g=this.gesture;if(!g)return;const h=this.env.innerHeight||0;
        const speed=g.y<55?-Math.min(20,55-g.y):g.y>h-55?Math.min(20,g.y-h+55):0;
        if(speed&&this.env.scrollBy){this.env.scrollBy(0,speed);this.position(g);}this.autoScroll();
      });
    }
    finish(){
      const g=this.gesture;if(!g)return;
      this.gesture=null;this.panels.get(g.id).classList.remove("it-free-moving");this.env.cancelAnimationFrame?.(this.scrollFrame);
      try{if(g.handle.hasPointerCapture?.(g.pointerId))g.handle.releasePointerCapture(g.pointerId);}catch{}
      this.onPersist();
    }
    key(e,id,kind){
      if(!this.active||!this.arranging||this.locked||!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;
      e.preventDefault();const step=e.shiftKey?40:10,width=this.width(),p=this.positions[id],b=freeBounds(p,width);
      this.bringFront(id);
      if(kind==="resize"){
        const delta=e.key==="ArrowLeft"||e.key==="ArrowDown"?-step:step;
        this.positions[id]=fixedPlace(p,width,b.left,b.top,clamp(b.width+delta,Math.min(220,width),width-b.left),id);
      }else{
        const x=e.key==="ArrowLeft"?-step:e.key==="ArrowRight"?step:0,y=e.key==="ArrowUp"?-step:e.key==="ArrowDown"?step:0;
        this.positions[id]=fixedPlace(p,width,b.left+x,b.top+y,b.width,id);
      }
      this.apply();this.onPersist();
    }
  }
  // Modeless auxiliary window: fixed to the visible viewport, with the
  // same grip/width controls as free-position instruments.
  class FloatingWindow{
    constructor(panel,env){
      this.panel=panel;this.env=env;this.bounds=null;this.gesture=null;
      for(const [sel,kind] of [["[data-target-move]","move"],["[data-target-resize]","resize"]]){
        const handle=panel.querySelector(sel);
        handle.addEventListener("pointerdown",e=>this.start(e,kind,handle));
        handle.addEventListener("pointermove",e=>this.move(e));
        for(const type of ["pointerup","pointercancel","lostpointercapture"])handle.addEventListener(type,e=>{if(this.gesture?.id===e.pointerId)this.finish();});
        handle.addEventListener("keydown",e=>this.key(e,kind));
      }
      const title=panel.querySelector(".it-target-dialog-head");
      title.addEventListener("pointerdown",e=>{if(!e.target.closest("button"))this.start(e,"move",title);});
      title.addEventListener("pointermove",e=>this.move(e));
      for(const type of ["pointerup","pointercancel","lostpointercapture"])title.addEventListener(type,e=>{if(this.gesture?.id===e.pointerId)this.finish();});
      env.addEventListener?.("resize",()=>this.fit());
      env.addEventListener?.("blur",()=>this.finish());
    }
    viewport(){return {w:Math.max(1,this.env.innerWidth||1),h:Math.max(1,this.env.innerHeight||1)};}
    place(left,top,width){
      const {w,h}=this.viewport(),margin=Math.min(8,w/4,h/4),available=Math.max(1,w-2*margin);
      width=clamp(width,Math.min(330,available),available);
      this.panel.style.width=width+"px";
      const height=Math.min(this.panel.getBoundingClientRect().height,Math.max(1,h-2*margin));
      left=clamp(left,margin,Math.max(margin,w-margin-width));
      top=clamp(top,margin,Math.max(margin,h-margin-height));
      this.bounds={left,top,width};Object.assign(this.panel.style,{left:left+"px",top:top+"px"});
    }
    open(opener){
      if(!this.panel.open)this.panel.show();
      if(this.bounds){this.fit();return;}
      const {w,h}=this.viewport(),width=Math.min(560,w-16),r=opener?.getBoundingClientRect();
      // Open beside the trigger where feasible, leaving the rest of the
      // workstation uncovered; retain the user's position on later opens.
      const left=r?(r.right+width+16<=w?r.right+8:r.left-width-8>=8?r.left-width-8:(w-width)/2):(w-width)/2;
      this.place(left,r?Math.min(r.top,h*.25):h*.12,width);
    }
    fit(){if(this.panel.open&&this.bounds)this.place(this.bounds.left,this.bounds.top,this.bounds.width);}
    start(e,kind,handle){
      if(!this.panel.open||this.gesture||e.isPrimary===false||e.button!==0)return;
      e.preventDefault();e.stopPropagation();
      const r=this.panel.getBoundingClientRect();
      this.gesture={id:e.pointerId,kind,handle,left:r.left,top:r.top,width:r.width,x:e.clientX,y:e.clientY};
      this.panel.classList.add("it-free-moving");handle.setPointerCapture?.(e.pointerId);
    }
    move(e){
      const g=this.gesture;if(!g||e.pointerId!==g.id)return;e.preventDefault();e.stopPropagation();
      const dx=e.clientX-g.x,dy=e.clientY-g.y;
      if(g.kind==="move")this.place(g.left+dx,g.top+dy,g.width);
      else this.place(g.left,g.top,g.width+dx);
    }
    finish(){
      const g=this.gesture;if(!g)return;this.gesture=null;this.panel.classList.remove("it-free-moving");
      try{if(g.handle.hasPointerCapture?.(g.id))g.handle.releasePointerCapture(g.id);}catch{}
    }
    key(e,kind){
      if(!this.panel.open||!this.bounds||!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;
      e.preventDefault();e.stopPropagation?.();const {left,top,width}=this.bounds,step=e.shiftKey?40:10,
        dx=e.key==="ArrowLeft"?-step:e.key==="ArrowRight"?step:0,dy=e.key==="ArrowUp"?-step:e.key==="ArrowDown"?step:0;
      if(kind==="move")this.place(left+dx,top+dy,width);else this.place(left,top,width+(dx||dy));
    }
  }
  return {FreeLayout,FloatingWindow,STORAGE,SIGNAL_STORAGE,COMPRESSION_STORAGE,normaliseLayout,loadLayout,saveLayout,loadSignalLayout,saveSignalLayout,loadCompressionLayout,saveCompressionLayout};
});
