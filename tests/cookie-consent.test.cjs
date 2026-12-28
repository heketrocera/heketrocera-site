const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {KEY,TTL,VERSION,CATEGORIES,WORKSPACE_KEYS,IMAGE_WORKSPACE_KEY,SIGNAL_WORKSPACE_KEY,COMPRESSION_WORKSPACE_KEY,CABINET_SESSION_KEYS,all,createConsent,applyMedia}=require('../assets/cookie-consent.js');

function storageHarness(){
  const values=new Map(),read=[],written=[],removed=[];
  return {values,read,written,removed,storage:{
    getItem(key){read.push(key);return values.get(key)??null;},
    setItem(key,value){written.push(key);values.set(key,value);},
    removeItem(key){removed.push(key);values.delete(key);}
  }};
}
test('no decision is fail-closed: only essential choice is inspected or saved',()=>{
  const h=storageHarness();
  const consent=createConsent(h.storage,()=>1000);
  assert.equal(consent.get(),null);
  for(const key of CATEGORIES)assert.equal(consent.allows(key),false);
  assert.deepEqual(h.read,[KEY]);assert.deepEqual(h.written,[]);
  consent.set(all(false));
  assert.deepEqual(h.written,[KEY]);
  assert.deepEqual(h.removed,[...WORKSPACE_KEYS,IMAGE_WORKSPACE_KEY,SIGNAL_WORKSPACE_KEY,COMPRESSION_WORKSPACE_KEY,...CABINET_SESSION_KEYS]);
  const next=createConsent(h.storage,()=>2000);
  assert.equal(next.get().expiresAt,1000+TTL);
  assert.equal(next.allows('youtube'),false);
  assert.equal(next.allows('workspace'),false);
});
test('separate permissions persist; revoking workspace removes its two saved layout entries',()=>{
  const h=storageHarness(),c=createConsent(h.storage,()=>2000);
  c.set({youtube:false,adobe:true,workspace:true});
  assert.equal(c.allows('youtube'),false);assert.equal(c.allows('adobe'),true);assert.equal(c.allows('workspace'),true);
  for(const key of WORKSPACE_KEYS)h.values.set(key,'layout');
  const restored=createConsent(h.storage,()=>3000);
  assert.equal(restored.allows('workspace'),true);
  restored.set({youtube:true,adobe:false,workspace:false});
  assert.equal(restored.allows('youtube'),true);assert.equal(restored.allows('adobe'),false);
  assert.ok(WORKSPACE_KEYS.every(key=>!h.values.has(key)));
});
test('version-one choices migrate with their expiry intact and all newer purposes denied',()=>{
  const h=storageHarness(),expiresAt=1000+TTL;
  h.values.set(KEY,JSON.stringify({version:1,expiresAt,youtube:true,adobe:false,workspace:true}));
  for(const key of WORKSPACE_KEYS)h.values.set(key,'audio');
  h.values.set(IMAGE_WORKSPACE_KEY,'orphan');
  const c=createConsent(h.storage,()=>2000);
  assert.equal(c.get().version,VERSION);assert.equal(c.get().expiresAt,expiresAt);
  assert.equal(c.allows('youtube'),true);assert.equal(c.allows('workspace'),true);
  assert.equal(c.allows('imageWorkspace'),false);assert.equal(c.allows('signalWorkspace'),false);assert.equal(c.allows('googleFonts'),false);
  assert.ok(WORKSPACE_KEYS.every(key=>h.values.has(key)));assert.ok(!h.values.has(IMAGE_WORKSPACE_KEY));
  assert.equal(JSON.parse(h.values.get(KEY)).version,VERSION);
});
test('version-two decisions keep their existing permissions and expiry; Synaesthetic saving requires a new opt-in',()=>{
  const h=storageHarness(),expiresAt=1500+TTL;
  h.values.set(KEY,JSON.stringify({version:2,expiresAt,youtube:true,adobe:false,workspace:true,imageWorkspace:true,googleFonts:true}));
  h.values.set(IMAGE_WORKSPACE_KEY,'image');h.values.set(SIGNAL_WORKSPACE_KEY,'orphan');
  const c=createConsent(h.storage,()=>2000);
  assert.equal(c.get().version,VERSION);assert.equal(c.get().expiresAt,expiresAt);
  assert.equal(c.allows('workspace'),true);assert.equal(c.allows('imageWorkspace'),true);assert.equal(c.allows('googleFonts'),true);
  assert.equal(c.allows('signalWorkspace'),false);assert.ok(!h.values.has(SIGNAL_WORKSPACE_KEY));assert.equal(h.values.get(IMAGE_WORKSPACE_KEY),'image');
});
test('Synaesthetic layout permission is separate, and withdrawal or expiry removes only disallowed layouts',()=>{
  const h=storageHarness();let now=2000;
  const c=createConsent(h.storage,()=>now);
  c.set({workspace:true,imageWorkspace:true,signalWorkspace:true});
  for(const k of [...WORKSPACE_KEYS,IMAGE_WORKSPACE_KEY,SIGNAL_WORKSPACE_KEY])h.values.set(k,'saved');
  const other=createConsent(h.storage,()=>now);other.set({workspace:true,imageWorkspace:true,signalWorkspace:false});
  c.refresh(true);assert.equal(c.allows('signalWorkspace'),false);assert.ok(!h.values.has(SIGNAL_WORKSPACE_KEY));
  for(const k of [...WORKSPACE_KEYS,IMAGE_WORKSPACE_KEY])assert.ok(h.values.has(k));
  c.set({signalWorkspace:true});h.values.set(SIGNAL_WORKSPACE_KEY,'saved');now+=TTL+1;c.refresh();
  assert.equal(c.allows('signalWorkspace'),false);assert.ok(!h.values.has(SIGNAL_WORKSPACE_KEY));
});
test('new font and layout preferences are independent and revocation removes only the relevant saved layout',()=>{
  const h=storageHarness(),c=createConsent(h.storage,()=>1000);
  c.set({workspace:true,imageWorkspace:true,googleFonts:true});
  for(const key of WORKSPACE_KEYS)h.values.set(key,'audio');h.values.set(IMAGE_WORKSPACE_KEY,'image');
  const other=createConsent(h.storage,()=>2000);other.set({workspace:true,imageWorkspace:false,googleFonts:false});
  c.refresh(true);assert.equal(c.allows('googleFonts'),false);assert.equal(c.allows('imageWorkspace'),false);
  assert.ok(WORKSPACE_KEYS.every(key=>h.values.has(key)));assert.ok(!h.values.has(IMAGE_WORKSPACE_KEY));
  c.set({workspace:false,imageWorkspace:true,googleFonts:false});h.values.set(IMAGE_WORKSPACE_KEY,'image');
  assert.ok(WORKSPACE_KEYS.every(key=>!h.values.has(key)));assert.ok(h.values.has(IMAGE_WORKSPACE_KEY));
});
test('choices expire and a cross-tab refusal updates other open pages',()=>{
  const h=storageHarness();let now=1000;
  const c=createConsent(h.storage,()=>now);
  const events=[];c.subscribe(choice=>events.push(choice));
  c.set(all(true));
  const other=createConsent(h.storage,()=>now);
  other.set(all(false));c.refresh(true);
  assert.equal(c.allows('youtube'),false);assert.equal(events.at(-1).workspace,false);
  now+=TTL+1;c.refresh();
  assert.equal(c.get(),null);
  assert.ok(!h.values.has(KEY));assert.equal(events.at(-1),null);
});
test('when older tab reaches its expiry, a renewed choice in another tab is not erased',()=>{
  const h=storageHarness();let now=1000;
  const old=createConsent(h.storage,()=>now);old.set(all(false));
  now+=TTL-500;
  const other=createConsent(h.storage,()=>now);other.set(all(true));
  now+=1000;old.refresh();
  assert.equal(old.allows('youtube'),true);
  assert.ok(h.values.has(KEY));
});
test('storage disabled: choices still work in the current document',()=>{
  const c=createConsent({getItem(){throw Error('disabled');},setItem(){throw Error('disabled');},removeItem(){throw Error('disabled');}});
  assert.equal(c.allows('youtube'),false);c.set({youtube:true,adobe:false,workspace:false});
  assert.equal(c.allows('youtube'),true);assert.equal(c.allows('adobe'),false);
});
function mediaHarness(){
  const attrs=new Map(),scriptLoads=[],gates=['youtube','adobe'].map(key=>({dataset:{cookieGate:key},hidden:false}));
  const frame={dataset:{cookieCategory:'adobe',cookieSrc:'https://indd.adobe.com/example'},hidden:true,
    getAttribute:key=>attrs.get(key)??null,setAttribute:(key,value)=>attrs.set(key,value),removeAttribute:key=>attrs.delete(key),hasAttribute:key=>attrs.has(key)};
  let destroyed=0,reloaded=0;
  const tv={dataset:{cookieCategory:'youtube',cookieScript:'../assets/television.js'},
    querySelector:s=>s==='[data-tv-player]'?{replaceChildren(){destroyed++;}}:{textContent:''}};
  const doc={querySelectorAll(s){
    if(s==='[data-cookie-gate]')return gates;
    if(s==='iframe[data-cookie-src]')return [frame];
    if(s==='[data-cookie-script]')return [tv];
    throw Error(s);
  },createElement(){return {addEventListener(){},remove(){}};},head:{append:s=>scriptLoads.push(s.src)}};
  const env={location:{reload(){reloaded++;}}};
  return {doc,env,attrs,frame,tv,gates,scriptLoads,destroyed:()=>destroyed,reloaded:()=>reloaded};
}
test('Adobe and television load only with their individual permissions, and withdrawal unloads media',()=>{
  const c=createConsent(storageHarness().storage),h=mediaHarness();
  const apply=()=>applyMedia(h.doc,c,h.env);
  apply();assert.equal(h.attrs.has('src'),false);assert.deepEqual(h.scriptLoads,[]);assert.ok(h.gates.every(g=>!g.hidden));
  c.set({adobe:true});apply();
  assert.equal(h.frame.hidden,false);assert.equal(h.attrs.get('src'),h.frame.dataset.cookieSrc);
  assert.deepEqual(h.scriptLoads,[]);
  c.set({youtube:true});apply();apply();
  assert.equal(h.frame.hidden,true);assert.equal(h.attrs.has('src'),false);
  assert.deepEqual(h.scriptLoads,['../assets/television.js']);
  c.set(all(false));apply();
  assert.equal(h.destroyed(),1);assert.equal(h.reloaded(),1);
});
test('every public page loads the consent controller and offers privacy/preferences links',()=>{
  const root=path.resolve(__dirname,'..');
  function walk(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()&&e.name!=='assets'&&e.name!=='tests'&&e.name!=='.git'?walk(path.join(dir,e.name)):e.isFile()&&e.name.endsWith('.html')?[path.join(dir,e.name)]:[]);}
  const pages=walk(root);assert.ok(pages.length>=27);
  for(const page of pages){
    const html=fs.readFileSync(page,'utf8');
    if(html.includes('data-legacy-cabinet-redirect'))continue;
    assert.ok(/<script src="[^"]*assets\/cookie-consent\.js" defer><\/script>/.test(html),page);
    assert.ok(/href="[^"]*privacy-policy\/">Privacy policy<\/a>/.test(html),page);
    assert.ok(html.includes('data-cookie-settings hidden>Cookie preferences'),page);
    const foot=html.match(/<footer\b[\s\S]*?<\/footer>/i)?.[0]||'';
    const cv=foot.match(/<a href="([^"]+)"[^>]*>CV<\/a>/);
    assert.ok(cv,page+' footer CV');
    const destination=cv[1].startsWith('/')?path.join(root,cv[1]):path.resolve(path.dirname(page),cv[1]);
    assert.equal(path.resolve(destination),path.join(root,'leahs-cv'));
    assert.doesNotMatch(html.match(/<header\b[\s\S]*?<\/header>/i)?.[0]||'',/>CV<\/a>/);
    for(const tag of html.matchAll(/<(?:script|iframe)\b[^>]*>/gi))
      assert.ok(!/\ssrc\s*=\s*["'](?:https?:)?\/\//i.test(tag[0]),page+' eager external resource');
    if(page.includes('acoustic-cabinet'))assert.ok(html.indexOf('cookie-consent.js')<html.indexOf('audio-workspace.js'));
    if(page.includes('synaesthetic-cabinet'))assert.ok(html.indexOf('cookie-consent.js')<html.indexOf('signal-toys.js'));
    if(page.includes('musical-tele-visions')){
      assert.ok(!/<script[^>]*src="[^"]*television\.js"/.test(html));
      assert.ok(html.includes('data-cookie-script="../assets/television.js" data-cookie-category="youtube"'));
    }
  }
});

test('version-three decisions retain earlier layout permissions; Compression layout requires separate consent',()=>{
  const h=storageHarness(),expiresAt=1500+TTL;
  h.values.set(KEY,JSON.stringify({version:3,expiresAt,youtube:true,adobe:false,workspace:true,imageWorkspace:true,googleFonts:true,signalWorkspace:true}));
  h.values.set(SIGNAL_WORKSPACE_KEY,'signal');h.values.set(COMPRESSION_WORKSPACE_KEY,'orphan');
  const c=createConsent(h.storage,()=>2000);
  assert.equal(c.get().version,VERSION);assert.equal(c.get().expiresAt,expiresAt);
  assert.equal(c.allows('signalWorkspace'),true);assert.equal(c.allows('compressionWorkspace'),false);assert.ok(!h.values.has(COMPRESSION_WORKSPACE_KEY));
  c.set({...c.get(),compressionWorkspace:true});h.values.set(COMPRESSION_WORKSPACE_KEY,'saved');assert.equal(createConsent(h.storage,()=>2100).allows('compressionWorkspace'),true);
  c.set({...c.get(),compressionWorkspace:false});assert.equal(h.values.get(SIGNAL_WORKSPACE_KEY),'signal');assert.ok(!h.values.has(COMPRESSION_WORKSPACE_KEY));
});
