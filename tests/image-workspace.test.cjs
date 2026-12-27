const test=require('node:test');
const assert=require('node:assert/strict');
const {FreeLayout,FloatingWindow,STORAGE,SIGNAL_STORAGE,loadLayout,saveLayout,loadSignalLayout,saveSignalLayout,normaliseLayout}=require('../assets/image-workspace.js');

function harness(){
  const listeners={},events={};
  const grid={children:[],dataset:{},style:{},clientWidth:1200,getBoundingClientRect(){return {left:20,top:100,width:this.clientWidth};}};
  function handle(){return {events:{},addEventListener(n,fn){this.events[n]=fn;},focus(){},setPointerCapture(id){this.pointer=id;},hasPointerCapture(id){return this.pointer===id;},releasePointerCapture(){this.pointer=null;}};}
  function panel(id,left,top,width,height){
    const move=handle(),resize=handle(),classes=new Set();
    const p={dataset:{panel:id},style:{},offsetHeight:height,events:{},move,resize,state:{running:true},
      classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},classes,
      querySelector:s=>s==='[data-free-move]'?move:resize,
      addEventListener(n,fn){this.events[n]=fn;},
      getBoundingClientRect(){const x=this.style.left?20+parseFloat(this.style.left):left,y=this.style.top?100+parseFloat(this.style.top):top,w=this.style.width?parseFloat(this.style.width):width;
        return {left:x,top:y,width:w,height:this.offsetHeight,right:x+w};}};
    grid.children.push(p);return p;
  }
  const a=panel('preview',20,100,600,350),b=panel('sources',640,100,580,550),c=panel('typography',20,680,580,240);
  const env={innerWidth:1600,innerHeight:950,addEventListener(n,fn){listeners[n]=fn;},requestAnimationFrame(fn){events.raf=fn;return 1;},cancelAnimationFrame(){delete events.raf;},scrollBy(){}};
  let changes=0;
  const free=new FreeLayout(grid,env,()=>changes++);
  const pointer=(x,y)=>({clientX:x,clientY:y,button:0,pointerId:3,isPrimary:true,preventDefault(){},stopPropagation(){}});
  return {grid,a,b,c,env,free,listeners,pointer,changes:()=>changes};
}

test('image free drag keeps original live panels, resizes and switches back to the independent docked order',()=>{
  const {grid,a,b,c,free,pointer}=harness(),order=[...grid.children];
  free.setArranging(true);free.setPreferred(true);
  assert.equal(free.active,true);assert.equal(grid.dataset.layoutMode,'free');assert.equal(a.style.left,'0px');assert.equal(b.style.left,'620px');
  assert.deepEqual(grid.children,order);
  a.move.events.pointerdown(pointer(30,112));a.move.events.pointermove(pointer(230,312));a.move.events.pointerup(pointer(230,312));
  assert.equal(a.style.left,'200px');assert.equal(a.style.top,'200px');assert.equal(a.style.zIndex,'3');
  a.resize.events.pointerdown(pointer(810,312));a.resize.events.pointermove(pointer(910,312));a.resize.events.pointerup(pointer(910,312));
  assert.equal(a.style.width,'700px');assert.equal(a.state.running,true);
  const saved={...free.positions.preview};
  free.setPreferred(false);assert.equal(free.active,false);assert.equal(a.style.left,'');assert.equal(a.style.width,'');assert.deepEqual(grid.children,order);
  free.setPreferred(true);assert.deepEqual(free.positions.preview,saved);assert.equal(a.style.left,'200px');assert.equal(a.style.width,'700px');
  free.reset();assert.equal(free.active,false);assert.equal(free.preferred,false);assert.deepEqual(free.positions,{});assert.deepEqual(grid.children,order);
});

test('free windows respect width bounds, keyboard movement, locking and desktop fallback',()=>{
  const {grid,a,b,c,free,pointer,env,listeners}=harness();
  free.setPreferred(true);free.setArranging(true);
  const key=(name,shift=false)=>({key:name,shiftKey:shift,preventDefault(){}});
  a.move.events.keydown(key('ArrowRight',true));assert.equal(a.style.left,'40px');
  a.resize.events.keydown(key('ArrowLeft'));assert.equal(a.style.width,'590px');
  a.move.events.pointerdown(pointer(70,110));a.move.events.pointermove(pointer(5000,400));a.move.events.pointerup(pointer(5000,400));
  assert.equal(a.style.left,'610px');assert.equal(parseFloat(a.style.left)+parseFloat(a.style.width),grid.clientWidth);
  free.setArranging(false);a.move.events.pointerdown(pointer(640,430));assert.equal(free.gesture,null);
  free.setArranging(true);free.setLocked(true);a.move.events.pointerdown(pointer(640,430));assert.equal(free.gesture,null);free.setLocked(false);
  c.offsetHeight=800;free.updateHeight();assert.equal(grid.style.height,'1400px');
  const saved={...free.positions.preview};env.innerWidth=800;listeners.resize();
  assert.equal(free.active,false);assert.equal(free.preferred,true);assert.equal(a.style.width,'');
  env.innerWidth=1600;listeners.resize();assert.equal(free.active,true);assert.deepEqual(free.positions.preview,saved);
});


test('the floating target picker shows modelessly, moves and resizes, and remains within the viewport',()=>{
  const listeners={},env={innerWidth:1000,innerHeight:800,addEventListener(n,fn){listeners[n]=fn;}};
  function handle(){return {events:{},addEventListener(n,fn){this.events[n]=fn;},setPointerCapture(id){this.pointer=id;},hasPointerCapture(id){return this.pointer===id;},releasePointerCapture(){this.pointer=null;}};}
  const move=handle(),resize=handle(),title=handle(),classes=new Set(),panel={open:false,style:{},
    show(){this.open=true;},showModal(){throw Error('Modal opening is forbidden');},
    querySelector(s){return s==='[data-target-move]'?move:s==='[data-target-resize]'?resize:title;},
    classList:{add:k=>classes.add(k),remove:k=>classes.delete(k)},
    getBoundingClientRect(){const left=Number.parseFloat(this.style.left)||0,top=Number.parseFloat(this.style.top)||0,width=Number.parseFloat(this.style.width)||560;return {left,top,width,height:Math.min(400,env.innerHeight-16),right:left+width};}};
  const floating=new FloatingWindow(panel,env),pointer=(x,y)=>({clientX:x,clientY:y,button:0,pointerId:3,isPrimary:true,preventDefault(){},stopPropagation(){}});
  floating.open({getBoundingClientRect:()=>({left:10,right:200,top:100})});
  assert.equal(panel.open,true);assert.equal(panel.style.left,'208px');
  move.events.pointerdown(pointer(220,120));move.events.pointermove(pointer(120,320));move.events.pointerup(pointer(120,320));
  assert.equal(panel.style.left,'108px');assert.equal(panel.style.top,'300px');
  resize.events.pointerdown(pointer(630,310));resize.events.pointermove(pointer(730,310));resize.events.pointerup(pointer(730,310));
  assert.equal(panel.style.width,'660px');assert.equal(classes.size,0);
  move.events.keydown({key:'ArrowRight',shiftKey:true,preventDefault(){},stopPropagation(){}});assert.equal(panel.style.left,'148px');
  env.innerWidth=370;env.innerHeight=500;listeners.resize();
  assert.ok(floating.bounds.left+floating.bounds.width<=370-8);assert.ok(floating.bounds.top>=8);
  const saved={...floating.bounds};panel.open=false;floating.open();assert.deepEqual(floating.bounds,saved);
});
test('Image Toys layout storage is fail-closed, validates saved geometry, and retains dock and free choices',()=>{
  const calls=[],values=new Map();let allow=false;
  const env={HeketroceraCookies:{allows:key=>key==='imageWorkspace'&&allow},localStorage:{getItem(key){calls.push('read');return values.get(key)||null;},setItem(key,value){calls.push('write');values.set(key,value);}}};
  const ids=['preview','sources','xy'],layout={order:['xy','preview','preview','bogus'],preferred:true,positions:{preview:{x:2,y:-1,w:.5,z:0,pixelWidth:800,pixelLeft:20},bogus:{x:0,y:0,w:1,z:1}}};
  assert.equal(loadLayout(env,ids),null);assert.equal(saveLayout(env,layout,ids),false);assert.deepEqual(calls,[]);
  allow=true;assert.equal(saveLayout(env,layout,ids),true);assert.ok(values.has(STORAGE));const saved=loadLayout(env,ids);
  assert.deepEqual(saved.order,['xy','preview','sources']);assert.equal(saved.preferred,true);
  assert.deepEqual(saved.positions.preview,{x:.5,y:0,w:.5,z:1,pixelWidth:800,pixelLeft:20});assert.ok(!saved.positions.bogus);
  allow=false;assert.equal(loadLayout(env,ids),null);assert.equal(saveLayout(env,layout,ids),false);assert.deepEqual(calls,['write','read']);
});

test('Synaesthetic storage uses its own consent category and key and sanitises restored layouts',()=>{
  const values=new Map(),calls=[],ids=['preview','sound','routing'],layout={order:['routing','preview','bogus'],preferred:true,positions:{routing:{x:0,y:210,w:.6,z:2},bogus:{x:0,y:0,w:1,z:1}}};
  let allow=false;const env={HeketroceraCookies:{allows:k=>k==='signalWorkspace'&&allow},localStorage:{getItem(k){calls.push(['read',k]);return values.get(k)??null;},setItem(k,v){calls.push(['write',k]);values.set(k,v);}}};
  assert.equal(loadSignalLayout(env,ids),null);assert.equal(saveSignalLayout(env,layout,ids),false);assert.deepEqual(calls,[]);
  allow=true;assert.equal(saveSignalLayout(env,layout,ids),true);assert.equal(saveLayout(env,layout,ids),false);
  assert.ok(values.has(SIGNAL_STORAGE)&&!values.has(STORAGE));
  assert.deepEqual(loadSignalLayout(env,ids),{order:['routing','preview','sound'],preferred:true,positions:{routing:{x:0,y:210,w:.6,z:2}}});
  allow=false;assert.equal(loadSignalLayout(env,ids),null);assert.equal(saveSignalLayout(env,layout,ids),false);
  assert.deepEqual(calls,[['write',SIGNAL_STORAGE],['read',SIGNAL_STORAGE]]);
});

test('hidden instruments do not distort free layout dimensions',()=>{
  const {grid,c,free}=harness();c.hidden=true;free.setPreferred(true);
  assert.equal(free.positions[c.dataset.panel],undefined);
  const before=grid.style.height;c.offsetHeight=9000;free.updateHeight();assert.equal(grid.style.height,before);
});
