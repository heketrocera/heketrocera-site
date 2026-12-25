const test=require('node:test');
const assert=require('node:assert/strict');
const {normaliseLayout,movePanel,shiftPanel,DEFAULT,Workspace,STORAGE}=require('../assets/audio-workspace.js');
test('empty, corrupt and stale layouts recover all windows in valid docks exactly once',()=>{
  assert.deepEqual(normaliseLayout(null),DEFAULT);
  const current=normaliseLayout({top:['controls','controls','unknown'],right:['key'],left:'bad'});
  assert.deepEqual(current.top,['controls']);assert.deepEqual(current.right,['key','recorder']);
  assert.deepEqual(current.left,['scope']);assert.deepEqual(current.middle,['performance']);
  assert.equal(Object.values(current).flat().length,5);
});
test('moving panes between docks, full-width dock and reordering preserve all modules',()=>{
  let layout=movePanel(DEFAULT,'controls','bottom');
  assert.deepEqual(layout.bottom,['controls']);assert.deepEqual(layout.right,['recorder']);
  layout=movePanel(layout,'scope','bottom','controls');
  assert.deepEqual(layout.bottom,['scope','controls']);
  layout=shiftPanel(layout,'controls',-1);
  assert.deepEqual(layout.bottom,['controls','scope']);
  assert.deepEqual(shiftPanel(layout,'controls',-1),layout);
  assert.deepEqual(movePanel(layout,'scope','bogus'),layout);
  assert.deepEqual(DEFAULT.bottom,[]);
});
function harness(){
  // Minimal DOM model exercising the actual controller without a browser.
  class Element{
    constructor(tag='div',dataset={}){this.tag=tag;this.dataset=dataset;this.children=[];this.parentElement=null;this.events={};this.attrs={};this.classList={add(){},remove(){}};this.hidden=false;this.textContent='';this.value='';}
    setAttribute(n,v){this.attrs[n]=v;if(n==='value')this.value=v;}
    addEventListener(n,fn){this.events[n]=fn;}
    append(...nodes){for(const node of nodes)this.insertBefore(node,null);}
    prepend(node){this.insertBefore(node,this.children[0]||null);}
    insertBefore(node,ref){if(node===ref)return; if(node.parentElement){const list=node.parentElement.children;list.splice(list.indexOf(node),1);}const i=ref?this.children.indexOf(ref):this.children.length;this.children.splice(i,0,node);node.parentElement=this;}
    querySelector(sel){if(sel==='h2')return this.children.find(x=>x.tag==='h2');return this.fields?.[sel]||null;}
    querySelectorAll(sel){return sel==='[data-dock-zone]'?this.zones:sel==='[data-audio-module]'?this.panels:[];}
    focus(){}
    contains(){return false;}
  }
  const root=new Element();root.ownerDocument={createElement:tag=>new Element(tag)};
  root.fields={};for(const name of ['arrange','reset','help','status'])root.fields['[data-workspace-'+name+']']=new Element();
  root.zones=Object.keys(DEFAULT).map(zone=>new Element('div',{dockZone:zone}));
  root.panels=[];
  for(const [zone,ids] of Object.entries(DEFAULT)){const dock=root.zones.find(z=>z.dataset.dockZone===zone);for(const id of ids){const panel=new Element('section',{audioModule:id}),title=new Element('h2');title.textContent=id;panel.append(title);dock.append(panel);root.panels.push(panel);}}
  const cache=new Map(),localStorage={getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v)};
  return {root,localStorage,cache};
}
test('controller moves original DOM nodes, preserves controls, persists and resets layout',()=>{
  const h=harness(),original=h.root.panels.find(p=>p.dataset.audioModule==='performance');
  original.audioState={held:true};
  const w=new Workspace(h.root,{localStorage:h.localStorage});
  assert.equal(h.root.dataset.arranging,'false');
  w.setArranging(true);assert.equal(h.root.dataset.arranging,'true');
  w.relocate('performance','right','controls');
  assert.equal(original.parentElement.dataset.dockZone,'right');assert.equal(original.audioState.held,true);
  assert.deepEqual(w.layout.right,['performance','controls','recorder']);
  assert.deepEqual(JSON.parse(h.cache.get(STORAGE)),w.layout);
  w.widgets.get('performance').down.events.click();
  assert.deepEqual(w.layout.right,['controls','performance','recorder']);
  w.setArranging(false);assert.equal(w.widgets.get('performance').tools.hidden,true);
  assert.equal(h.root.dataset.dockColumns,'2');
  h.root.fields['[data-workspace-reset]'].events.click();
  assert.deepEqual(w.layout,DEFAULT);assert.equal(original.parentElement.dataset.dockZone,'middle');
});
