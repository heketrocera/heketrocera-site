const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.resolve(__dirname,'..');
const pages=['404.html','403.html','410.html','500.html','503.html','under-construction/index.html'];
const moths=['PhospherBatMoth1.svg','PhospherMothBat2.svg','PhospherMothBat3.svg','PhospherMothBat4.svg'];

test('every error and holding page has four distinct local moths, clear status and a no-script homepage link',()=>{
  for(const page of pages){
    const html=fs.readFileSync(path.join(root,page),'utf8');
    const headings=[...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m=>m[1]);
    const slides=[...html.matchAll(/<div class="status-slide" data-status-slide( hidden)?>/g)];
    assert.equal(slides.length,4,page);
    assert.equal(slides[0][1],undefined,page);
    assert.ok(slides.slice(1).every(m=>m[1]===' hidden'),page);
    assert.equal(new Set(headings).size,4,page);
    const images=[...html.matchAll(/<img src="\/assets\/images\/([^"]+)"/g)].map(m=>m[1]);
    assert.deepEqual(images,moths,page);
    for(const image of images)assert.ok(fs.existsSync(path.join(root,'assets/images',image)),image);
    assert.ok(html.includes('href="/assets/site.css"'));
    assert.ok(html.includes('href="/assets/status-pages.css"'));
    assert.ok(html.includes('src="/assets/status-cycle.js"'));
    assert.ok(html.includes('href="/">Return home</a>'));
    assert.ok(html.includes('content="noindex"'));
    if(page!=='under-construction/index.html')assert.ok(html.includes('<span class="status-code">'+page.slice(0,3)+'</span>'));
  }
});

function cycleHarness(reduce=false){
  const timers=new Map(),listeners={};
  let nextId=0,reloads=0;
  function control(){return {hidden:true,textContent:'',attributes:{},events:{},
    addEventListener(n,fn){this.events[n]=fn;},setAttribute(n,v){this.attributes[n]=v;},
    click(){this.events.click?.();}};}
  const controls=Object.fromEntries(['controls','prev','next','pause','counter','announcement','retry'].map(n=>[n,control()]));
  const slides=Array.from({length:4},(_,i)=>({hidden:i!==0,querySelector:s=>({textContent:(s==='h2'?'Message ':'Copy ')+(i+1)})}));
  const reduced={matches:reduce,change:null,addEventListener(n,f){this.change=f;}};
  const panel={querySelectorAll:()=>slides,querySelector:s=>controls[s.match(/^\[data-status-(.+)\]$/)[1]]};
  const document={hidden:false,querySelector:()=>panel,addEventListener(n,f){listeners[n]=f;}};
  const window={matchMedia:()=>reduced,setTimeout(fn,ms){assert.equal(ms,8000);timers.set(++nextId,fn);return nextId;},
    clearTimeout(id){timers.delete(id);},addEventListener(n,f){listeners[n]=f;},location:{reload(){reloads++;}}};
  vm.runInNewContext(fs.readFileSync(path.join(root,'assets/status-cycle.js'),'utf8'),{document,window});
  return {slides,controls,timers,listeners,document,reduced,reloads:()=>reloads,
    tick(){assert.equal(timers.size,1);const [id,fn]=timers.entries().next().value;timers.delete(id);fn();},
    visibleIndex(){assert.equal(slides.filter(s=>!s.hidden).length,1);return slides.findIndex(s=>!s.hidden);}};
}

test('the timed eight-second cycle visits each illustration and wraps without announcing every update',()=>{
  const h=cycleHarness();
  assert.equal(h.visibleIndex(),0);assert.equal(h.controls.controls.hidden,false);
  assert.equal(h.controls.pause.textContent,'Pause');
  for(const next of [1,2,3,0]){h.tick();assert.equal(h.visibleIndex(),next);}
  assert.equal(h.controls.counter.textContent,'1 / 4');
  assert.equal(h.controls.announcement.textContent,'');
  h.controls.retry.click();assert.equal(h.reloads(),1);
});

test('manual navigation pauses, wraps, announces only the chosen message, and resumes on request',()=>{
  const h=cycleHarness();
  h.controls.prev.click();assert.equal(h.visibleIndex(),3);
  assert.equal(h.timers.size,0);assert.equal(h.controls.pause.textContent,'Play');
  assert.match(h.controls.announcement.textContent,/Message 4 of 4/);
  h.controls.next.click();assert.equal(h.visibleIndex(),0);
  h.controls.pause.click();assert.equal(h.timers.size,1);
  h.tick();assert.equal(h.visibleIndex(),1);
  h.controls.pause.click();assert.equal(h.timers.size,0);
});

test('reduced motion disables autoplay and hidden documents stop advancing',()=>{
  const h=cycleHarness(true);
  assert.equal(h.timers.size,0);assert.equal(h.controls.pause.textContent,'Play');
  h.controls.pause.click();assert.equal(h.timers.size,1);
  h.document.hidden=true;h.listeners.visibilitychange();assert.equal(h.timers.size,0);
  h.document.hidden=false;h.listeners.visibilitychange();assert.equal(h.timers.size,1);
  h.reduced.change({matches:true});assert.equal(h.timers.size,0);
  h.controls.pause.click();h.listeners.pagehide();assert.equal(h.timers.size,0);
  h.listeners.pageshow();assert.equal(h.timers.size,1);
});
