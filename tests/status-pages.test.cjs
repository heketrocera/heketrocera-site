const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.resolve(__dirname,'..');
const pages=['404.html','403.html','410.html','500.html','503.html','under-construction/index.html'];
const moths=['PhospherBatMoth1.svg','PhospherMothBat2.svg','PhospherMothBat3.svg','PhospherMothBat4.svg'];
const source=fs.readFileSync(path.join(root,'assets/status-message.js'),'utf8');

test('all six pages preserve four distinct moth/message pairs, correct directions and no carousel',()=>{
  for(const page of pages){
    const html=fs.readFileSync(path.join(root,page),'utf8');
    const variants=[...html.matchAll(/data-status-variant="(\d)" data-moth-facing="(left|right|front)"( hidden)?>/g)];
    const headings=[...html.matchAll(/<h2>([^<]+)<\/h2>/g)].map(m=>m[1]);
    const images=[...html.matchAll(/<img src="\/assets\/images\/([^"]+)"/g)].map(m=>m[1]);
    assert.deepEqual(variants.map(m=>m[1]),['1','2','3','4'],page);
    assert.deepEqual(variants.map(m=>m[2]),['left','left','right','front'],page);
    assert.equal(variants[0][3],undefined,page);
    assert.ok(variants.slice(1).every(m=>m[3]===' hidden'),page);
    assert.equal(new Set(headings).size,4,page);
    assert.deepEqual(images,moths,page);
    for(const image of images)assert.ok(fs.existsSync(path.join(root,'assets/images',image)),image);
    assert.ok(html.includes('src="/assets/status-message.js"'));
    assert.ok(html.includes('href="/">Return home</a>'));
    assert.ok(html.includes('href="/privacy-policy/">Privacy policy</a>'));
    assert.ok(html.includes('content="noindex"'));
    assert.ok(!/data-status-(?:prev|next|pause|counter|cycle)|status-card|status-controls/.test(html));
    if(page!=='under-construction/index.html')assert.ok(html.includes('<span class="status-code">'+page.slice(0,3)+'</span>'));
  }
});
function harness(random,readyState='loading',withRetry=false){
  const variants=Array.from({length:4},(_,i)=>({hidden:i!==0,dataset:{statusVariant:String(i+1)}}));
  const events={};
  let calls=0,reloads=0;
  const retry={hidden:true,addEventListener(type,fn){events.retry=fn;}};
  const document={readyState,documentElement:{dataset:{}},querySelectorAll:()=>variants,
    querySelector:()=>withRetry?retry:null,addEventListener(type,fn,opts){events[type]=fn;assert.equal(opts.once,true);}};
  const window={location:{reload(){reloads++;}}};
  const math={random(){calls++;return random;},floor:Math.floor};
  vm.runInNewContext(source,{document,window,Math:math});
  return {variants,events,document,retry,calls:()=>calls,reloads:()=>reloads};
}
test('each of the four variants can be randomly chosen before the first paint',()=>{
  for(const [random,expected] of [[0,1],[.25,2],[.5,3],[.9999,4]]){
    const h=harness(random);
    assert.equal(h.document.documentElement.dataset.statusChoice,String(expected));
    assert.equal(h.calls(),1);
    h.events.DOMContentLoaded();
    assert.deepEqual(h.variants.map(v=>v.hidden),[1,2,3,4].map(i=>i!==expected));
    assert.deepEqual(Object.keys(h.events),['DOMContentLoaded']);
    assert.equal(h.calls(),1);
  }
});
test('ready document selects exactly one message and retry remains functional without a carousel',()=>{
  const h=harness(.66,'complete',true);
  assert.deepEqual(h.variants.map(v=>v.hidden),[true,true,false,true]);
  assert.equal(h.retry.hidden,false);
  h.events.retry();assert.equal(h.reloads(),1);
  assert.equal(h.calls(),1);
  assert.ok(!/setTimeout|setInterval|requestAnimationFrame/.test(source));
});
test('style is a plain black composition with opposing image and text positions at narrow widths',()=>{
  const css=fs.readFileSync(path.join(root,'assets/status-pages.css'),'utf8');
  assert.match(css,/background:#000/);
  assert.match(css,/grid-template-areas:"illustration message"/);
  assert.match(css,/\[data-moth-facing="left"\]\{grid-template-areas:"message illustration"/);
  assert.match(css,/\[data-moth-facing="left"\]\{grid-template-columns:minmax\(0,62fr\) minmax\(0,38fr\)/);
  assert.ok(!/box-shadow|linear-gradient|radial-gradient|@keyframes|status-card/.test(css));
});
