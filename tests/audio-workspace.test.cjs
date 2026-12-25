const test=require('node:test');
const assert=require('node:assert/strict');
const {normaliseLayout,movePanel,shiftPanel,DEFAULT,Workspace,STORAGE,FREE_STORAGE,normaliseFreeLayout,freeBounds,placeFree}=require('../assets/audio-workspace.js');
test('empty, corrupt and stale layouts recover all windows in valid docks exactly once',()=>{
  assert.deepEqual(normaliseLayout(null),DEFAULT);
  const current=normaliseLayout({top:['controls','controls','unknown'],right:['key'],left:'bad'});
  assert.deepEqual(current.top,['controls']);assert.deepEqual(current.right,['key','crusher','recorder']);
  assert.deepEqual(current.left,['scope']);assert.deepEqual(current.middle,['performance']);
  assert.equal(Object.values(current).flat().length,7);
});
test('moving panes between docks, full-width dock and reordering preserve all modules',()=>{
  let layout=movePanel(DEFAULT,'controls','bottom');
  assert.deepEqual(layout.bottom,['spectrum','controls']);assert.deepEqual(layout.right,['crusher','recorder']);
  layout=movePanel(layout,'scope','bottom','controls');
  assert.deepEqual(layout.bottom,['spectrum','scope','controls']);
  layout=shiftPanel(layout,'controls',-1);
  assert.deepEqual(layout.bottom,['spectrum','controls','scope']);
  assert.deepEqual(shiftPanel(layout,'spectrum',-1),layout);
  assert.deepEqual(movePanel(layout,'scope','bogus'),layout);
  assert.deepEqual(DEFAULT.bottom,['spectrum']);
});
function harness(){
  // Minimal DOM model exercising the actual controller without a browser.
  class Element{
    constructor(tag='div',dataset={}){this.tag=tag;this.dataset=dataset;this.children=[];this.parentElement=null;this.events={};this.attrs={};this.classList={add(){},remove(){}};this.hidden=false;this.textContent='';this.value='';this.style={};this.clientWidth=1200;this.offsetHeight=200;this.rect={left:0,top:0,width:1200,height:200};}
    setAttribute(n,v){this.attrs[n]=v;if(n==='value')this.value=v;}
    addEventListener(n,fn){this.events[n]=fn;}
    append(...nodes){for(const node of nodes)this.insertBefore(node,null);}
    prepend(node){this.insertBefore(node,this.children[0]||null);}
    insertBefore(node,ref){if(node===ref)return; if(node.parentElement){const list=node.parentElement.children;list.splice(list.indexOf(node),1);}const i=ref?this.children.indexOf(ref):this.children.length;this.children.splice(i,0,node);node.parentElement=this;}
    querySelector(sel){if(sel==='h2')return this.children.find(x=>x.tag==='h2');return this.fields?.[sel]||null;}
    querySelectorAll(sel){return sel==='[data-dock-zone]'?this.zones:sel==='[data-audio-module]'?this.panels:[];}
    getBoundingClientRect(){
      const left=this.style.left!==undefined&&this.style.left!==""?parseFloat(this.style.left):this.rect.left,top=this.style.top!==undefined&&this.style.top!==""?parseFloat(this.style.top):this.rect.top;
      const width=parseFloat(this.style.width)||this.rect.width;
      return {left,top,width,height:this.offsetHeight,right:left+width,bottom:top+this.offsetHeight};
    }
    focus(){}
    contains(){return false;}
  }
  const root=new Element();root.ownerDocument={createElement:tag=>new Element(tag)};
  root.fields={};for(const name of ['arrange','reset','help','status','free'])root.fields['[data-workspace-'+name+']']=new Element();
  root.fields['[data-free-board]']=new Element();root.fields['[data-free-board]'].hidden=true;
  root.zones=Object.keys(DEFAULT).map(zone=>new Element('div',{dockZone:zone}));
  root.panels=[];
  for(const [zone,ids] of Object.entries(DEFAULT)){const dock=root.zones.find(z=>z.dataset.dockZone===zone);for(const id of ids){const panel=new Element('section',{audioModule:id}),title=new Element('h2');title.textContent=id;panel.rect={left:id==='performance'?300:id==='controls'||id==='recorder'?600:0,top:id==='key'?0:id==='recorder'?440:220,width:id==='key'?1200:300};panel.append(title);dock.append(panel);root.panels.push(panel);}}
  const cache=new Map(),localStorage={getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v)};
  return {root,localStorage,cache};
}
test('controller moves original DOM nodes, preserves controls, persists and resets layout',()=>{
  const h=harness(),original=h.root.panels.find(p=>p.dataset.audioModule==='performance');
  original.audioState={held:true};
  const w=new Workspace(h.root,{HeketroceraCookies:{allows:()=>true},localStorage:h.localStorage});
  assert.equal(h.root.dataset.arranging,'false');
  w.setArranging(true);assert.equal(h.root.dataset.arranging,'true');
  w.relocate('performance','right','controls');
  assert.equal(original.parentElement.dataset.dockZone,'right');assert.equal(original.audioState.held,true);
  assert.deepEqual(w.layout.right,['performance','controls','crusher','recorder']);
  assert.deepEqual(JSON.parse(h.cache.get(STORAGE)),w.layout);
  w.widgets.get('performance').down.events.click();
  assert.deepEqual(w.layout.right,['controls','performance','crusher','recorder']);
  w.setArranging(false);assert.equal(w.widgets.get('performance').tools.hidden,true);
  assert.equal(h.root.dataset.dockColumns,'2');
  h.root.fields['[data-workspace-reset]'].events.click();
  assert.deepEqual(w.layout,DEFAULT);assert.equal(original.parentElement.dataset.dockZone,'middle');
});
test('free positions recover valid windows and clamp movement or resizing within the board',()=>{
  const p=normaliseFreeLayout({scope:{x:1,y:-5,w:.3,z:99.4},performance:{x:0,y:100,w:NaN,z:2},bogus:{x:0,y:0,w:1,z:1}});
  assert.deepEqual(p,{scope:{x:.7,y:0,w:.3,z:99}});
  assert.deepEqual(freeBounds(p.scope,1000),{left:700,top:0,width:300,z:99});
  assert.deepEqual(placeFree({z:2},1000,-50,25000,9000),{x:0,y:20000,w:1,z:2});
  assert.deepEqual(freeBounds({x:.8,y:50,w:.12,z:2},1000),{left:780,top:50,width:220,z:2});
});
test('free drag moves existing panels, raises them, resizes and saves independent positions',()=>{
  const h=harness(),env={HeketroceraCookies:{allows:()=>true},localStorage:h.localStorage,innerWidth:1500},w=new Workspace(h.root,env);
  const original=w.panels.get('performance'),board=h.root.fields['[data-free-board]'];
  original.audioState={held:true};
  w.setArranging(true);w.setFree(true);
  assert.equal(w.freeActive,true);assert.equal(original.parentElement,board);assert.equal(original.audioState.held,true);
  assert.equal(h.root.dataset.layoutMode,'free');assert.equal(board.hidden,false);
  const event=(x,y)=>({clientX:x,clientY:y,pointerId:1,button:0,preventDefault(){},stopPropagation(){}});
  const {grip,resize,select}=w.widgets.get('performance');
  assert.equal(select.hidden,true);assert.equal(resize.hidden,false);
  grip.events.pointerdown(event(310,230));
  grip.events.pointermove(event(110,510));
  grip.events.pointerup(event(110,510));
  assert.equal(original.style.left,'100px');assert.equal(original.style.top,'500px');assert.equal(original.style.zIndex,'7');
  assert.equal(original.audioState.held,true);assert.equal(board.style.height,'720px');
  resize.events.pointerdown(event(380,510));
  resize.events.pointermove(event(620,510));
  resize.events.pointerup(event(620,510));
  assert.equal(original.style.width,'540px');
  grip.events.keydown({key:'ArrowRight',shiftKey:true,preventDefault(){}});
  assert.equal(original.style.left,'140px');
  assert.deepEqual(JSON.parse(h.cache.get(FREE_STORAGE)).positions,w.freePositions);
  const saved={...w.freePositions.performance};
  w.setFree(false);assert.equal(original.parentElement.dataset.dockZone,'middle');assert.equal(original.style.width,'');
  w.setFree(true);assert.deepEqual(w.freePositions.performance,saved);
  assert.equal(original.style.left,'140px');assert.equal(original.style.width,'540px');
  w.setArranging(false);grip.events.pointerdown(event(150,510));assert.equal(w.freeGesture,null);
  assert.equal(original.audioState.held,true);
  env.innerWidth=800;w.syncFreeMode();assert.equal(w.freeActive,false);assert.equal(w.preferredFree,true);assert.equal(board.hidden,true);
  env.innerWidth=1500;w.syncFreeMode();assert.equal(w.freeActive,true);assert.deepEqual(w.freePositions.performance,saved);
  const h2=harness(),another=new Workspace(h2.root,{HeketroceraCookies:{allows:()=>true},localStorage:h.localStorage,innerWidth:1500});
  assert.equal(another.freeActive,true);assert.deepEqual(another.freePositions.performance,saved);
  w.resetLayout();assert.equal(w.freeActive,false);assert.equal(w.preferredFree,false);assert.deepEqual(w.freePositions,{});
  assert.deepEqual(w.layout,DEFAULT);assert.equal(original.parentElement.dataset.dockZone,'middle');
});

test('ultrawide boards retain narrow windows and let them reach the entire viewport',()=>{
  const p=placeFree({z:1},3840,3620,40,220);
  const saved=normaliseFreeLayout({scope:p}).scope;
  assert.deepEqual(saved,p);
  assert.deepEqual(freeBounds(saved,3840),{left:3620,top:40,width:220,z:1});
});
test('free layout retains pixel sizes when the board changes width, including scrollbar changes',()=>{
  const h=harness(),board=h.root.fields['[data-free-board]'];
  let resize;
  const env={HeketroceraCookies:{allows:()=>true},localStorage:h.localStorage,innerWidth:1500,ResizeObserver:class{
    constructor(cb){resize=cb;}
    observe(){}
  }};
  const w=new Workspace(h.root,env);
  w.setFree(true);
  const panel=w.panels.get('performance'),saved={...w.freePositions.performance};
  board.clientWidth=2400;
  resize();
  assert.equal(panel.style.left,'300px');
  assert.equal(panel.style.width,'300px');
  board.clientWidth=2385;
  resize();
  assert.equal(panel.style.left,'300px');
  board.clientWidth=500;resize();
  assert.equal(panel.style.left,'200px');assert.equal(panel.style.width,'300px');
  board.clientWidth=2400;resize();assert.equal(panel.style.left,'300px');
  assert.deepEqual(w.freePositions.performance,saved);
});

test('old fractional windows migrate once to fixed pixels and the recorder stays portrait',()=>{
  const h=harness();h.cache.set(FREE_STORAGE,JSON.stringify({mode:'free',positions:{recorder:{x:.1,y:50,w:.8,z:1}}}));
  const w=new Workspace(h.root,{HeketroceraCookies:{allows:()=>true},localStorage:h.localStorage,innerWidth:1500});
  const recorder=w.panels.get('recorder');
  assert.equal(recorder.style.width,'440px');
  assert.equal(w.freePositions.recorder.pixelWidth,440);
  const saved=JSON.parse(h.cache.get(FREE_STORAGE));
  assert.equal(saved.positions.recorder.pixelWidth,440);
});

test('adding new modules to an existing free layout preserves old coordinates and appends them below',()=>{
  const h=harness(),positions={};
  for(const [index,id] of ['key','scope','performance','controls','recorder'].entries())
    positions[id]={x:0,y:index*500,w:.3,z:index+1,pixelWidth:360,pixelLeft:0};
  h.cache.set(FREE_STORAGE,JSON.stringify({mode:'free',positions}));
  const w=new Workspace(h.root,{HeketroceraCookies:{allows:()=>true},localStorage:h.localStorage,innerWidth:1500});
  for(const id of Object.keys(positions))assert.deepEqual(w.freePositions[id],positions[id]);
  assert.equal(w.panels.get('spectrum').parentElement,h.root.fields['[data-free-board]']);
  assert.equal(w.freePositions.crusher.y,2220);
  assert.equal(w.freePositions.spectrum.y,2440);
  assert.ok(parseInt(w.board.style.height,10)>2220);
});

test('existing six-window arrangement inserts bitcrusher without moving saved windows',()=>{
  const h=harness(),positions={};
  for(const [index,id] of ['key','scope','performance','controls','recorder','spectrum'].entries())
    positions[id]={x:0,y:index*500,w:.3,z:index+1,pixelWidth:360,pixelLeft:0};
  h.cache.set(FREE_STORAGE,JSON.stringify({mode:'free',positions}));
  const w=new Workspace(h.root,{HeketroceraCookies:{allows:()=>true},localStorage:h.localStorage,innerWidth:1500});
  for(const id of Object.keys(positions))assert.deepEqual(w.freePositions[id],positions[id]);
  assert.equal(w.freePositions.crusher.y,2720);
});

test('audio workspace layout storage is not read or written without optional permission',()=>{
  const h=harness();
  let permitted=false,reads=0,writes=0;
  const storage={getItem(key){reads++;return h.localStorage.getItem(key);},setItem(key,value){writes++;h.localStorage.setItem(key,value);}};
  const w=new Workspace(h.root,{localStorage:storage,HeketroceraCookies:{allows:key=>key==="workspace"&&permitted},innerWidth:1500});
  assert.equal(reads,0);assert.equal(writes,0);
  w.save();w.saveFree();
  assert.equal(writes,0);
  permitted=true;w.save();w.saveFree();
  assert.equal(writes,2);
  permitted=false;w.save();w.saveFree();
  assert.equal(writes,2);
});
