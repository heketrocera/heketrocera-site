/* Dockable instrument windows. Only existing DOM nodes are moved; the audio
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
  const DEFAULT={top:["key"],left:["scope"],middle:["performance"],right:["controls","recorder"],bottom:[]};
  const IDS=ZONES.flatMap(zone=>DEFAULT[zone]);
  const STORAGE="heketrocera.audio-workspace.layout.v1";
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
      this.widgets=new Map();this.dragId=null;
      for(const [id,panel] of this.panels)this.addTitlebar(id,panel);
      this.arrange.addEventListener("click",()=>this.setArranging(!this.arranging));
      this.reset.addEventListener("click",()=>{this.layout=normaliseLayout(DEFAULT);this.apply();this.save();this.status.textContent="Default layout restored.";});
      for(const [zone,el] of this.zones){
        el.addEventListener("dragover",e=>this.dragOver(e,zone));
        el.addEventListener("drop",e=>this.drop(e,zone));
        el.addEventListener("dragleave",e=>{if(!el.contains(e.relatedTarget))el.classList.remove("dock-target");});
      }
      this.layout=this.load();this.apply();this.setArranging(false);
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
      tools.append(grip,select,up,down);bar.append(tools);
      grip.addEventListener("dragstart",e=>{
        if(!this.arranging){e.preventDefault();return;}
        this.dragId=id;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",id);
        if(e.dataTransfer.setDragImage)e.dataTransfer.setDragImage(panel,20,20);
        panel.classList.add("module-dragging");
      });
      grip.addEventListener("dragend",()=>this.clearDrag());
      grip.addEventListener("click",()=>select.focus());
      select.addEventListener("change",()=>this.relocate(id,select.value));
      up.addEventListener("click",()=>this.shift(id,-1));down.addEventListener("click",()=>this.shift(id,1));
      this.widgets.set(id,{tools,select,up,down,name});
    }
    load(){try{return normaliseLayout(JSON.parse(this.env.localStorage.getItem(STORAGE)));}catch{return normaliseLayout(DEFAULT);}}
    save(){try{this.env.localStorage.setItem(STORAGE,JSON.stringify(this.layout));}catch{/* Private browsing can prohibit persistence. */}}
    setArranging(enabled){
      this.arranging=enabled;this.root.dataset.arranging=String(enabled);
      this.arrange.textContent=enabled?"Done arranging":"Arrange windows";
      this.arrange.setAttribute("aria-pressed",String(enabled));this.help.hidden=!enabled;
      for(const {tools} of this.widgets.values())tools.hidden=!enabled;
      if(!enabled)this.clearDrag();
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
            if(typeof dock.moveBefore==="function"){
              try{dock.moveBefore(panel,reference);}
              catch{dock.insertBefore(panel,reference);}
            }else dock.insertBefore(panel,reference);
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
      if(!this.arranging)return;
      this.layout=movePanel(this.layout,id,zone,before);this.apply();this.save();
      this.status.textContent=this.widgets.get(id).name+" moved to "+LABELS[zone]+".";
    }
    shift(id,direction){
      if(!this.arranging)return;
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
  return {Workspace,normaliseLayout,movePanel,shiftPanel,DEFAULT,STORAGE};
});
