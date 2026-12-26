/* Free-position layout for Image Toys. Shares the Audio Toys position
   and resize geometry without moving, cloning or restarting live panels. */
(function(root,factory){
  const api=factory(typeof module==="object"&&module.exports?require("./audio-workspace.js"):root.HeketroceraAudioWorkspace);
  if(typeof module==="object"&&module.exports)module.exports=api;else root.ImageToysWorkspace=api;
})(typeof window==="object"?window:globalThis,function(geometry){
  "use strict";
  const {freeBounds,fixedPlace}=geometry,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  class FreeLayout{
    constructor(grid,env,onChange=()=>{}){
      this.grid=grid;this.env=env;this.onChange=onChange;this.panels=new Map(Array.from(grid.children,p=>[p.dataset.panel,p]));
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
    canFree(){return (this.env.innerWidth??0)>=1024;}
    width(){return Math.max(1,this.grid.clientWidth||this.grid.getBoundingClientRect().width);}
    setArranging(value){this.arranging=!!value;if(!this.arranging)this.finish();}
    setLocked(value){this.locked=!!value;if(this.locked)this.finish();}
    setPreferred(value){this.preferred=!!value;this.syncMode();}
    syncMode(){
      const next=this.preferred&&this.canFree();
      if(next&&!this.active)this.enter();
      else if(!next&&this.active)this.exit();
      this.onChange();
    }
    measure(){
      const rect=this.grid.getBoundingClientRect(),width=this.width(),out={};
      Array.from(this.grid.children).forEach((panel,i)=>{
        const id=panel.dataset.panel,b=panel.getBoundingClientRect();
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
      const p=this.positions[id],panel=this.panels.get(id);if(!p||!panel)return;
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
      for(const [id,panel] of this.panels)height=Math.max(height,(this.positions[id]?.y??0)+panel.offsetHeight+20);
      const h=Math.ceil(height)+"px";if(this.grid.style.height!==h)this.grid.style.height=h;
    }
    bringFront(id){
      if(!this.active||!this.positions[id])return;
      const order=Object.keys(this.positions).sort((a,b)=>this.positions[a].z-this.positions[b].z);
      if(order.at(-1)===id)return;
      order.splice(order.indexOf(id),1);order.push(id);
      order.forEach((key,i)=>{this.positions[key].z=i+1;this.panels.get(key).style.zIndex=String(i+1);});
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
      this.apply();
    }
  }
  return {FreeLayout};
});
