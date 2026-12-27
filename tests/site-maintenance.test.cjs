const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
function pages(dir=root){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.name.startsWith('.')||e.name==='assets'||e.name==='tests'?[]:e.isDirectory()?pages(path.join(dir,e.name)):e.name.endsWith('.html')?[path.relative(root,path.join(dir,e.name)).split(path.sep).join('/')]:[]);}
const all=pages(),normal=all.filter(p=>read(p).includes('<nav class="site-nav"'));
const canonical=p=>'https://heketrocera.co.uk/'+p.replace(/index\.html$/,'');
test('24 ordinary pages share the same ordered menu, consent and motion/navigation scripts',()=>{
  const expect=['About','Heketroceran Songs','Heketroceran Songs','K.A.F.K.A-TRON','Musical Tele-Visions','Acoustic Cabinet','Optical Cabinet','Synaesthetic Cabinet','Compression Cabinet','Zines','Media Resources'];
  assert.equal(normal.length,24);
  for(const page of normal){
    const html=read(page),menu=html.match(/<nav class="site-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
    const links=[...menu.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)];
    assert.deepEqual(links.map(m=>m[2]),expect,page);
    for(const [_,url] of links){const dest=path.resolve(root,path.dirname(page),url.split('#')[0]||'.');assert.ok(fs.existsSync(dest),page+' '+url);}
    for(const script of ['site-motion','site-navigation','cookie-consent'])assert.match(html,new RegExp('src="(?:\\.\\./)*assets/'+script+'\\.js" defer'),page);
    assert.match(html,/data-site-motion/);assert.match(html,/data-cookie-settings/);
  }
});
test('ordinary pages have unique descriptions, canonical URLs and social metadata; sitemap excludes error pages',()=>{
  const sitemap=read('sitemap.xml'),locs=[...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
  assert.deepEqual(locs.sort(),normal.map(canonical).sort());assert.equal(new Set(locs).size,24);
  assert.match(read('robots.txt'),/Sitemap: https:\/\/heketrocera\.co\.uk\/sitemap\.xml/);
  const descriptions=[];
  for(const page of normal){const html=read(page);
    const d=html.match(/<meta name="description" content="([^"]+)"/);assert.ok(d,page);descriptions.push(d[1]);
    assert.ok(html.includes('rel="canonical" href="'+canonical(page)+'"'),page);
    for(const meta of ['og:title','og:description','og:image','og:url'])assert.ok(html.includes('property="'+meta+'"'),page);
  }
  assert.equal(new Set(descriptions).size,normal.length);
  for(const page of all.filter(p=>!normal.includes(p)))assert.match(read(page),/name="robots" content="noindex"/,page);
});
test('television channels are valid identifiers, decorative images have measured dimensions, and Kafka heading matches its ARIA reference',()=>{
  const js=read('assets/television.js'),ids=[...js.match(/const videoUrls = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,14);assert.ok(ids.every(id=>/^[\w-]{11}$/.test(id)));assert.equal(new Set(ids).size,14);
  assert.match(read('kafkatron/grasshoppers/index.html'),/aria-labelledby="kafkas-comedy"[\s\S]*?<h2 id="kafkas-comedy">/);
  for(const page of all)for(const [tag] of read(page).matchAll(/<img\b[^>]*>/g)){
    assert.match(tag,/\bwidth="\d+"/,page+' '+tag);assert.match(tag,/\bheight="\d+"/,page+' '+tag);
  }
});
test('motion preference is tab-session-only, writes after explicit interaction, and handles unavailable storage',()=>{
  const M=require('../assets/site-motion.js'),values=new Map(),writes=[];
  const store={getItem:k=>values.get(k),setItem(k,v){writes.push([k,v]);values.set(k,v);},removeItem(k){writes.push([k]);values.delete(k);}};
  const pref=M.createPreference(store);assert.equal(pref.paused(),false);assert.equal(writes.length,0);
  const observed=[];pref.subscribe(v=>observed.push(v));pref.set(true);assert.equal(values.get(M.KEY),'true');assert.equal(M.createPreference(store).paused(),true);
  pref.set(true);assert.equal(writes.length,1);pref.set(false);assert.equal(values.has(M.KEY),false);assert.deepEqual(observed,[true,false]);
  const restored=M.createPreference(store);pref.set(true);restored.refresh();assert.equal(restored.paused(),true);pref.set(false);restored.refresh();assert.equal(restored.paused(),false);
  const blocked=M.createPreference({getItem(){throw Error()},setItem(){throw Error()},removeItem(){throw Error()}});blocked.set(true);assert.equal(blocked.paused(),true);blocked.set(false);assert.equal(blocked.paused(),false);
});
test('decorative video loops respect tab motion preference, OS reduced motion and hidden pages',async()=>{
  const M=require('../assets/site-motion.js').createPreference(),events={},docEvents={},mediaEvents={};
  const video={playing:false,play(){this.playing=true;return Promise.resolve();},pause(){this.playing=false;}};
  const doc={hidden:false,querySelectorAll:()=>[video],addEventListener(n,f){docEvents[n]=f;}};
  const media={matches:false,addEventListener(n,f){mediaEvents[n]=f;}};
  let observe;class Observer{constructor(cb){observe=cb;}observe(){}}
  const win={matchMedia:()=>media,HeketroceraMotion:M,IntersectionObserver:Observer,addEventListener(n,f){events[n]=f;}};
  vm.runInNewContext(read('assets/visual-loops.js'),{window:win,document:doc,IntersectionObserver:Observer});
  observe([{target:video,isIntersecting:true}]);assert.equal(video.playing,true);
  M.set(true);assert.equal(video.playing,false);M.set(false);assert.equal(video.playing,true);
  media.matches=true;mediaEvents.change();assert.equal(video.playing,false);media.matches=false;mediaEvents.change();assert.equal(video.playing,true);
  doc.hidden=true;docEvents.visibilitychange();assert.equal(video.playing,false);doc.hidden=false;docEvents.visibilitychange();assert.equal(video.playing,true);
  events.pagehide();assert.equal(video.playing,false);events.pageshow();assert.equal(video.playing,true);
  observe([{target:video,isIntersecting:false}]);assert.equal(video.playing,false);
});
test('GitHub workflow includes full regression suite and syntax checks',()=>{
  const workflow=read('.github/workflows/site-checks.yml');assert.match(workflow,/push:/);assert.match(workflow,/pull_request:/);assert.match(workflow,/node --check/);assert.match(workflow,/node --test tests\/\*\.test\.cjs/);
});
test('Cabinet display names appear on every menu, page title, description, social metadata and cookie preferences and new canonical URLs',()=>{
  const names={'acoustic-cabinet':'Acoustic Cabinet','optical-cabinet':'Optical Cabinet','synaesthetic-cabinet':'Synaesthetic Cabinet','compression-cabinet':'Compression Cabinet'};
  for(const [route,name] of Object.entries(names)){
    const page=route+'/index.html',html=read(page);
    assert.ok(html.includes('<h1>'+name+'</h1>'));
    assert.match(html,new RegExp('<title>'+name+' — '));
    assert.match(html,new RegExp('property="og:title" content="'+name+' — '));
    assert.match(html,new RegExp('name="description" content="The '+name));
    assert.ok(html.includes('rel="canonical" href="https://heketrocera.co.uk/'+route+'/"'));
    for(const p of normal){
      const menu=read(p).match(/<nav class="site-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
      const link=[...menu.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/g)].find(m=>m[2]===name);
      assert.ok(link,p+' '+name);assert.equal(path.resolve(root,path.dirname(p),link[1]),path.join(root,route));
    }
  }
  for(const p of all)assert.doesNotMatch(read(p),/\b(?:Audio|Image|Signal) Toys\b/,p);
  assert.match(read('assets/cookie-consent.js'),/Remember Acoustic Cabinet layout/);
  assert.match(read('assets/cookie-consent.js'),/Remember Optical Cabinet layout/);
  assert.match(read('assets/cookie-consent.js'),/Remember Synaesthetic Cabinet layout/);
  assert.match(read('assets/cookie-consent.js'),/Remember Compression Cabinet layout/);
});

test('legacy cabinet URLs redirect to the renamed pages without instantiating duplicate workstations',()=>{
  const map={'audio-toys':'acoustic-cabinet','image-toys':'optical-cabinet','signal-toys':'synaesthetic-cabinet'};
  for(const [old,route] of Object.entries(map)){
    const html=read(old+'/index.html');
    assert.match(html,/data-legacy-cabinet-redirect/);assert.match(html,/name="robots" content="noindex"/);
    assert.ok(html.includes('rel="canonical" href="https://heketrocera.co.uk/'+route+'/"'));
    assert.ok(html.includes('http-equiv="refresh" content="0; url=../'+route+'/"'));
    assert.ok(html.includes('href="../'+route+'/"'));
    assert.doesNotMatch(html,/data-signal-toys|data-image-toys|data-audio-toys|cookie-consent\.js/);
    const code=html.match(/<script>([\s\S]*?)<\/script>/)[1];
    for(const base of ['https://heketrocera.co.uk/','http://localhost:5500/project/']){
      const location=new URL(base+old+'/?test=1#main');let target;
      vm.runInNewContext(code,{window:{location:{search:location.search,hash:location.hash,replace(v){target=new URL(v,location).href;}}}});
      assert.equal(target,base+route+'/?test=1#main');
    }
    assert.ok(!read('sitemap.xml').includes('/'+old+'/'));
  }
});
