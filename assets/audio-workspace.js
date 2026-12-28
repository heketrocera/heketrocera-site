/* Dockable and free-position instrument windows. Only existing DOM nodes are moved; the audio
   contexts, analyser connections, recorded takes and media elements stay live. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;
  else{
    root.HeketroceraAudioWorkspace=api;
    const workspace=root.document.querySelector("[data-audio-workspace]");
    if(workspace)new api.Workspace(workspace,root);
  }
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  const ZONES=["top","left","middle","right","bottom"];
  const LABELS={top:"Top · full width",left:"Left",middle:"Middle",right:"Right · wide",bottom:"Bottom · full width"};
  const DEFAULT={top:["key"],left:["scope"],middle:["performance"],right:["controls","crusher","recorder"],bottom:["spectrum"]};
  const IDS=ZONES.flatMap(zone=>DEFAULT[zone]);
  const STORAGE="heketrocera.audio-workspace.layout.v1";
  const FREE_STORAGE="heketrocera.audio-workspace.free.v1";
  const MAX_Y=20000, RECORDER_WIDTH=440;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  function normaliseFreeLayout(input){
    const out={};
    for(const id of IDS){
      const p=input?.[id];
      if(!p||![p.x,p.y,p.w,p.z].every(Number.isFinite))continue;
      const w=clamp(p.w,0,1);
      out[id]={w,x:clamp(p.x,0,1-w),y:clamp(p.y,0,MAX_Y),z:clamp(Math.round(p.z),1,1000)};
      if(Number.isFinite(p.pixelWidth)&&Number.isFinite(p.pixelLeft)){
        out[id].pixelWidth=clamp(p.pixelWidth,220,id==="recorder"?RECORDER_WIDTH:20000);
        out[id].pixelLeft=clamp(p.pixelLeft,0,20000);
      }
    }
    return out;
  }
  function freeBounds(position,width){
    const board=Math.max(1,width);
    const w=clamp(position.pixelWidth??position.w*board,Math.min(220,board),board);
    return {left:clamp(position.pixelLeft??position.x*board,0,board-w),top:clamp(position.y,0,MAX_Y),width:w,z:position.z};
  }
  function placeFree(position,width,left,top,panelWidth){
    const board=Math.max(1,width),w=clamp(panelWidth,Math.min(220,board),board);
    return {x:clamp(left,0,board-w)/board,y:clamp(top,0,MAX_Y),w:w/board,z:position.z};
  }
  // Pixel positions are authoritative; fractions remain for migrating older saves.
  function fixedPlace(position,width,left,top,panelWidth,id){
    const p=placeFree(position,width,left,top,id==="recorder"?Math.min(RECORDER_WIDTH,panelWidth):panelWidth);
    return {...p,pixelLeft:Math.round(p.x*width*100)/100,pixelWidth:Math.round(p.w*width*100)/100};
  }
  function normaliseLayout(input){
    const out=Object.fromEntries(ZONES.map(zone=>[zone,[]])),seen=new Set();
    for(const zone of ZONES){
      const items=Array.isArray(input?.[zone])?input[zone]:[];
      for(const id of items)if(IDS.includes(id)&&!seen.has(id)){seen.add(id);out[zone].push(id);}
    }
    for(const zone of ZONES)for(const id of DEFAULT[zone])if(!seen.has(id))out[zone].push(id);
    return out;
  }
  function movePanel(layout,id,zone,before=null){
    const out=normaliseLayout(layout);
    if(!IDS.includes(id)||!ZONES.includes(zone)||id===before)return out;
    for(const key of ZONES)out[key]=out[key].filter(item=>item!==id);
    const n=out[zone].indexOf(before);
    out[zone].splice(n<0?out[zone].length:n,0,id);
    return out;
  }
  function shiftPanel(layout,id,direction){
    const current=normaliseLayout(layout),zone=ZONES.find(z=>current[z].includes(id));
    if(!zone)return current;
    const items=current[zone],index=items.indexOf(id),next=index+direction;
    if(next<0||next>=items.length)return current;
    [items[index],items[next]]=[items[next],items[index]];return current;
  }
  class Workspace{
    constructor(root,env){
      this.root=root;this.env=env;this.document=root.ownerDocument;this.arranging=false;
      this.zones=new Map([...root.querySelectorAll("[data-dock-zone]")].map(el=>[el.dataset.dockZone,el]));
      this.panels=new Map([...root.querySelectorAll("[data-audio-module]")].map(el=>[el.dataset.audioModule,el]));
      this.arrange=root.querySelector("[data-workspace-arrange]");this.reset=root.querySelector("[data-workspace-reset]");
      this.help=root.querySelector("[data-workspace-help]");this.status=root.querySelector("[data-workspace-status]");
      this.freeButton=root.querySelector("[data-workspace-free]");this.board=root.querySelector("[data-free-board]");
      this.widgets=new Map();this.dragId=null;this.freeActive=false;this.preferredFree=false;this.freePositions={};this.freeGesture=null;
      for(const [id,panel] of this.panels)this.addTitlebar(id,panel);
      this.arrange.addEventListener("click",()=>this.setArranging(!this.arranging));
      this.reset.addEventListener("click",()=>this.resetLayout());
      this.freeButton?.addEventListener("click",()=>{
        if(!this.canFree())return;
        if(!this.arranging)this.setArranging(true);
        this.setFree(!this.preferredFree);
      });
      for(const [zone,el] of this.zones){
        el.addEventListener("dragover",e=>this.dragOver(e,zone));
        el.addEventListener("drop",e=>this.drop(e,zone));
        el.addEventListener("dragleave",e=>{if(!el.contains(e.relatedTarget))el.classList.remove("dock-target");});
      }
      this.layout=this.load();this.apply();
      this.loadFree();
      this.setArranging(false);this.syncFreeMode();
      this.env.HeketroceraCookies?.subscribe?.((choice,previous)=>{if(choice?.workspace&&!previous?.workspace){try{if(!this.env.localStorage.getItem(STORAGE))this.save();if(!this.env.localStorage.getItem(FREE_STORAGE))this.saveFree();}catch{}}});
      this.env.addEventListener?.("resize",()=>{this.syncFreeMode();if(this.freeActive)this.applyFree();});
      if(this.env.ResizeObserver&&this.board){
        this.observer=new this.env.ResizeObserver(()=>{
          if(!this.freeActive)return;
          // The usable viewport can also change when a scrollbar appears.
          if(this.boardWidth()!==this.appliedBoardWidth)this.applyFree();
          else this.updateBoardHeight();
        });
        this.observer.observe(this.board);
        for(const panel of this.panels.values())this.observer.observe(panel);
      }
    }
    el(tag,attributes={},text=""){
      const node=this.document.createElement(tag);
      for(const [name,value] of Object.entries(attributes))node.setAttribute(name,value);
      if(text)node.textContent=text;return node;
    }
    addTitlebar(id,panel){
      const heading=panel.querySelector("h2");
      const name=heading?.textContent||id;
      const bar=this.el("div",{class:"module-titlebar"});
      panel.prepend(bar);if(heading)bar.append(heading);
      const tools=this.el("div",{class:"module-layout-tools"});
      const grip=this.el("button",{type:"button",class:"module-grip",draggable:"true","aria-label":"Drag "+name,title:"Drag "+name},"⠿");
      const select=this.el("select",{"aria-label":"Dock "+name,title:"Choose dock for "+name});
      for(const zone of ZONES)select.append(this.el("option",{value:zone},LABELS[zone]));
      const up=this.el("button",{type:"button","aria-label":"Move "+name+" earlier",title:"Move earlier"},"↑");
      const down=this.el("button",{type:"button","aria-label":"Move "+name+" later",title:"Move later"},"↓");
      const resize=this.el("button",{type:"button",class:"module-resize","aria-label":"Resize "+name, title:"Drag horizontally to resize, or use left and right arrows"},"↔");
      tools.append(grip,select,up,down,resize);bar.append(tools);
      grip.addEventListener("dragstart",e=>{
        if(!this.arranging||this.freeActive){e.preventDefault();return;}
        this.dragId=id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",id);
        if(e.dataTransfer.setDragImage)e.dataTransfer.setDragImage(panel,20,20);
        panel.classList.add("module-dragging");
      });
      grip.addEventListener("dragend",()=>this.clearDrag());
      grip.addEventListener("click",()=>{if(!this.freeActive)select.focus();});
      select.addEventListener("change",()=>this.relocate(id,select.value));
      up.addEventListener("click",()=>this.shift(id,-1));down.addEventListener("click",()=>this.shift(id,1));
      for(const [handle,kind] of [[grip,"move"],[resize,"resize"]]){
        handle.addEventListener("pointerdown",e=>this.startFreeGesture(e,id,kind,handle));
        handle.addEventListener("pointermove",e=>this.moveFreeGesture(e));
        for(const type of ["pointerup","pointercancel","lostpointercapture"])handle.addEventListener(type,e=>{
          if(this.freeGesture?.pointerId===e.pointerId)this.finishFreeGesture();
        });
        handle.addEventListener("keydown",e=>this.freeKey(e,id,kind));
      }
      panel.addEventListener("pointerdown",()=>{if(this.freeActive)this.bringFront(id);});
      this.widgets.set(id,{tools,select,up,down,grip,resize,name});
    }
    storageAllowed(){return this.env.HeketroceraCookies?.allows("workspace")===true;}
    load(){if(!this.storageAllowed())return normaliseLayout(DEFAULT);try{return normaliseLayout(JSON.parse(this.env.localStorage.getItem(STORAGE)));}catch{return normaliseLayout(DEFAULT);}}
    save(){if(!this.storageAllowed())return;try{this.env.localStorage.setItem(STORAGE,JSON.stringify(this.layout));}catch{/* Private browsing can prohibit persistence. */}}
    setArranging(enabled){
      this.arranging=enabled;this.root.dataset.arranging=String(enabled);
      this.arrange.textContent=enabled?"Done arranging":"Arrange windows";
      this.arrange.setAttribute("aria-pressed",String(enabled));this.help.hidden=!enabled;
      for(const {tools} of this.widgets.values())tools.hidden=!enabled;
      if(!enabled){this.finishFreeGesture();this.clearDrag();}
      this.updateModeControls();
    }
    canFree(){return Boolean(this.board)&&(this.env.innerWidth??0)>=1024;}
    loadFree(){
      if(!this.storageAllowed()){this.preferredFree=false;this.freePositions={};return;}
      try{const saved=JSON.parse(this.env.localStorage.getItem(FREE_STORAGE));
        this.preferredFree=saved?.mode==="free";this.freePositions=normaliseFreeLayout(saved?.positions);
      }catch{this.preferredFree=false;this.freePositions={};}
    }
    saveFree(){
      if(!this.storageAllowed())return;
      try{this.env.localStorage.setItem(FREE_STORAGE,JSON.stringify({mode:this.preferredFree?"free":"docked",positions:this.freePositions}));}catch{}
    }
    resetLayout(){
      this.finishFreeGesture();this.preferredFree=false;this.freePositions={};
      this.layout=normaliseLayout(DEFAULT);this.syncFreeMode();this.apply();this.save();this.saveFree();
      this.status.textContent="Default layout restored.";
    }
    setFree(enabled){
      this.preferredFree=Boolean(enabled);this.syncFreeMode();this.saveFree();
      this.status.textContent=this.freeActive?"Free drag layout. Drag grips to move; use ↔ to resize.":"Docked layout restored.";
    }
    updateModeControls(){
      if(this.freeButton){
        this.freeButton.disabled=!this.canFree();
        this.freeButton.setAttribute("aria-pressed",String(this.freeActive));
        this.freeButton.title=this.canFree()?"Switch between free-position and docked layouts":"Free drag is available on desktop-width windows.";
      }
      this.help.textContent=this.freeActive
        ?"Drag the grip to move a window freely. Drag ↔ to resize it; arrow keys also work."
        :"Drag a window by its grip into any dock, or choose a dock and use the arrow buttons.";
      for(const {select,up,down,grip,resize} of this.widgets.values()){
        select.hidden=this.freeActive;up.hidden=this.freeActive;down.hidden=this.freeActive;resize.hidden=!this.freeActive;
        grip.setAttribute("draggable",String(!this.freeActive));
      }
    }
    syncFreeMode(){
      const next=this.preferredFree&&this.canFree();
      if(next&&!this.freeActive)this.enterFree();
      else if(!next&&this.freeActive)this.exitFree();
      this.root.dataset.layoutMode=this.freeActive?"free":"docked";
      this.updateModeControls();
    }
    measureDocked(){
      const rootRect=this.root.getBoundingClientRect(),width=Math.max(1,this.root.clientWidth||rootRect.width);
      const measured=[...this.panels].map(([id,panel])=>({id,rect:panel.getBoundingClientRect()}));
      const minTop=Math.min(...measured.map(p=>p.rect.top));
      const out={};
      for(const [z,{id,rect}] of measured.entries()){
        out[id]=fixedPlace({z:z+1},width,rect.left-rootRect.left,rect.top-minTop,rect.width,id);
      }
      return out;
    }
    moveNode(parent,node,reference=null){
      if(typeof parent.moveBefore==="function"){
        try{parent.moveBefore(node,reference);return;}catch{}
      }
      parent.insertBefore(node,reference);
    }
    enterFree(){
      if(!this.board)return;
      const existing=Object.keys(this.freePositions),missing=IDS.filter(id=>!this.freePositions[id]);
      if(missing.length)this.freePositions={...this.measureDocked(),...this.freePositions};
      this.clearDrag();this.freeActive=true;this.root.dataset.layoutMode="free";this.board.hidden=false;
      // Migrate old fractional coordinates using the current board, once.
      for(const id of IDS){
        const p=this.freePositions[id];
        if(!Number.isFinite(p.pixelWidth)){
          const b=freeBounds(p,this.boardWidth());
          this.freePositions[id]=fixedPlace(p,this.boardWidth(),b.left,b.top,b.width,id);
        }
      }
      for(const panel of this.panels.values())this.moveNode(this.board,panel);
      this.applyFree();
      // Adding an instrument to an existing saved workspace should never
      // cover a user's arranged windows. Start new modules below them.
      if(existing.length&&missing.length){
        let bottom=Math.max(...existing.map(id=>this.freePositions[id].y+(this.panels.get(id)?.offsetHeight||0)))+20;
        for(const id of missing){
          const p=this.freePositions[id],b=freeBounds(p,this.boardWidth());
          this.freePositions[id]=fixedPlace(p,this.boardWidth(),b.left,bottom,b.width,id);
          this.applyFreePanel(id);
          bottom=this.freePositions[id].y+(this.panels.get(id)?.offsetHeight||0)+20;
        }
        this.updateBoardHeight();
      }
      this.saveFree();
    }
    exitFree(){
      this.finishFreeGesture();this.freeActive=false;this.root.dataset.layoutMode="docked";
      for(const panel of this.panels.values()){
        panel.style.left="";panel.style.top="";panel.style.width="";panel.style.zIndex="";
      }
      this.apply();this.board.hidden=true;this.board.style.height="";
    }
    boardWidth(){return Math.max(1,this.board.clientWidth||this.board.getBoundingClientRect().width);}
    applyFreePanel(id){
      const panel=this.panels.get(id),position=this.freePositions[id];
      if(!panel||!position)return;
      const b=freeBounds(position,this.boardWidth());
      panel.style.left=b.left+"px";panel.style.top=b.top+"px";panel.style.width=b.width+"px";panel.style.zIndex=String(b.z);
    }
    applyFree(){
      if(!this.freeActive)return;
      this.appliedBoardWidth=this.boardWidth();
      for(const id of this.panels.keys())this.applyFreePanel(id);
      this.updateBoardHeight();
    }
    updateBoardHeight(){
      if(!this.freeActive)return;
      let height=360;
      for(const [id,panel] of this.panels)height=Math.max(height,(this.freePositions[id]?.y??0)+panel.offsetHeight+20);
      const value=Math.ceil(height)+"px";
      if(this.board.style.height!==value)this.board.style.height=value;
    }
    bringFront(id){
      if(!this.freeActive||!this.freePositions[id])return;
      const order=Object.keys(this.freePositions).sort((a,b)=>this.freePositions[a].z-this.freePositions[b].z);
      if(order.at(-1)===id)return;
      order.splice(order.indexOf(id),1);
      order.push(id);
      for(const [i,key] of order.entries()){
        this.freePositions[key].z=i+1;const panel=this.panels.get(key);if(panel)panel.style.zIndex=String(i+1);
      }
      this.saveFree();
    }
    startFreeGesture(e,id,kind,handle){
      if(!this.freeActive||!this.arranging||this.freeGesture||e.isPrimary===false||(e.button!==undefined&&e.button!==0))return;
      const panel=this.panels.get(id),rect=panel.getBoundingClientRect();
      e.preventDefault();e.stopPropagation();
      handle.focus({preventScroll:true});
      this.bringFront(id);
      const bounds=freeBounds(this.freePositions[id],this.boardWidth());
      this.freeGesture={id,kind,handle,pointerId:e.pointerId,grabX:e.clientX-rect.left,grabY:e.clientY-rect.top,
        edgeOffset:rect.right-e.clientX,left:bounds.left,top:bounds.top,x:e.clientX,y:e.clientY};
      panel.classList.add("module-free-moving");
      handle.setPointerCapture?.(e.pointerId);
      this.autoScroll();
    }
    moveFreeGesture(e){
      const gesture=this.freeGesture;
      if(!gesture||gesture.pointerId!==e.pointerId)return;
      e.preventDefault();gesture.x=e.clientX;gesture.y=e.clientY;
      this.positionFreeGesture(gesture);
    }
    positionFreeGesture(g){
      const board=this.board.getBoundingClientRect(),width=this.boardWidth(),p=this.freePositions[g.id],b=freeBounds(p,width);
      if(g.kind==="move"){
        this.freePositions[g.id]=fixedPlace(p,width,g.x-board.left-g.grabX,g.y-board.top-g.grabY,b.width,g.id);
      }else{
        const w=clamp(g.x-board.left-g.left+g.edgeOffset,Math.min(220,width),Math.max(Math.min(220,width),width-g.left));
        this.freePositions[g.id]=fixedPlace(p,width,g.left,g.top,w,g.id);
      }
      this.applyFreePanel(g.id);this.updateBoardHeight();
    }
    autoScroll(){
      if(!this.freeGesture||!this.env.requestAnimationFrame)return;
      this.scrollFrame=this.env.requestAnimationFrame(()=>{
        const g=this.freeGesture;if(!g)return;
        const h=this.env.innerHeight||0;
        const speed=g.y<55?-Math.min(20,55-g.y):g.y>h-55?Math.min(20,g.y-h+55):0;
        if(speed&&this.env.scrollBy){this.env.scrollBy(0,speed);this.positionFreeGesture(g);}
        this.autoScroll();
      });
    }
    finishFreeGesture(){
      const g=this.freeGesture;if(!g)return;
      this.freeGesture=null;
      this.panels.get(g.id)?.classList.remove("module-free-moving");
      this.env.cancelAnimationFrame?.(this.scrollFrame);
      try{if(g.handle.hasPointerCapture?.(g.pointerId))g.handle.releasePointerCapture(g.pointerId);}catch{}
      this.saveFree();
    }
    freeKey(e,id,kind){
      if(!this.arranging||!this.freeActive||!["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key))return;
      e.preventDefault();const step=e.shiftKey?40:10,width=this.boardWidth(),p=this.freePositions[id],b=freeBounds(p,width);
      this.bringFront(id);
      if(kind==="resize"){
        const change=e.key==="ArrowLeft"||e.key==="ArrowDown"?-step:step;
        this.freePositions[id]=fixedPlace(p,width,b.left,b.top,clamp(b.width+change,Math.min(220,width),width-b.left),id);
      }else{
        const x=e.key==="ArrowLeft"?-step:e.key==="ArrowRight"?step:0;
        const y=e.key==="ArrowUp"?-step:e.key==="ArrowDown"?step:0;
        this.freePositions[id]=fixedPlace(p,width,b.left+x,b.top+y,b.width,id);
      }
      this.applyFree();this.saveFree();
    }
    apply(){
      // Reparent only when a node is out of order. moveBefore preserves
      // focus and other live state in browsers that implement atomic moves.
      for(const zone of ZONES){
        const dock=this.zones.get(zone);if(!dock)continue;
        const ids=this.layout[zone];
        for(const [index,id] of ids.entries()){
          const panel=this.panels.get(id);if(!panel)continue;
          const reference=dock.children[index]||null;
          if(reference!==panel){
            this.moveNode(dock,panel,reference);
          }
          const w=this.widgets.get(id);w.select.value=zone;w.up.disabled=index===0;w.down.disabled=index===ids.length-1;
        }
      }
      // The first pass moves every panel into its correct dock. Compute
      // emptiness from the real children afterwards (not intermediate state).
      for(const [zone,dock] of this.zones){dock.dataset.empty=String(this.layout[zone].length===0);}
      this.root.dataset.dockColumns=String(["left","middle","right"].filter(zone=>this.layout[zone].length).length);
    }
    relocate(id,zone,before){
      if(!this.arranging||this.freeActive)return;
      this.layout=movePanel(this.layout,id,zone,before);this.apply();this.save();
      this.status.textContent=this.widgets.get(id).name+" moved to "+LABELS[zone]+".";
    }
    shift(id,direction){
      if(!this.arranging||this.freeActive)return;
      this.layout=shiftPanel(this.layout,id,direction);this.apply();this.save();this.status.textContent=this.widgets.get(id).name+" reordered.";
    }
    clearDrag(){
      this.dragId=null;for(const panel of this.panels.values())panel.classList.remove("module-dragging","module-insert-before","module-insert-after");
      for(const dock of this.zones.values())dock.classList.remove("dock-target");
    }
    target(e,zone){
      const dock=this.zones.get(zone),panel=e.target.closest?.("[data-audio-module]");
      if(!panel||panel.parentElement!==dock||panel.dataset.audioModule===this.dragId)return {before:null,panel:null};
      const bounds=panel.getBoundingClientRect(),after=e.clientY>=bounds.top+bounds.height/2;
      let next=panel.nextElementSibling;
      if(next?.dataset.audioModule===this.dragId)next=next.nextElementSibling;
      return {panel,after,before:after?next?.dataset.audioModule||null:panel.dataset.audioModule};
    }
    dragOver(e,zone){
      if(!this.arranging||!this.dragId)return;
      e.preventDefault();e.dataTransfer.dropEffect="move";
      for(const dock of this.zones.values())dock.classList.remove("dock-target");
      for(const panel of this.panels.values())panel.classList.remove("module-insert-before","module-insert-after");
      this.zones.get(zone).classList.add("dock-target");
      const t=this.target(e,zone);if(t.panel)t.panel.classList.add(t.after?"module-insert-after":"module-insert-before");
    }
    drop(e,zone){
      if(!this.arranging||!this.dragId)return;
      e.preventDefault();const id=this.dragId,target=this.target(e,zone);
      const self=e.target.closest?.("[data-audio-module]")?.dataset.audioModule===id;
      if(!self)this.relocate(id,zone,target.before);
      this.clearDrag();
    }
  }
  return {Workspace,normaliseLayout,movePanel,shiftPanel,normaliseFreeLayout,freeBounds,placeFree,fixedPlace,DEFAULT,STORAGE,FREE_STORAGE};
});
