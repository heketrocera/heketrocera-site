const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const E=require('../assets/image-toys-engine.js');
const UI=require('../assets/image-toys.js');
const pixels=(w,h)=>new Uint8ClampedArray(w*h*4);

test('all page controls map to a defined state, and the independent typography windows are present',()=>{
  const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8'),s=E.defaults();
  for(const match of html.matchAll(/<(?:input|select|textarea)\b[^>]*data-key="([^"]+)"/g))assert.notEqual(E.get(s,match[1]),undefined,match[1]);
  for(const id of ['preview','sources','typography','animator','effects','modulation','xy'])assert.match(html,new RegExp('data-panel="'+id+'"'));
  for(const action of ['word','font','colour','route-text','add-layer','layer-up','layer-down','remove-layer','png','gif','webm','arrange','free-drag','xy-latch','xy-release','xy-path-play'])assert.match(html,new RegExp('data-action="'+action+'"'));
  assert.equal(new Set(E.FONTS).size,E.FONTS.length);assert.ok(E.FONTS.length>=100);
  assert.equal(new Set(E.WORDS).size,E.WORDS.length);assert.doesNotMatch(html,/<link[^>]+fonts\.googleapis\.com/);
});

test('shuffling the word and colour never changes the font or animation; choosing a font never mutates text',()=>{
  const s=E.defaults(),t={...s.text},rng=()=>.5;
  UI.shuffleProperty(s,'word',rng);assert.notEqual(s.text.word,t.word);assert.equal(s.text.font,t.font);assert.equal(s.text.colour,t.colour);assert.equal(s.text.background,t.background);
  s.text.word='Entered text';UI.shuffleProperty(s,'colour',rng);assert.equal(s.text.word,'Entered text');assert.equal(s.text.font,t.font);assert.notEqual(s.text.colour,t.colour);assert.notEqual(s.text.background,t.background);
  assert.ok(E.contrastRatio(s.text.colour,s.text.background)>=4.5);
  const before={...s.text},candidate=UI.shuffleProperty(s,'font',rng);
  assert.ok(E.FONTS.includes(candidate));assert.notEqual(candidate,s.text.font);assert.deepEqual(s.text,before);
  assert.equal(E.randomOther(['a','b'],'a',()=>0),'b');
});

test('colour shuffling always changes both colours and guarantees high luminance contrast in either direction',()=>{
  assert.equal(E.contrastRatio('#FFFFFF','#000000'),21);
  assert.equal(E.contrastRatio('#888888','#888888'),1);
  let seed=0x5ac742d1;
  const rng=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const s=E.defaults(),original={...s.text};let lightText=0,darkText=0;
  for(let i=0;i<1000;i++){
    const prev={...s.text};UI.shuffleProperty(s,'colour',rng);
    assert.notEqual(s.text.colour,prev.colour);assert.notEqual(s.text.background,prev.background);
    assert.match(s.text.colour,/^#[0-9A-F]{6}$/);assert.match(s.text.background,/^#[0-9A-F]{6}$/);
    assert.ok(E.contrastRatio(s.text.colour,s.text.background)>=4.5);
    // Contrast is symmetric; preserve all other typography and animation fields.
    assert.equal(E.contrastRatio(s.text.colour,s.text.background),E.contrastRatio(s.text.background,s.text.colour));
    const contrastBlack=colour=>E.contrastRatio(colour,'#000000');
    if(contrastBlack(s.text.colour)>contrastBlack(s.text.background))lightText++;else darkText++;
    assert.deepEqual({...s.text,colour:original.colour,background:original.background},original);
  }
  assert.ok(lightText>0&&darkText>0);
  for(let i=0;i<10;i++){
    const prev={...s.text};UI.shuffleProperty(s,'colour',()=>.5);
    assert.notEqual(s.text.colour,prev.colour);assert.notEqual(s.text.background,prev.background);
    assert.ok(E.contrastRatio(s.text.colour,s.text.background)>=4.5);
  }
});

test('Google font requests only update the font after a successful font load',async()=>{
  const status={},s=E.defaults();let behaviour='success',removed=0,requests=[];
  const ws={state:s,fontBusy:false,fontEpoch:0,fontSheet:null,q:()=>status,sync(){},env:{setTimeout(){},HeketroceraCookies:{allows:key=>key==="googleFonts"}},
    doc:{createElement(){const events={};return {events,addEventListener(n,fn){events[n]=fn;},remove(){removed++;}};},
      head:{append(link){requests.push(link.href);link.events[behaviour==='success'?'load':'error']();}},
      fonts:{async load(){return [{status:'loaded'}];}}}};
  const before={...s.text};await UI.Workspace.prototype.shuffleFont.call(ws);
  assert.ok(E.FONTS.includes(s.text.font));assert.deepEqual({...s.text,font:before.font},before);
  assert.ok(requests[0].startsWith('https://fonts.googleapis.com/css2?family='));
  assert.doesNotMatch(requests[0],/Chrysalis|text=/);
  const selected=s.text.font;behaviour='failure';await UI.Workspace.prototype.shuffleFont.call(ws);
  assert.equal(s.text.font,selected);assert.match(status.textContent,/Kept the previous/);assert.equal(removed,1);assert.equal(ws.fontBusy,false);
});

test('Google Fonts stays local and opens preferences before consent, and withdrawal removes an in-flight request',async()=>{
  const s=E.defaults(),status={},requests=[];let allowed=false,opened=0,loads=0,removed=0,link;
  const ws=Object.assign(Object.create(UI.Workspace.prototype),{state:s,fontBusy:false,fontEpoch:0,fontSheet:null,pendingFontSheet:null,exporting:null,q:()=>status,sync(){},mark(){},
    env:{setTimeout(){},HeketroceraCookies:{allows:key=>key==='googleFonts'&&allowed,openPreferences(){opened++;}}},
    doc:{createElement(){const events={};return {events,addEventListener(n,fn){events[n]=fn;},remove(){removed++;}};},
      head:{append(l){requests.push(l.href);link=l;}},fonts:{async load(){loads++;return [{status:'loaded'}];}}}});
  await ws.shuffleFont();assert.equal(opened,1);assert.deepEqual(requests,[]);assert.equal(s.text.font,E.defaults().text.font);
  allowed=true;const loading=ws.shuffleFont();assert.equal(requests.length,1);
  allowed=false;ws.updateFontPermission();assert.ok(removed>0);assert.equal(ws.fontBusy,false);
  link.events.load();await loading;assert.equal(loads,0);assert.equal(s.text.font,E.defaults().text.font);
});
test('procedural generators are deterministic, animated and periodic for a complete loop',()=>{
  const s=E.defaults().a,w=42,h=28;
  for(const source of ['interference','radial','spiral','stripes','grid','checker','noise','grain','sierpinski','carpet','mandelbrot','julia','hexagonal','truchet','solid']){
    const settings={...s,source,cycles:2},a=pixels(w,h),b=pixels(w,h),c=pixels(w,h);
    E.procedural(a,w,h,settings,.125);E.procedural(b,w,h,settings,1.125);E.procedural(c,w,h,settings,.29);
    assert.deepEqual(a,b,source);if(source!=='solid')assert.notDeepEqual(a,c,source);
    assert.ok(a.every((n,i)=>i%4!==3||n===255));
  }
});

test('all four sources can select geometrical patterns; their controls modify the rendered image',()=>{
  const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8'),s=E.defaults(),w=96,h=64;
  const sources=['sierpinski','carpet','mandelbrot','julia','hexagonal','truchet'],samples=[];
  for(const id of E.CHANNEL_IDS){
    const select=html.match(new RegExp('<select data-key="'+id+'\\.source">([\\s\\S]*?)</select>'))[1];
    for(const source of sources)assert.ok(select.includes('value="'+source+'"'),id+'.'+source);
  }
  for(const source of sources){
    const cfg={...s.a,source,frequency:4,angle:0,distortion:12,cycles:1};
    const frame=(settings,phase=.125)=>E.procedural(pixels(w,h),w,h,settings,phase);
    const a=frame(cfg);samples.push(a);
    assert.ok(new Set(a.filter((_,i)=>i%4===0)).size>1,source+' tonal variation');
    for(const [key,value] of [['frequency',9],['angle',41],['distortion',48],['cycles',3]]){
      assert.notDeepEqual(frame({...cfg,[key]:value}),a,source+' '+key);
    }
    assert.deepEqual(frame(cfg,1.125),a,source+' loop');
    assert.deepEqual(frame({...cfg,cycles:0},.1),frame({...cfg,cycles:0},.77),source+' static');
    s.a.source=source;
    const targets=E.activeTargets(s);assert.ok(targets['a.frequency']&&targets['a.cycles']&&targets['a.high.hue'],source+' targets');
  }
  for(let i=0;i<samples.length;i++)for(let j=i+1;j<samples.length;j++)assert.notDeepEqual(samples[i],samples[j],sources[i]+' vs '+sources[j]);
});

test('source-specific parameters are rendered on all four channels with the engine defaults and steps',()=>{
  const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8'),s=E.defaults();
  for(const id of E.CHANNEL_IDS){
    for(const [key,label,min,max,unit,step,value] of E.SOURCE_PARAMETER_DEFS){
      const input=html.match(new RegExp('<input type="range" data-key="'+id+'\\.'+key+'"[^>]*>'))[0];
      for(const [attr,v] of Object.entries({min,max,step,value,'data-unit':unit}))assert.ok(input.includes(attr+'="'+v+'"'),id+'.'+key+' '+attr);
      assert.equal(s[id][key],value);
    }
  }
});
test('every source-specific parameter visibly changes its own geometry, preserves periodicity and does not affect unrelated sources',()=>{
  const s=E.defaults(),w=96,h=64,frame=(source,overrides={},phase=.125)=>E.procedural(pixels(w,h),w,h,{...s.a,source,frequency:4,distortion:0,angle:0,cycles:1,...overrides},phase);
  for(const [key,label,min,max,unit,step,value,sources] of E.SOURCE_PARAMETER_DEFS){
    for(const source of sources){
      const phase=key==='tunnelTravel'?.1875:.125; // opposite integer travel speeds alias at particular phases
      const a=frame(source,{[key]:min},phase),b=frame(source,{[key]:max},phase);
      assert.notDeepEqual(a,b,source+'.'+key);
      assert.deepEqual(frame(source,{[key]:max},1+phase),b,source+' loop');
      assert.ok(b.every((n,i)=>i%4!==3||n===255));
      s.a.source=source;assert.ok(E.activeTargets(s)['a.'+key]);
    }
    assert.deepEqual(frame('grid',{[key]:min}),frame('grid',{[key]:max}),key+' grid');
    s.a.source='grid';assert.equal(E.activeTargets(s)['a.'+key],undefined);
  }
  for(const [source,key] of [['sierpinski','triangleDepth'],['carpet','carpetDepth']]){
    const covered=depth=>frame(source,{[key]:depth}).filter((v,i)=>i%4===0&&v>150).length;
    assert.ok(covered(0)>covered(2)&&covered(2)>covered(4),source+' recursively removes geometry');
  }
});


test('perspective tunnels are available on all channels and travel reverses without a loop seam',()=>{
  const s=E.defaults(),w=72,h=48,html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8'),images=[];
  const draw=(source,settings={},phase=.1875)=>E.procedural(pixels(w,h),w,h,{...s.a,source,angle:0,frequency:5,distortion:12,cycles:1,...settings},phase);
  for(const id of E.CHANNEL_IDS){
    const select=html.match(new RegExp('<select data-key="'+id+'\\.source">([\\s\\S]*?)</select>'))[1];
    for(const source of E.TUNNEL_SOURCES)assert.ok(select.includes('value="'+source+'"'),id+'.'+source);
  }
  for(const source of E.TUNNEL_SOURCES){
    const a=draw(source,{},.1875),b=draw(source,{tunnelTravel:-1},.8125);
    assert.deepEqual(a,b,source+' reverse');
    assert.deepEqual(a,draw(source,{},1.1875),source+' repeat');
    assert.notDeepEqual(a,draw(source,{},.4375),source+' advancing');
    assert.deepEqual(draw(source,{tunnelTravel:0},.1875),draw(source,{tunnelTravel:0},.4375),source+' freeze travel');
    assert.deepEqual(draw(source,{cycles:0},.1875),draw(source,{cycles:0},.4375),source+' freeze channel');
    const centre=(h/2*w+w/2)*4;assert.deepEqual([...a.slice(centre,centre+4)],[16,13,20,255],source+' vanishing point');
    assert.ok(new Set(a.filter((_,i)=>i%4===0)).size>20,source+' varied shading');
    images.push(a);
    s.a.source=source;for(const key of ['tunnelDepth','tunnelTravel','tunnelAperture','tunnelX','tunnelY','tunnelRibs'])assert.ok(E.activeTargets(s)['a.'+key],key);
    assert.equal(!!E.activeTargets(s)['a.tunnelSides'],source==='polygon-tunnel');
    assert.equal(!!E.activeTargets(s)['a.tunnelRoundness'],source==='polygon-tunnel');
    assert.equal(!!E.activeTargets(s)['a.tunnelTwist'],source!=='tunnel');
  }
  for(let i=0;i<images.length;i++)for(let j=i+1;j<images.length;j++)assert.notDeepEqual(images[i],images[j]);
  s.a.source='polygon-tunnel';s.mod.target='a.tunnelSides';s.xy.targetX='a.tunnelY';s.a.source='radial';E.repairTargets(s);
  assert.equal(s.mod.target,'a.opacity');assert.equal(s.xy.targetX,'a.opacity');
});
test('circular ribs are concentric and polygon roundness reaches the same circular geometry',()=>{
  const w=100,h=100,{a}=E.defaults(),draw=(source,settings={})=>E.procedural(pixels(w,h),w,h,{...a,source,angle:0,frequency:5,distortion:15,tunnelSides:4,tunnelRibs:8,tunnelTwist:.8,cycles:1,...settings},.1875);
  const circular=draw('tunnel'),square=draw('polygon-tunnel'),rounded=draw('polygon-tunnel',{tunnelRoundness:50}),circle=draw('polygon-tunnel',{tunnelRoundness:100});
  assert.notDeepEqual(square,rounded);assert.notDeepEqual(rounded,circle);assert.deepEqual(circle,circular);
  assert.deepEqual(circular,draw('tunnel',{tunnelTwist:-2,tunnelSides:12}));
  const at=(x,y)=>[...circular.slice((y*w+x)*4,(y*w+x)*4+4)];
  assert.deepEqual(at(70,50),at(50,70));assert.deepEqual(at(65,60),at(60,65));
  assert.notDeepEqual(circular,draw('tunnel',{tunnelRibs:3}));assert.notDeepEqual(square,draw('polygon-tunnel',{tunnelSides:6}));
  assert.notDeepEqual(draw('spiral-tunnel'),circular);assert.notDeepEqual(draw('spiral-tunnel'),square);
});
test('fractal parameters are independent XY and waveform targets, with integer rounding and safe route repair',()=>{
  const s=E.defaults();s.a.source='julia';const before={...s.a};
  const groups=E.targetGroups(s),group=groups.find(g=>g.id==='channel-a'),specific=group.sections.find(s=>s.label==='Source parameters');
  assert.deepEqual(specific.targets.map(t=>t.key),['a.iterations','a.power','a.juliaReal','a.juliaImag']);
  Object.assign(s.xy,{enabled:true,held:true,targetX:'a.juliaReal',targetY:'a.juliaImag',x:.25,y:.75});
  Object.assign(s.mod,{enabled:true,target:'a.power',shapeA:'square',mix:0,depth:100});
  let p=E.parameters(s,.125);assert.equal(p.a.juliaReal,-.75);assert.equal(p.a.juliaImag,.75);assert.equal(p.a.power,4);
  s.xy.targetX='a.iterations';s.xy.x=.123;assert.equal(E.parameters(s,.125).a.iterations,11);
  assert.deepEqual(s.a,before);assert.deepEqual(E.parameters(s,.125),E.parameters(s,1.125));
  s.a.source='carpet';E.repairTargets(s);assert.equal(s.xy.targetX,'a.opacity');assert.equal(s.xy.targetY,'a.opacity');assert.equal(s.mod.target,'a.opacity');
  assert.ok(E.activeTargets(s)['a.carpetDepth']);assert.ok(!E.activeTargets(s)['a.triangleDepth']);
});

test('the photosensitivity warning precedes the preview, and playback starts paused',()=>{
  const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8');
  const js=fs.readFileSync(require.resolve('../assets/image-toys.js'),'utf8');
  assert.match(html,/id="flash-warning"[\s\S]*?Photosensitivity warning[\s\S]*?flashing[\s\S]*?data-preview/);
  assert.match(html,/data-action="play" aria-pressed="false"[^>]*>Play<\/button>/);
  assert.match(js,/this\.playing=false;/);
});

test('channel blend and every effect have dry bypasses, and mix endpoints are exact',()=>{
  const w=3,h=2,a=Uint8ClampedArray.from([10,30,60,255,200,30,10,255,50,60,70,255,200,100,10,255,5,40,100,255,250,244,225,255]);
  const b=Uint8ClampedArray.from(a.map((x,i)=>i%4===3?255:255-x)),out=pixels(w,h);
  for(const mode of ['mix','multiply','screen','difference','mask','displace']){E.composite(a,b,out,w,h,mode,0);assert.deepEqual(out,a,mode);}
  E.composite(a,b,out,w,h,'mix',100);assert.deepEqual(out,b);
  E.composite(a,b,out,w,h,'difference',100);assert.equal(out[0],235);
  for(const name of ['displacement','rgb','dither','feedback']){
    E.effect(name,a,out,w,h,{amount:60,mix:0,param:5},.2,b);assert.deepEqual(out,a);
    E.effect(name,a,out,w,h,{amount:0,mix:100,param:5},.2,b);assert.deepEqual(out,a);
  }
});

test('RGB smooth sampling interpolates fractional horizontal and diagonal offsets, and preserves green',()=>{
  const w=4,h=4,src=pixels(w,h),out=pixels(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;src.set([[0,100,200,250][x],y*50+x,[0,100,200,250][x],255],i);}
  const cfg={amount:78.125,mix:100,param:0,sampling:'smooth',edge:'clamp',feather:0};
  const plane=c=>Array.from({length:w},(_,x)=>out[x*4+c]);
  E.effect('rgb',src,out,w,h,cfg,0);
  assert.deepEqual(plane(0),[50,150,225,250]);assert.deepEqual(plane(2),[0,50,150,225]);
  assert.ok(out.every((v,i)=>i%4!==1||v===src[i]));
  cfg.edge='wrap';E.effect('rgb',src,out,w,h,cfg,0);
  assert.deepEqual(plane(0),[50,150,225,125]);assert.deepEqual(plane(2),[125,50,150,225]);
  const n=5,diag=pixels(n,n),dst=pixels(n,n);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)diag.set([x*10+y*20,0,x*10+y*20,255],(y*n+x)*4);
  Object.assign(cfg,{param:45,amount:Math.SQRT1_2/(n*.16)*100,edge:'clamp'});
  E.effect('rgb',diag,dst,n,n,cfg,0);
  const i=(2*n+2)*4;assert.deepEqual(Array.from(dst.slice(i,i+4)),[75,0,45,255]);
});

test('RGB Pixel with Wrap and zero feather matches the previous nearest-neighbour calculation',()=>{
  const w=8,h=7,src=pixels(w,h),out=pixels(w,h);
  for(let i=0;i<src.length;i++)src[i]=i%4===3?255:(i*57)%256;
  const cfg={amount:70,mix:100,param:123,sampling:'pixel',edge:'wrap',feather:0};
  E.effect('rgb',src,out,w,h,cfg,.3);
  const d=cfg.amount/100*Math.min(w,h)*.16,angle=cfg.param*Math.PI/180,dx=d*Math.cos(angle),dy=d*Math.sin(angle);
  const sample=(x,y)=>E.mod(Math.round(y),h)*w*4+E.mod(Math.round(x),w)*4;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;assert.equal(out[i],src[sample(x+dx,y+dy)]);assert.equal(out[i+1],src[i+1]);assert.equal(out[i+2],src[sample(x-dx,y-dy)+2]);
  }
});

test('RGB feather produces a softer colour fringe without altering green, flat colour or dry bypass',()=>{
  const w=64,h=32,src=pixels(w,h),hard=pixels(w,h),soft=pixels(w,h),wet=pixels(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const j=(y*w+x)*4,v=x<w/2?0:255;src.set([v,v,v,255],j);}
  const cfg={amount:10,mix:100,param:0,sampling:'smooth',edge:'clamp',feather:0};
  E.effect('rgb',src,hard,w,h,cfg,0);cfg.feather=5;E.effect('rgb',src,soft,w,h,cfg,0);
  const maxStep=(data,c)=>Math.max(...Array.from({length:w-1},(_,x)=>Math.abs(data[4*(x+1)+c]-data[4*x+c])));
  for(const c of [0,2])assert.ok(maxStep(soft,c)<maxStep(hard,c));
  assert.ok(soft.every((v,i)=>i%4!==1||v===src[i]));
  assert.equal(soft[0],0);assert.equal(soft[(w-1)*4],255);
  cfg.mix=50;E.effect('rgb',src,wet,w,h,cfg,0);
  for(let i=0;i<wet.length;i++)assert.ok(Math.abs(wet[i]-(src[i]+soft[i])/2)<=1);
  cfg.mix=0;E.effect('rgb',src,wet,w,h,cfg,0);assert.deepEqual(wet,src);
  cfg.mix=100;cfg.amount=0;E.effect('rgb',src,wet,w,h,cfg,0);assert.deepEqual(wet,src);
  cfg.amount=100;for(let i=0;i<src.length;i+=4)src.set([12,123,240,255],i);
  for(const edge of ['clamp','wrap']){cfg.edge=edge;E.effect('rgb',src,wet,w,h,cfg,0);assert.deepEqual(wet,src);}
});

test('fractional feather agrees with direct convolution for larger radii and both boundaries',()=>{
  const w=80,h=60,src=pixels(w,h),out=pixels(w,h);
  for(let i=0;i<src.length;i++)src[i]=i%4===3?255:(i*37+(i>>7)*59)%256;
  const cfg={amount:.001,mix:100,param:0,sampling:'pixel',feather:5,edge:'clamp'};
  const radius=cfg.feather*Math.min(w,h)/200,r=Math.floor(radius),f=radius-r;
  for(const wrap of [false,true]){
    cfg.edge=wrap?'wrap':'clamp';
    let reference=Float64Array.from(src);
    const bound=(x,n)=>wrap?E.mod(x,n):E.clamp(x,0,n-1);
    for(const vertical of [false,false,true,true]){
      const next=Float64Array.from(reference);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(const c of [0,2]){
        let sum=0;
        for(let k=-r-1;k<=r+1;k++){
          const weight=Math.abs(k)>r?f:1;
          sum+=weight*reference[(bound(y+(vertical?k:0),h)*w+bound(x+(vertical?0:k),w))*4+c];
        }
        next[(y*w+x)*4+c]=sum/(2*r+1+2*f);
      }
      reference=next;
    }
    E.effect('rgb',src,out,w,h,cfg,0);
    assert.ok(out.every((v,i)=>Math.abs(v-reference[i])<=.5001));
  }
});

test('bitcrusher quantises individual channels and independently reduces spatial sampling',()=>{
  const w=5,h=3,src=pixels(w,h),out=pixels(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)src.set([20+x*45+y*5,128+y*25,240-x*40,255],(y*w+x)*4);
  const cfg={mix:100,bits:1,block:1};
  E.effect('bitcrusher',src,out,w,h,cfg,0);
  for(let i=0;i<out.length;i++)assert.equal(out[i],i%4===3?255:(src[i]>=128?255:0));
  cfg.bits=4;E.effect('bitcrusher',src,out,w,h,cfg,0);assert.ok(out.every((v,i)=>i%4===3||v%17===0));
  cfg.bits=8;cfg.block=2;E.effect('bitcrusher',src,out,w,h,cfg,0);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const bx=Math.floor(x/2)*2,by=Math.floor(y/2)*2,i=(y*w+x)*4,j=(by*w+bx)*4;
    assert.deepEqual(Array.from(out.slice(i,i+4)),Array.from(src.slice(j,j+4)));
  }
  cfg.mix=50;E.effect('bitcrusher',src,out,w,h,cfg,0);
  assert.equal(out[4],42); // 65 dry and 20 held; clamped-array round-to-even
  cfg.mix=0;E.effect('bitcrusher',src,out,w,h,cfg,0);assert.deepEqual(src,out);
  cfg.mix=100;cfg.block=1;E.effect('bitcrusher',src,out,w,h,cfg,0);assert.deepEqual(src,out);
});

test('the eight rack panels match the engine order, and effect controls are available modulation targets',()=>{
  const s=E.defaults(),html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8');
  assert.deepEqual(Array.from(html.matchAll(/data-effect="([^"]+)"/g),m=>m[1]),s.order);
  assert.equal(s.effects.bitcrusher.enabled,false);
  for(const [key,target] of [['effects.rgb.feather',[0,5]],['effects.bitcrusher.bits',[1,8]],['effects.bitcrusher.block',[1,32]],['effects.colour.frequency',[.25,16]],['effects.colour.saturation',[0,100]],['effects.colour.angle',[0,360]],['effects.time.delay',[0,1000]],['effects.time.decay',[0,100]],['effects.ascii.cell',[6,32]]]){
    assert.deepEqual(E.activeTargets(s)[key].slice(1),target);
    Object.assign(s.xy,{enabled:true,held:true,targetX:key,x:.5});
    assert.equal(E.get(E.parameters(s,.3),key),(target[0]+target[1])/2);
  }
});

test('colour frequency preserves brightness while repeating and animating a hue palette',()=>{
  const w=9,h=3,src=pixels(w,h),out=pixels(w,h),repeat=pixels(w,h),a=pixels(w,h);
  for(let i=0;i<src.length;i+=4)src.set([120,120,120,255],i);
  const settings={...E.defaults().effects.colour,map:'horizontal',frequency:1,angle:0,cycles:2,saturation:100,mix:100};
  E.effect('colour',src,out,w,h,settings,0);
  assert.deepEqual(Array.from(out.slice(0,4)),Array.from(out.slice((w-1)*4,w*4)));
  assert.notDeepEqual(Array.from(out.slice(0,4)),Array.from(out.slice(4,8)));
  for(let i=0;i<out.length;i+=4)assert.ok(Math.abs(.2126*out[i]+.7152*out[i+1]+.0722*out[i+2]-120)<.51);
  E.effect('colour',src,a,w,h,settings,.125);assert.notDeepEqual(out,a);
  E.effect('colour',src,repeat,w,h,settings,1.125);assert.deepEqual(a,repeat);
  settings.cycles=0;E.effect('colour',src,a,w,h,settings,.3);assert.deepEqual(out,a);
  for(const map of ['luminance','vertical','radial']){
    settings.map=map;E.effect('colour',src,a,w,h,settings,.1);
    assert.ok(a.every((v,i)=>i%4!==3||v===255));
  }
  src.set([0,0,0,255,255,255,255,255,100,180,20,255]);
  E.effect('colour',src,out,w,h,settings,0);
  assert.deepEqual(Array.from(out.slice(0,8)),Array.from(src.slice(0,8)));
  settings.saturation=0;E.effect('colour',src,out,w,h,settings,0);assert.equal(out[8],out[9]);assert.equal(out[9],out[10]);
  settings.mix=0;E.effect('colour',src,out,w,h,settings,0);assert.deepEqual(out,src);
});

test('time displacement samples earlier frames across a spatial gradient, with interpolated taps and echo',()=>{
  const w=5,h=1,src=pixels(w,h),out=pixels(w,h),history=new E.TimeHistory(),duration=2,fps=4;
  for(let i=0;i<=4;i++){
    for(let k=0;k<src.length;k+=4)src.set([i*50,i*50,i*50,255],k);
    history.capture(src,i/(fps*duration),duration,fps,true);
  }
  const cfg={...E.defaults().effects.time,map:'horizontal',delay:1000,mix:100,echo:false,decay:100};
  E.effect('time',src,out,w,h,cfg,0,null,null,history);
  assert.deepEqual(Array.from({length:w},(_,i)=>out[i*4]),[200,150,100,50,0]);
  cfg.map='uniform';cfg.delay=375;E.effect('time',src,out,w,h,cfg,0,null,null,history);assert.equal(out[0],125);
  cfg.delay=1000;cfg.echo=true;E.effect('time',src,out,w,h,cfg,0,null,null,history);assert.equal(out[0],100);
  cfg.decay=50;E.effect('time',src,out,w,h,cfg,0,null,null,history);assert.equal(out[0],143);
  cfg.decay=0;E.effect('time',src,out,w,h,cfg,0,null,null,history);assert.deepEqual(out,src);
  cfg.echo=false;cfg.map='luminance';E.effect('time',src,out,w,h,cfg,0,null,null,history);assert.ok(Math.abs(out[0]-43)<=1);
  cfg.mix=0;E.effect('time',src,out,w,h,cfg,0,null,null,history);assert.deepEqual(out,src);
  cfg.mix=100;cfg.delay=0;E.effect('time',src,out,w,h,cfg,0,null,null,history);assert.deepEqual(out,src);
});

test('time history is bounded, copies source frames, survives loop wrap, and does not advance when paused',()=>{
  const hist=new E.TimeHistory(),src=Uint8ClampedArray.of(12,34,56,255);
  hist.capture(src,.9,2,10);src[0]=99;hist.capture(src,.95,2,10);
  assert.equal(hist.frames[0].data[0],12);
  hist.capture(src,.05,2,10);assert.ok(Math.abs(hist.time-.3)<1e-9);
  const before=hist.frames.length,time=hist.time;hist.capture(src,.08,2,10,false);
  assert.equal(hist.time,time);assert.equal(hist.frames.length,before);
  for(let i=0;i<400;i++)hist.capture(src,E.mod(.05+(i+1)/20),2,10);
  assert.ok(hist.frames.length<=14);assert.ok(hist.time-hist.frames[0].time>=1);
  const larger=new Uint8ClampedArray(4*640*480);
  for(let i=0;i<90;i++)hist.capture(larger,E.mod(i/60),2,30);
  assert.ok(hist.frames.reduce((sum,f)=>sum+f.data.byteLength,0)<=48*1024*1024);
  hist.capture(src,0,4,24);assert.equal(hist.frames.length,1);assert.equal(hist.time,0);
  hist.clear();assert.equal(hist.frames.length,0);
});

test('ASCII maps luminance to ordered glyph density, inverts it, and supports custom and source colours',()=>{
  const w=18,h=8,src=pixels(w,h),out=pixels(w,h),cfg={...E.defaults().effects.ascii,cell:6,mode:'mono',foreground:'#FFFFFF',background:'#000000',mix:100};
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const v=x<6?0:x<12?128:255;src.set([v,v,v,255],(y*w+x)*4);}
  const density=(data,cell)=>{let n=0;for(let y=0;y<h;y++)for(let x=cell*6;x<(cell+1)*6;x++)n+=data[(y*w+x)*4]===255;return n;};
  E.effect('ascii',src,out,w,h,cfg,0);
  const d=[0,1,2].map(i=>density(out,i));assert.equal(d[0],0);assert.ok(d[1]>0&&d[2]>d[1]);
  cfg.invert=true;E.effect('ascii',src,out,w,h,cfg,0);assert.equal(density(out,0),d[2]);assert.equal(density(out,2),d[0]);assert.ok(density(out,1)>0&&density(out,1)<=d[1]);
  cfg.invert=false;cfg.foreground='#12ABEF';cfg.background='#123456';
  for(const characters of ['classic','digits','binary']){
    cfg.characters=characters;E.effect('ascii',src,out,w,h,cfg,0);
    assert.deepEqual(Array.from(out.slice(0,4)),[18,52,86,255]);
    assert.ok(Array.from({length:w*h},(_,i)=>out[i*4+1]).includes(171));
  }
  cfg.mode='source';cfg.characters='classic';cfg.background='#000000';
  for(let i=0;i<src.length;i+=4)src.set([70,220,130,255],i);
  E.effect('ascii',src,out,w,h,cfg,0);assert.ok(out.some((v,i)=>i%4===1&&v===220));
  cfg.mix=0;E.effect('ascii',src,out,w,h,cfg,0);assert.deepEqual(out,src);
  // Partial cells at canvas edges remain valid and are not lost.
  cfg.mix=100;const tiny=pixels(3,2),small=pixels(3,2);tiny.fill(255);
  E.effect('ascii',tiny,small,3,2,cfg,0);assert.ok(small.every((v,i)=>i%4!==3||v===255));
});

test('dual modulation and graph map live parameters without changing base settings',()=>{
  const s=E.defaults();s.xy.enabled=true;s.xy.mode='graph';s.xy.points=[{x:0,y:.1},{x:1,y:.9}];
  const base=JSON.stringify(s),p=E.parameters(s,.25);assert.equal(p.a.frequency,12.5);assert.equal(p.a.distortion,50);
  assert.equal(JSON.stringify(s),base);assert.deepEqual(E.parameters(s,1.25),p);
  s.mod.enabled=true;s.mod.target='a.distortion';s.mod.shapeA='square';s.mod.shapeB='flat';s.mod.mix=100;s.mod.depth=100;
  assert.equal(E.parameters(s,.25).a.distortion,50);
  s.mod.mix=0;assert.equal(E.parameters(s,.25).a.distortion,100);
  s.xy.motion='step';s.mod.enabled=false;assert.equal(E.parameters(s,.25).a.frequency,1);
  s.xy.points=[{x:.5,y:.4,handle:{x:.4,y:.4}}];assert.equal(E.parameters(s,.8).a.frequency,12.5);
});

test('graph anchors and Bezier handles remain editable with the playhead running',()=>{
  const ws={state:E.defaults(),playing:true,phase:.42,exporting:null,selected:-1,gesture:null,coords:e=>({x:e.x,y:e.y}),
    nearPoint(pos){return this.state.xy.points.findIndex(p=>Math.hypot(p.x-pos.x,p.y-pos.y)<.1);},
    surface:{focus(){},setPointerCapture(){}},drawPath(){},mark(){},status(){}};
  ws.state.xy.mode='graph';ws.state.xy.enabled=true;
  const event=(x,y,altKey=false,target={dataset:{}})=>({button:0,isPrimary:true,pointerId:1,x,y,altKey,target,preventDefault(){},type:'pointerup'});
  const down=e=>UI.Workspace.prototype.pointDown.call(ws,e),move=e=>UI.Workspace.prototype.pointMove.call(ws,e),up=e=>UI.Workspace.prototype.pointUp.call(ws,e);
  down(event(.2,.3));up(event(.2,.3));down(event(.8,.7));up(event(.8,.7));assert.equal(ws.state.xy.points.length,2);
  down(event(.2,.3,true));move(event(.4,.55,true));up(event(.4,.55,true));
  assert.deepEqual([ws.state.xy.points[0].x,ws.state.xy.points[0].y],[.2,.3]);assert.ok(Math.abs(ws.state.xy.points[0].handle.x-.2)<1e-8);
  down(event(.2,.3));move(event(.3,.35));up(event(.3,.35));
  assert.equal(ws.state.xy.points[0].x,.3);assert.equal(ws.playing,true);assert.equal(ws.phase,.42);
  down(event(.3,.35,true));up(event(.3,.35,true));assert.equal(ws.state.xy.points[0].handle,undefined);
});

test('XY pad gates modulation on momentary hold and latch without changing base parameters',()=>{
  const s=E.defaults(),xy=s.xy;xy.enabled=true;xy.x=.25;xy.y=.8;
  const base=s.a.frequency,distortion=s.a.distortion;
  assert.equal(E.parameters(s,.2).a.frequency,base);
  xy.held=true;
  assert.equal(E.parameters(s,.2).a.frequency,1+23*.25);
  assert.equal(E.parameters(s,.2).a.distortion,80);
  xy.held=false;assert.equal(E.parameters(s,.2).a.distortion,distortion);
  xy.latched=true;assert.equal(E.parameters(s,.2).a.distortion,80);
  xy.enabled=false;assert.equal(E.parameters(s,.2).a.frequency,base);
  assert.equal(s.a.frequency,base);
});

test('visual arpeggio supports step count, direction, range, gate and independent axes',()=>{
  const a={...E.defaults().xy.arp,cycles:1,gate:100,range:40,axis:'x'},base={x:.5,y:.5};
  const round=n=>Math.round(n*1000)/1000;
  const xs=()=>Array.from({length:E.arpPlan(a).length},(_,i)=>round(E.visualArp(base,a,(i+.1)/E.arpPlan(a).length).x));
  assert.deepEqual(xs(),[.3,.433,.567,.7]);
  a.direction='down';assert.deepEqual(xs(),[.7,.567,.433,.3]);
  a.direction='updown';assert.deepEqual(xs(),[.3,.433,.567,.7,.567,.433]);
  a.steps=9;assert.deepEqual(xs(),[.3,.433,.567,.7,.567,.433,.3,.433,.567]);
  a.direction='up';a.steps=4;a.gate=50;
  assert.equal(E.visualArp(base,a,.02).y,.5);
  assert.equal(E.visualArp(base,a,.2).x,.5);assert.equal(E.visualArp(base,a,.2).gateOpen,false);
  a.gate=100;a.axis='y';assert.equal(E.visualArp(base,a,.02).x,.5);assert.equal(E.visualArp(base,a,.02).y,.3);
  a.axis='xy';assert.equal(E.visualArp(base,a,.02).x,.3);
  a.range=0;assert.equal(E.visualArp(base,a,.02).x,.5);
});

test('every pattern and direction remains in range and repeats across loop boundaries with a performance origin',()=>{
  const a={...E.defaults().xy.arp,enabled:true,axis:'xy',cycles:7,range:95,gate:65};
  for(const pattern of Object.keys(E.ARP_PATTERNS))for(const direction of ['up','down','updown'])for(const steps of [0,1,5,16]){
    Object.assign(a,{pattern,direction,steps});
    for(const base of [{x:0,y:1},{x:.5,y:.5},{x:.95,y:.01}])for(const phase of [0,.04,.137,.25,.5,.99]){
      const first=E.visualArp(base,a,phase,.137),repeat=E.visualArp(base,a,phase+1,.137);
      assert.deepEqual(first,repeat,pattern+' '+direction+' '+steps);
      assert.ok(first.x>=0&&first.x<=1&&first.y>=0&&first.y<=1);
    }
  }
});

test('graph arpeggiation follows live edited points and pauses without removing them',()=>{
  const s=E.defaults(),xy=s.xy;Object.assign(xy,{enabled:true,mode:'graph',points:[{x:.1,y:.1},{x:.9,y:.9}]});
  Object.assign(xy.arp,{enabled:true,axis:'xy',range:20,gate:100,cycles:2});
  const first=E.xyPosition(xy,.05);assert.equal(first.active,true);
  assert.notEqual(first.x,first.baseX);
  xy.points[0].x=.5;
  const edited=E.xyPosition(xy,.05);assert.notEqual(edited.x,first.x);
  xy.graphPlaying=false;assert.equal(E.xyPosition(xy,.05).active,false);assert.equal(E.parameters(s,.05).a.frequency,s.a.frequency);
  assert.equal(xy.points.length,2);
  xy.graphPlaying=true;assert.deepEqual(E.xyPosition(xy,.05),edited);
});

test('pad controller supports momentary drag, double-tap latch, release and keyboard holds',()=>{
  let now=0;
  const ws=Object.assign(Object.create(UI.Workspace.prototype),{state:E.defaults(),playing:true,phase:.23,exporting:null,selected:-1,gesture:null,xyLastTap:null,xyKeyHeld:false,
    env:{performance:{now:()=>now}},coords:e=>({x:e.clientX/100,y:e.clientY/100}),
    surface:{focus(){},setPointerCapture(){}},drawPath(){},mark(){}});
  const xy=ws.state.xy;xy.enabled=true;xy.arp.enabled=true;
  const pointer=(type,x=30,y=60)=>({type,clientX:x,clientY:y,button:0,isPrimary:true,pointerId:1,preventDefault(){},target:{dataset:{}}});
  const key=(key,repeat=false)=>({key,repeat,preventDefault(){}});
  ws.pointDown(pointer('pointerdown'));assert.equal(xy.held,true);assert.equal(xy.arp.startPhase,.23);
  ws.phase=.3;ws.pointMove(pointer('pointermove',65,25));assert.equal(xy.x,.65);assert.equal(xy.arp.startPhase,.23);
  ws.pointUp(pointer('pointerup',65,25));assert.equal(xy.held,false);assert.equal(xy.latched,false);
  now=500;ws.pointDown(pointer('pointerdown'));now=550;ws.pointUp(pointer('pointerup'));
  now=650;ws.phase=.4;ws.pointDown(pointer('pointerdown'));now=700;ws.pointUp(pointer('pointerup'));
  assert.equal(xy.latched,true);assert.equal(xy.held,false);assert.equal(xy.arp.startPhase,.4);
  ws.phase=.6;ws.pointDown(pointer('pointerdown'));ws.pointMove(pointer('pointermove',80,20));ws.pointUp(pointer('pointercancel',80,20));
  assert.equal(xy.latched,true);assert.equal(xy.held,false);assert.equal(xy.arp.startPhase,.4);
  ws.keyPoint(key('Escape'));assert.equal(xy.latched,false);
  ws.keyPoint(key(' '));assert.equal(xy.held,true);assert.equal(xy.arp.startPhase,.6);
  ws.phase=.7;ws.keyPoint(key(' ',true));assert.equal(xy.arp.startPhase,.6);
  ws.keyPointUp(key(' '));assert.equal(xy.held,false);
  ws.keyPoint(key('l'));assert.equal(xy.latched,true);ws.releaseXY();assert.equal(xy.latched,true);
  ws.releaseXY(true);assert.equal(xy.latched,false);
});

function fakeCanvas(w=1,h=1){
  const ctx={createImageData:(w,h)=>({data:pixels(w,h)}),putImageData(im){this.image=new Uint8ClampedArray(im.data);},
    save(){},restore(){},setTransform(){},clearRect(){},fillRect(){},drawImage(){},translate(){},rotate(){},scale(){},fillText(){},measureText(t){return {width:t.length*5};},
    getImageData:(x,y,w,h)=>({data:pixels(w,h)})};
  return {width:w,height:h,getContext:()=>ctx,ctx};
}
test('warmed time displacement loops identically and renderer resets its independent history',()=>{
  const s=E.defaults(),w=24,h=16,r=new E.Renderer(fakeCanvas(w,h),fakeCanvas);r.resize(w,h);
  Object.assign(s.effects.time,{enabled:true,delay:1000,echo:true,decay:70,map:'horizontal'});
  s.duration=2;s.fps=12;
  const count=s.duration*s.fps,warm=UI.temporalWarmupCount(s);
  assert.equal(warm,13);
  for(let i=warm;i>0;i--)r.render(s,E.mod(-i/count));
  const first=Array.from({length:count},(_,i)=>Uint8ClampedArray.from(r.render(s,i/count).data));
  for(let i=0;i<count;i++)assert.deepEqual(Uint8ClampedArray.from(r.render(s,i/count).data),first[i]);
  const length=r.timeHistory.frames.length;r.render(s,.9,false);assert.equal(r.timeHistory.frames.length,length);
  r.reset();assert.equal(r.timeHistory.frames.length,0);
  r.render(s,.2);assert.equal(r.timeHistory.frames.length,1);
  s.effects.time.enabled=false;r.render(s,.3,false);assert.equal(r.timeHistory.frames.length,0);
  assert.equal(UI.temporalWarmupCount(s),0);
});

test('feedback keeps previous pixels only while enabled, reset restores a fresh deterministic frame',()=>{
  const s=E.defaults(),r=new E.Renderer(fakeCanvas(24,16),fakeCanvas);r.resize(24,16);
  const first=Uint8ClampedArray.from(r.render(s,.1).data);
  assert.equal(r.previous,null);
  s.effects.feedback.enabled=true;r.render(s,.1);assert.ok(r.previous);
  const second=Uint8ClampedArray.from(r.render(s,.4).data);r.reset();
  const fresh=Uint8ClampedArray.from(r.render(s,.4).data);assert.notDeepEqual(second,fresh);
  r.reset();assert.deepEqual(Uint8ClampedArray.from(r.render(s,.1).data),first);
  r.render(s,.2,false);assert.ok(r.previous);s.effects.feedback.enabled=false;r.render(s,.2);assert.equal(r.previous,null);
});

test('static typography uses chosen text regardless of animator scope; all text modes render',()=>{
  const s=E.defaults().text,c=fakeCanvas(240,100);s.word='First\nSecond';s.scope='whole';let rendered=[];
  c.ctx.fillText=t=>rendered.push(t);
  E.paintText(c.ctx,240,100,s,.1,false);assert.deepEqual(rendered,['First','Second']);
  for(const mode of ['wave','rotate','scale','tracking','scatter','flicker','typewriter','scramble','orbit','colour','extrusion']){
    s.mode=mode;rendered=[];E.paintText(c.ctx,240,100,s,.3,true);assert.ok(rendered.length>=2,mode);
  }
});

// Independently read the fixed nine-bit LZW blocks of our generated GIF.
function decodedGif(bytes){
  const u16=i=>bytes[i]|bytes[i+1]<<8,frames=[];let p=13+256*3;
  while(p<bytes.length){
    const type=bytes[p++];if(type===0x3b)break;
    if(type===0x21){p++;while(bytes[p])p+=bytes[p]+1;p++;continue;}
    assert.equal(type,0x2c);const w=u16(p+4),h=u16(p+6);p+=9;assert.equal(bytes[p++],8);
    const stream=[];while(bytes[p]){const n=bytes[p++];for(let j=0;j<n;j++)stream.push(bytes[p++]);}p++;
    let bit=0,dict=[],next=258,prev=null,indices=[];
    while(bit+9<=stream.length*8){
      let v=0;for(let k=0;k<9;k++,bit++)v|=((stream[bit>>3]>>(bit%8))&1)<<k;
      if(v===256){dict=Array.from({length:256},(_,n)=>[n]);next=258;prev=null;continue;}
      if(v===257)break;
      const entry=dict[v]||(v===next&&prev?[...prev,prev[0]]:null);assert.ok(entry,'invalid LZW code '+v);
      indices.push(...entry);if(prev)dict[next++]=[...prev,entry[0]];prev=entry;
    }
    assert.equal(indices.length,w*h);frames.push(indices);
  }
  return frames;
}
test('GIF encoder writes valid repeating frames and preserves 3:3:2 palette indices',async()=>{
  const w=50,h=30,writer=new E.GifWriter(w,h,4),samples=[];
  for(let frame=0;frame<3;frame++){
    const rgba=pixels(w,h);for(let i=0;i<rgba.length;i++)rgba[i]=i%4===3?255:((i*71+frame*17)^(i>>3))&255;
    samples.push(Array.from({length:w*h},(_,i)=>(rgba[i*4]&224)|((rgba[i*4+1]&224)>>3)|(rgba[i*4+2]>>6)));
    writer.add(rgba,frame===1?5:4);
  }
  const blob=writer.finish(),bytes=new Uint8Array(await blob.arrayBuffer());assert.equal(blob.type,'image/gif');assert.equal(Buffer.from(bytes.slice(0,6)).toString(),'GIF89a');
  assert.ok(Buffer.from(bytes).includes(Buffer.from('NETSCAPE2.0')));assert.equal(bytes.at(-1),0x3b);assert.deepEqual(decodedGif(bytes),samples);
  const s=E.defaults();assert.equal(UI.gifPlan(s).allowed,true);s.resolution='640x480';s.duration=8;s.fps=30;assert.equal(UI.gifPlan(s).allowed,false);
});

test('transparent GIF reserves the transparent palette index, preserves black and white, and resets each frame',async()=>{
  const writer=new E.GifWriter(3,1,4,true,50);
  const frame=Uint8ClampedArray.of(255,0,0,100,0,0,0,255,255,255,255,255);
  writer.add(frame);writer.add(Uint8ClampedArray.of(0,0,0,255,255,0,0,0,255,255,255,130));
  const bytes=new Uint8Array(await writer.finish().arrayBuffer()),frames=decodedGif(bytes);
  assert.deepEqual(frames,[[0,1,252],[1,0,252]]);
  const gce=Array.from(bytes).findIndex((v,i)=>v===0x21&&bytes[i+1]===0xf9);
  assert.equal(bytes[gce+3],9);assert.equal(bytes[gce+6],0);
  assert.deepEqual(Array.from(bytes.slice(13+3,13+6)),[0,0,0]);
  assert.deepEqual(Array.from(bytes.slice(13+252*3,13+253*3)),[255,255,255]);
});

test('transparent output retains partial alpha; black and custom backgrounds deliberately flatten it',()=>{
  const s=E.defaults(),r=new E.Renderer(fakeCanvas(2,1),fakeCanvas);r.resize(2,1);
  s.layerOrder=['a'];Object.assign(s.a,{source:'solid',visible:true,opacity:50,high:'#FF0000',blendMode:'normal'});
  s.output.background='transparent';assert.deepEqual(Array.from(r.render(s,0).data.slice(0,4)),[255,0,0,128]);
  s.output.background='black';assert.deepEqual(Array.from(r.render(s,0).data.slice(0,4)),[128,0,0,255]);
  s.output.background='colour';s.output.colour='#0000FF';assert.deepEqual(Array.from(r.render(s,0).data.slice(0,4)),[128,0,127,255]);
});

test('transparent effects cannot create opaque pixels from an empty source, and RGB fringes carry sampled alpha',()=>{
  const w=8,h=4,src=pixels(w,h),out=pixels(w,h),s=E.defaults();
  for(const name of s.order){
    const cfg=s.effects[name];E.effect(name,src,out,w,h,cfg,.1,src,{},new E.TimeHistory(),true);
    assert.ok(out.every((v,i)=>i%4!==3||v===0),name);
  }
  const j=(1*w+3)*4;src.set([255,255,255,255],j);
  const rgb={amount:100,mix:100,param:0,sampling:'pixel',edge:'clamp',feather:0};
  E.effect('rgb',src,out,w,h,rgb,0,null,{},null,true);
  assert.ok(out[(1*w+2)*4+3]>0);assert.ok(out[(1*w+4)*4+3]>0);assert.equal(out[3],0);
  rgb.mix=0;E.effect('rgb',src,out,w,h,rgb,0,null,{},null,true);assert.deepEqual(out,src);
});

test('new text modes use the original glyphs or clips, repeat at the loop boundary and have a zero-amount bypass',()=>{
  const s=E.defaults().text;s.word='ABCD';s.scope='character';s.offset=21;
  const modes=['stretch','shear','flip','bend','pendulum','slice','dissolve','scan','outline','glyphshuffle','radial','spiral','tunnel'];
  const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8');
  function paint(mode,phase,amount){
    const c=fakeCanvas(180,100),calls=[];
    for(const name of ['save','restore','setTransform','clearRect','fillRect','translate','rotate','scale','transform','beginPath','rect','clip','fillText','strokeText'])
      c.ctx[name]=(...args)=>calls.push([name,...args]);
    E.paintText(c.ctx,180,100,{...s,mode,amount},phase,true);return calls;
  }
  const base=paint('wave',.125,0);
  for(const mode of modes){
    assert.match(html,new RegExp('value="'+mode+'"'));
    assert.deepEqual(paint(mode,.125,55),paint(mode,1.125,55),mode+' periodic');
    assert.deepEqual(paint(mode,.125,0),base,mode+' dry');
    assert.notDeepEqual(paint(mode,.125,80),base,mode+' changes glyph rendering');
  }
});

test('rack and window ordering moves exactly one item and keeps boundary moves stable',()=>{
  assert.deepEqual(UI.moveItem(['a','b','c'],'b',-1),['b','a','c']);
  assert.deepEqual(UI.moveItem(['a','b','c'],'a',-1),['a','b','c']);
  assert.deepEqual(UI.moveItem(['a','b','c'],'c',1),['a','b','c']);
});

test('layer stack starts with A above B, adds only four channels, and keeps stable channel IDs',()=>{
  const s=E.defaults();assert.deepEqual(s.layerOrder,['a','b']);
  assert.equal(s.a.blendMode,'difference');assert.equal(s.b.blendMode,'normal');
  assert.equal(E.addLayer(s),'c');assert.deepEqual(s.layerOrder,['c','a','b']);
  assert.equal(E.addLayer(s),'d');assert.deepEqual(s.layerOrder,['d','c','a','b']);
  assert.equal(E.addLayer(s),null);assert.equal(s.layerOrder.length,4);
  s.xy.targetX='d.opacity';s.xy.targetY='c.frequency';s.mod.target='d.distortion';
  assert.ok(E.activeTargets(s)['d.opacity']);
  s.d.source='text';assert.equal(E.removeLayer(s,'d'),true);assert.equal(E.activeTargets(s)['d.opacity'],undefined);
  assert.ok(E.activeTargets(s)[s.xy.targetX]);assert.ok(E.activeTargets(s)[s.mod.target]);assert.equal(s.xy.targetY,'c.frequency');
  assert.equal(E.addLayer(s),'d');assert.notEqual(s.d.source,'text');assert.equal(s.layerOrder[0],'d');
  for(const id of ['a','b','c'])assert.equal(E.removeLayer(s,id),true);
  assert.equal(E.removeLayer(s,'d'),false);assert.deepEqual(s.layerOrder,['d']);
  assert.deepEqual(UI.reorderLayer(['a','b','c','d'],'d','a'),['d','a','b','c']);
  assert.deepEqual(UI.reorderLayer(['a','b','c','d'],'a','c',true),['b','c','a','d']);
  assert.deepEqual(UI.reorderLayer(['a','b'],'x','a'),['a','b']);
});

test('each active layer has independent opacity and oscillator modulation targets',()=>{
  const s=E.defaults();E.addLayer(s);E.addLayer(s);
  const base=s.c.opacity;s.xy.enabled=true;s.xy.held=true;s.xy.mode='pad';s.xy.targetX='c.opacity';s.xy.targetY='d.frequency';s.xy.x=.25;s.xy.y=1;
  const mod=E.parameters(s,.3);assert.equal(mod.c.opacity,25);assert.equal(mod.d.frequency,24);assert.equal(s.c.opacity,base);
  s.mod.enabled=true;s.mod.target='b.opacity';s.mod.shapeA='square';s.mod.depth=100;s.mod.mix=0;
  assert.equal(E.parameters(s,.75).b.opacity,50);
  E.removeLayer(s,'c');assert.notEqual(s.xy.targetX,'c.opacity');assert.ok(E.activeTargets(s)[s.xy.targetX]);
});

test('layer render order, opacity, visibility and bottom blend behave as true compositing',()=>{
  const s=E.defaults(),r=new E.Renderer(fakeCanvas(2,1),fakeCanvas);r.resize(2,1);
  const setup=(id,high)=>Object.assign(s[id],{source:'solid',high,opacity:100,visible:true,blendMode:'normal'});
  setup('a','#FF0000');setup('b','#0000FF');
  const rgb=()=>Array.from(r.render(s,0).data.slice(0,4));
  assert.deepEqual(rgb(),[255,0,0,255]);
  s.layerOrder=['b','a'];assert.deepEqual(rgb(),[0,0,255,255]);
  s.layerOrder=['a','b'];s.a.opacity=50;assert.deepEqual(rgb(),[128,0,128,255]);
  s.a.visible=false;assert.deepEqual(rgb(),[0,0,255,255]);
  s.a.visible=true;s.a.opacity=100;s.a.blendMode='multiply';assert.deepEqual(rgb(),[0,0,0,255]);
  const c=E.addLayer(s),d=E.addLayer(s);setup(c,'#00FF00');setup(d,'#FFFFFF');s.d.opacity=50;
  assert.deepEqual(rgb(),[128,255,128,255]);s.d.visible=false;assert.deepEqual(rgb(),[0,255,0,255]);
  s.layerOrder=['a'];s.a.opacity=50;s.a.blendMode='multiply';assert.deepEqual(rgb(),[128,0,0,255]);
  s.a.visible=false;assert.deepEqual(rgb(),[0,0,0,255]);
});

test('blend modes and alpha correctly handle opaque, translucent and transparent layers',()=>{
  const a=Uint8ClampedArray.of(100,150,200,255),b=Uint8ClampedArray.of(200,50,100,255),out=pixels(1,1);
  const modes={normal:[200,50,100],multiply:[78,29,78],screen:[222,171,222],difference:[100,100,100],
    darken:[100,50,100],lighten:[200,150,200],add:[255,200,255],subtract:[0,100,100],exclusion:[143,141,143]};
  for(const [mode,rgb] of Object.entries(modes)){E.composite(a,b,out,1,1,mode,100);assert.deepEqual(Array.from(out),[...rgb,255],mode);}
  for(const [mode] of E.BLEND_MODES){E.composite(a,b,out,1,1,mode,0);assert.deepEqual(out,a,mode);}
  const transparent=Uint8ClampedArray.of(0,0,0,0),half=Uint8ClampedArray.of(240,40,20,128);
  E.composite(transparent,half,out,1,1,'multiply',50);assert.deepEqual(Array.from(out),[240,40,20,64]);
  E.composite(a,transparent,out,1,1,'normal',100);assert.deepEqual(out,a);
  E.composite(a,half,out,1,1,'normal',100);assert.deepEqual(Array.from(out),[170,95,110,255]);
});

test('layer cards expose source, blend, opacity and controls for every possible channel',()=>{
  const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8');
  for(const id of E.CHANNEL_IDS){
    assert.match(html,new RegExp('data-layer="'+id+'"'));
    for(const key of ['source','blendMode','opacity','visible','transparent'])assert.match(html,new RegExp('data-key="'+id+'\\.'+key+'"'));
    const select=html.match(new RegExp('data-key="'+id+'\\.blendMode">([\\s\\S]*?)</select>'))[1];
    assert.deepEqual(Array.from(select.matchAll(/<option value="([^"]+)"/g),m=>m[1]),E.BLEND_MODES.map(m=>m[0]));
  }
  assert.match(html,/data-layer="c" hidden/);assert.match(html,/data-layer="d" hidden/);
  assert.doesNotMatch(html,/data-key="blendMode"|data-key="blend"/);
});

test('layer controls are shown in compositing order, and routing options follow the active channels',()=>{
  const state=E.defaults(),fields={},keys=new Map(),option=()=>({value:'',textContent:''});
  const select={value:'a',children:[],replaceChildren(){this.children=[];},append(o){this.children.push(o);}};
  const targetButtons=['mod.target','xy.targetX','xy.targetY'].map(key=>{
    const label={textContent:''};
    return {dataset:{targetPicker:key},label,querySelector:()=>label,setAttribute(){},disabled:false};
  });
  const stack={children:[],append(card){this.children=this.children.filter(c=>c!==card);this.children.push(card);}};
  const cards=new Map();
  const element=()=>({hidden:false,disabled:false,textContent:'',value:''});
  for(const id of E.CHANNEL_IDS){
    const sub=new Map(),card={dataset:{layer:id},hidden:false,querySelector(s){if(!sub.has(s))sub.set(s,element());return sub.get(s);}};
    cards.set(id,card);stack.children.push(card);
    for(const attr of ['data-layer-position','data-upload-wrap','data-transparent-wrap'])fields['['+attr+'="'+id+'"]']=element();
    for(const key of ['frequency','distortion','angle','cycles',...E.SOURCE_PARAMETER_DEFS.map(def=>def[0])])fields['[data-key="'+id+'.'+key+'"]']=element();
  }
  fields['[data-layer-count]']=element();fields['[data-action="add-layer"]']=element();fields['[data-text-route]']=select;
  const ws=Object.assign(Object.create(UI.Workspace.prototype),{state,layerStack:stack,layerCards:cards,exporting:null,q:s=>fields[s],all:s=>targetButtons,doc:{createElement:option}});
  const sync=()=>{UI.Workspace.prototype.syncTargets.call(ws);UI.Workspace.prototype.syncLayers.call(ws);};
  sync();assert.deepEqual(stack.children.filter(c=>!c.hidden).map(c=>c.dataset.layer),['a','b']);
  assert.equal(fields['[data-layer-position="a"]'].textContent,'Top');assert.equal(cards.get('a').querySelector('[data-action="layer-up"]').disabled,true);
  select.value='b';E.addLayer(state);E.addLayer(state);sync();
  assert.deepEqual(stack.children.map(c=>c.dataset.layer),['d','c','a','b']);assert.equal(fields['[data-action="add-layer"]'].disabled,true);
  assert.equal(select.value,'b');assert.deepEqual(select.children.map(o=>o.value),['d','c','a','b']);
  assert.ok(E.targetGroups(state).some(g=>g.id==='channel-d'));
  state.mod.target='d.angle';sync();assert.match(targetButtons[0].label.textContent,/D · Angle/);
  state.d.source='julia';sync();
  const d=cards.get('d'),field=(key)=>fields['[data-key="d.'+key+'"]'];
  assert.equal(d.querySelector('[data-source-param="juliaReal"]').hidden,false);
  assert.equal(d.querySelector('[data-source-param="mandelX"]').hidden,true);
  assert.equal(field('juliaReal').disabled,false);assert.equal(field('mandelX').disabled,true);
  state.d.juliaReal=-.4;state.d.source='sierpinski';sync();
  assert.equal(d.querySelector('[data-source-param="triangleDepth"]').hidden,false);
  assert.equal(d.querySelector('[data-source-param="juliaReal"]').hidden,true);assert.equal(field('juliaReal').disabled,true);
  state.d.source='julia';sync();assert.equal(state.d.juliaReal,-.4);
  ws.exporting={};sync();assert.equal(field('juliaReal').disabled,true);ws.exporting=null;sync();
  assert.equal(field('juliaReal').disabled,false);
  state.d.source='text';sync();assert.equal(d.querySelector('[data-source-parameters]').hidden,true);
  assert.equal(fields['[data-transparent-wrap="d"]'].hidden,false);
  assert.equal(state.mod.target,'d.opacity');assert.match(targetButtons[0].label.textContent,/D · Opacity/);
  E.removeLayer(state,'b');sync();assert.equal(select.value,'d');assert.equal(cards.get('b').hidden,true);assert.equal(fields['[data-action="add-layer"]'].disabled,false);
  assert.ok(!E.targetGroups(state).some(g=>g.id==='channel-b'));
});

test('target groups expose all active source controls, keep effects organised, and omit inactive sources',()=>{
  const s=E.defaults(),flatten=g=>g.sections.flatMap(section=>section.targets.map(t=>t.key));
  let groups=E.targetGroups(s),keys=groups.flatMap(flatten);
  assert.deepEqual(new Set(keys),new Set(Object.keys(E.activeTargets(s))));
  assert.equal(new Set(keys).size,keys.length);
  assert.deepEqual(groups.filter(g=>g.category==='Channels').map(g=>g.id),['channel-a','channel-b']);
  assert.deepEqual(groups.filter(g=>g.category==='Effects').map(g=>g.id),s.order);
  const a=groups[0],aKeys=flatten(a);
  assert.deepEqual(aKeys,['a.frequency','a.distortion','a.angle','a.cycles','a.opacity','a.low.hue','a.low.saturation','a.low.lightness','a.high.hue','a.high.saturation','a.high.lightness']);
  assert.equal(a.sections.length,3);
  E.addLayer(s);E.addLayer(s);assert.equal(E.targetGroups(s).filter(g=>g.category==='Channels').length,4);
  s.a.source='solid';s.b.source='text';s.c.source='image';
  groups=E.targetGroups(s);
  const targets=id=>flatten(groups.find(g=>g.id===id));
  assert.deepEqual(targets('channel-a'),['a.opacity','a.high.hue','a.high.saturation','a.high.lightness']);
  assert.deepEqual(targets('channel-b'),['b.opacity']);
  assert.deepEqual(targets('channel-c'),['c.opacity','c.low.hue','c.low.saturation','c.low.lightness']);
  s.mod.target='a.angle';s.xy.targetX='b.frequency';E.repairTargets(s);
  assert.equal(s.mod.target,'a.opacity');assert.equal(s.xy.targetX,'b.opacity');
  E.removeLayer(s,'b');assert.ok(E.activeTargets(s)[s.xy.targetX]);assert.ok(!E.activeTargets(s)['b.opacity']);
});

test('source angle and integer cycles are driven by XY and waveform without changing the channel base',()=>{
  const s=E.defaults(),base=JSON.stringify(s.a);
  Object.assign(s.xy,{enabled:true,held:true,targetX:'a.angle',targetY:'a.cycles',x:.25,y:.58});
  assert.equal(E.parameters(s,.125).a.angle,90);assert.equal(E.parameters(s,.125).a.cycles,5);
  Object.assign(s.mod,{enabled:true,target:'a.angle',shapeA:'square',mix:0,depth:50});
  assert.equal(E.parameters(s,.125).a.angle,180);
  Object.assign(s.mod,{target:'a.cycles',shapeA:'square',depth:50});
  assert.equal(E.parameters(s,.125).a.cycles,7);
  assert.equal(JSON.stringify(s.a),base);
  assert.deepEqual(E.parameters(s,.125),E.parameters(s,1.125));
});

test('shadow and highlight HSL modulation combines axes and oscillator while preserving independent base colours',()=>{
  for(const hex of ['#000000','#FFFFFF','#FF0000','#00FF00','#0000FF','#F4D997','#100D14','#ACA0D0','#E5C118']){
    assert.equal(E.hslToHex(E.hexToHsl(hex)),hex);
  }
  const s=E.defaults();s.a.low='#FF0000';s.a.high='#0000FF';s.b.low='#123456';
  Object.assign(s.xy,{enabled:true,held:true,targetX:'a.low.hue',targetY:'a.low.saturation',x:1/3,y:1});
  let p=E.parameters(s,.125);assert.equal(p.a.low,'#00FF00');assert.equal(p.a.high,'#0000FF');
  Object.assign(s.mod,{enabled:true,target:'a.low.lightness',shapeA:'square',mix:0,depth:50});
  p=E.parameters(s,.125);assert.equal(p.a.low,'#80FF80');assert.equal(p.b.low,s.b.low);
  assert.equal(s.a.low,'#FF0000');assert.equal(s.a.high,'#0000FF');
  s.xy.targetX='a.high.hue';s.xy.x=0;s.xy.targetY='a.high.lightness';s.xy.y=.5;s.mod.enabled=false;
  assert.equal(E.parameters(s,.125).a.high,'#FF0000');
  const w=12,h=8,original=pixels(w,h),modulated=pixels(w,h);
  E.procedural(original,w,h,s.a,.125);E.procedural(modulated,w,h,E.parameters(s,.125).a,.125);
  assert.notDeepEqual(original,modulated);
});

test('picker rows preserve the natural height of both title and subtitle, even in a scrollable category list',()=>{
  const css=fs.readFileSync(require.resolve('../assets/image-toys.css'),'utf8');
  assert.match(css,/\.it-target-categories > \*, \.it-target-options > \* \{[^}]*flex-shrink:0/);
  assert.match(css,/\.image-toys \.it-target-category,\.image-toys \.it-target-option \{[^}]*grid-auto-rows:max-content[^}]*height:auto[^}]*white-space:normal/);
  assert.match(css,/\.it-target-category small,\.it-target-option small \{[^}]*display:block[^}]*line-height:1.35[^}]*overflow-wrap:anywhere/);
  assert.match(css,/@container\(max-width:28rem\)[\s\S]*?\.it-target-categories \{[^}]*grid-auto-rows:max-content[^}]*align-content:start/);
});

test('shared pop-out picker opens at current channel, browses categories, picks independently and restores focus',()=>{
  let focused=null;
  function element(tag='div'){
    return {tagName:tag,dataset:{},attributes:{},children:[],disabled:false,open:false,textContent:'',
      append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},setAttribute(k,v){this.attributes[k]=String(v);},
      querySelector(sel){if(sel==='[data-target-label]')return this.label;
        for(const child of this.children){if(sel==='[aria-pressed="true"]'&&child.attributes['aria-pressed']==='true')return child;
          const nested=child.querySelector(sel);if(nested)return nested;}return null;},
      focus(){focused=this;},scrollIntoView(){}};
  }
  const state=E.defaults(),fields={},buttons=['mod.target','xy.targetX','xy.targetY'].map(key=>{
    const btn=element('button');btn.dataset.targetPicker=key;btn.label=element();return btn;
  });
  for(const sel of ['[data-target-title]','[data-target-current]','[data-target-groups]','[data-target-options]'])fields[sel]=element();
  const dialog=element('dialog'),ws=Object.assign(Object.create(UI.Workspace.prototype),{state,exporting:null,doc:{createElement:element},
    q:sel=>fields[sel],all:sel=>buttons,mark(){this.marked=true;},targetDialog:dialog});
  dialog.show=()=>dialog.open=true;dialog.showModal=()=>{throw Error('Must remain modeless');};dialog.close=()=>{dialog.open=false;ws.targetPickerClosed();};
  ws.targetWindow={open(){dialog.show();},fit(){},finish(){}};
  ws.syncTargetButtons();
  ws.openTargetPicker('xy.targetX',buttons[1]);assert.equal(dialog.open,true);
  assert.equal(ws.targetPickerGroup,'channel-a');assert.match(fields['[data-target-title]'].textContent,/horizontal/);
  assert.equal(focused.dataset.target,'a.frequency');
  const descendants=el=>el.children.flatMap(child=>[child,...descendants(child)]);
  const optionIds=()=>descendants(fields['[data-target-options]']).filter(e=>e.dataset.action==='target-select').map(e=>e.dataset.target);
  ws.selectTargetGroup('channel-b');assert.ok(optionIds().includes('b.high.hue'));assert.ok(optionIds().every(key=>key.startsWith('b.')));
  ws.targetSignature=state.layerOrder.join(',');state.b.source='text';ws.syncTargets();assert.deepEqual(optionIds(),['b.opacity']);assert.equal(dialog.open,true);
  state.b.source='julia';ws.syncTargets();assert.ok(optionIds().includes('b.high.hue'));assert.ok(optionIds().includes('b.juliaReal'));assert.equal(dialog.open,true);
  const channelButton=descendants(fields['[data-target-groups]']).find(e=>e.dataset.group==='channel-b');
  assert.equal(channelButton.children.length,2);assert.equal(channelButton.children[0].textContent,'Channel B');
  assert.equal(channelButton.children[1].tagName,'small');assert.equal(channelButton.children[1].textContent,'Julia set');
  ws.pickTarget('b.high.hue');assert.equal(state.xy.targetX,'b.high.hue');assert.equal(state.xy.targetY,'a.distortion');assert.equal(state.mod.target,'a.distortion');
  assert.equal(dialog.open,false);assert.equal(focused,buttons[1]);assert.match(buttons[1].label.textContent,/B · Highlight hue/);
  ws.openTargetPicker('mod.target',buttons[0]);ws.selectTargetGroup('time');assert.deepEqual(optionIds(),['effects.time.delay','effects.time.decay']);
  ws.pickTarget('effects.time.delay');assert.equal(state.mod.target,'effects.time.delay');
  ws.openTargetPicker('xy.targetY',buttons[2]);ws.selectTargetGroup('channel-a');
  ws.openTargetPicker('mod.target',buttons[0]);assert.equal(dialog.open,true);assert.equal(ws.targetPickerKey,'mod.target');assert.equal(ws.targetPickerGroup,'time');
  dialog.close();assert.equal(state.xy.targetY,'a.distortion');
  ws.exporting={};ws.syncTargetButtons();assert.ok(buttons.every(btn=>btn.disabled));ws.openTargetPicker('mod.target',buttons[0]);assert.equal(dialog.open,false);
  const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8');assert.equal((html.match(/data-action="target-open"/g)||[]).length,3);assert.match(html,/<dialog[^>]*data-target-dialog/);assert.doesNotMatch(html,/data-targets/);
});

test('routing typography into a new channel leaves its compositing and other channels unchanged',()=>{
  const state=E.defaults();E.addLayer(state);const oldA={...state.a},before={...state.c};
  const ws={state,exporting:null,q:()=>({value:'c'}),status(){},sync(){}};
  UI.Workspace.prototype.onClick.call(ws,{target:{closest:()=>({disabled:false,dataset:{action:'route-text'}})}});
  assert.equal(state.c.source,'text');assert.deepEqual({...state.c,source:before.source},before);assert.deepEqual(state.a,oldA);
});

test('No fill clears the actual background in both static and animated typography, retaining the layer override',()=>{
  const s=E.defaults().text,c=fakeCanvas(240,100);let clears=0,fills=0,glyphs=0;
  c.ctx.clearRect=()=>clears++;c.ctx.fillRect=()=>fills++;c.ctx.fillText=()=>glyphs++;
  E.paintText(c.ctx,240,100,s,0,false);assert.equal(clears,1);assert.equal(fills,1);assert.ok(glyphs);
  s.noFill=true;
  for(const animated of [false,true])E.paintText(c.ctx,240,100,s,.25,animated);
  assert.equal(clears,3);assert.equal(fills,1);
  s.noFill=false;E.paintText(c.ctx,240,100,s,.25,true,true);assert.equal(clears,4);assert.equal(fills,1);
  E.paintText(c.ctx,240,100,s,.25,true,false);assert.equal(fills,2);
});

test('background picker keeps No fill while shuffling and a new colour restores solid fill',()=>{
  const state=E.defaults(),swatch={dataset:{},style:{}},readout={},check={},root={dataset:{}};
  const selectors={'[data-background-swatch]':swatch,'[data-background-value]':readout,'[data-key="text.noFill"]':check};
  const ws={state,root,exporting:null,q:s=>selectors[s],syncTextBackground:UI.Workspace.prototype.syncTextBackground,mark(text){this.textDirty=text;}};
  const input=(key,type,value,checked=false)=>UI.Workspace.prototype.onInput.call(ws,{target:{dataset:{key},type,value,checked,hasAttribute:()=>false}});
  ws.syncTextBackground();assert.equal(swatch.style.backgroundColor,state.text.background);
  const old=state.text.background;
  input('text.noFill','checkbox','',true);
  assert.equal(state.text.noFill,true);assert.equal(state.text.background,old);assert.equal(readout.textContent,'No fill');
  assert.equal(root.dataset.textNoFill,'true');assert.equal(swatch.dataset.noFill,'true');assert.equal(swatch.style.backgroundColor,'');assert.equal(ws.textDirty,true);
  UI.shuffleProperty(state,'colour',()=>.5);ws.syncTextBackground();
  assert.equal(state.text.noFill,true);assert.notEqual(state.text.background,old);assert.equal(readout.textContent,'No fill');
  assert.ok(E.contrastRatio(state.text.colour,state.text.background)>=4.5);
  input('text.background','color','#224466');
  assert.equal(state.text.noFill,false);assert.equal(check.checked,false);assert.equal(root.dataset.textNoFill,'false');
  assert.equal(swatch.style.backgroundColor,'#224466');assert.equal(readout.textContent,'#224466');
  const html=fs.readFileSync(require.resolve('../optical-cabinet/index.html'),'utf8');
  assert.match(html,/<details class="it-background-picker">[\s\S]*?data-key="text.background"[\s\S]*?data-key="text.noFill"[\s\S]*?<\/details>/);
});

test('image graph draws numbered Audio Toys anchors and keeps editable Bézier handle targets',()=>{
  const w=Object.create(UI.Workspace.prototype);
  const make=tag=>({tag,attributes:{},children:[],setAttribute(k,v){this.attributes[k]=String(v);},append(n){this.children.push(n);},replaceChildren(){this.children=[];}});
  const line=make('path'),group=make('g');
  w.doc={createElementNS:(_,tag)=>make(tag)};w.q=sel=>sel==='[data-xy-line]'?line:group;
  w.state=E.defaults();Object.assign(w.state.xy,{mode:'graph',points:[{x:.2,y:.3,handle:{x:.1,y:.1}},{x:.8,y:.7}]});w.selected=0;w.syncXYControls=()=>{};w.updateCursor=()=>{};
  w.drawPath();
  const anchors=group.children.filter(n=>n.attributes['data-anchor']!==undefined),labels=group.children.filter(n=>n.attributes.class==='path-point-label'),handles=group.children.filter(n=>n.attributes['data-handle']!==undefined);
  assert.equal(anchors.length,2);assert.equal(anchors[0].attributes.class,'path-point-selected');assert.equal(anchors[1].attributes.class,'path-point');assert.equal(anchors[0].attributes.r,'2.4');
  assert.deepEqual(labels.map(n=>n.textContent),['1','2']);assert.equal(labels[0].attributes.x,anchors[0].attributes.cx);assert.equal(labels[0].attributes.y,anchors[0].attributes.cy);
  assert.deepEqual(handles.map(n=>n.attributes['data-handle']),['-1','1']);assert.match(line.attributes.d,/C/);
});

test('Optical upload errors stay beside the channel picker and preserve the previous image',async()=>{
  const old={name:'previous'},label={textContent:'previous.png'},feedback={},monitor={};let revoked=0;
  const ws={uploadEpoch:{a:0},uploads:{a:old},q:s=>s.includes('upload-status')?feedback:label,status:m=>monitor.textContent=m,
    env:{URL:{createObjectURL:()=> 'blob:fixture',revokeObjectURL(){revoked++;}},Image:class{get naturalWidth(){return 9000;}get naturalHeight(){return 9000;}async decode(){}}}};
  const upload=async (name,type,size)=>UI.Workspace.prototype.loadImage.call(ws,{files:[{name,type,size}],dataset:{upload:'a'},value:name});
  await upload('track.mp3','audio/mpeg',100);assert.match(feedback.textContent,/track\.mp3.*still images.*Previous image retained/);
  await upload('huge.png','image/png',100);assert.match(feedback.textContent,/9000 × 9000.*40 megapixels.*Previous image retained/);
  assert.equal(ws.uploads.a,old);assert.equal(label.textContent,'previous.png');assert.equal(revoked,1);
});
