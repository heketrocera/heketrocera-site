const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const E=require('../assets/image-toys-engine.js');
const UI=require('../assets/image-toys.js');
const pixels=(w,h)=>new Uint8ClampedArray(w*h*4);

test('all page controls map to a defined state, and the independent typography windows are present',()=>{
  const html=fs.readFileSync(require.resolve('../image-toys/index.html'),'utf8'),s=E.defaults();
  for(const match of html.matchAll(/<(?:input|select|textarea)\b[^>]*data-key="([^"]+)"/g))assert.notEqual(E.get(s,match[1]),undefined,match[1]);
  for(const id of ['preview','sources','typography','animator','effects','modulation','xy'])assert.match(html,new RegExp('data-panel="'+id+'"'));
  for(const action of ['word','font','colour','text-a','text-b','png','gif','webm','arrange'])assert.match(html,new RegExp('data-action="'+action+'"'));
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
  const ws={state:s,fontBusy:false,fontEpoch:0,fontSheet:null,q:()=>status,sync(){},env:{setTimeout(){}},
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

test('procedural generators are deterministic, animated and periodic for a complete loop',()=>{
  const s=E.defaults().a,w=42,h=28;
  for(const source of ['interference','radial','spiral','stripes','grid','checker','noise','grain','solid']){
    const settings={...s,source,cycles:2},a=pixels(w,h),b=pixels(w,h),c=pixels(w,h);
    E.procedural(a,w,h,settings,.125);E.procedural(b,w,h,settings,1.125);E.procedural(c,w,h,settings,.29);
    assert.deepEqual(a,b,source);if(source!=='solid')assert.notDeepEqual(a,c,source);
    assert.ok(a.every((n,i)=>i%4!==3||n===255));
  }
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

function fakeCanvas(w=1,h=1){
  const ctx={createImageData:(w,h)=>({data:pixels(w,h)}),putImageData(im){this.image=new Uint8ClampedArray(im.data);},
    save(){},restore(){},setTransform(){},fillRect(){},drawImage(){},translate(){},rotate(){},scale(){},fillText(){},measureText(t){return {width:t.length*5};},
    getImageData:(x,y,w,h)=>({data:pixels(w,h)})};
  return {width:w,height:h,getContext:()=>ctx,ctx};
}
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

test('rack and window ordering moves exactly one item and keeps boundary moves stable',()=>{
  assert.deepEqual(UI.moveItem(['a','b','c'],'b',-1),['b','a','c']);
  assert.deepEqual(UI.moveItem(['a','b','c'],'a',-1),['a','b','c']);
  assert.deepEqual(UI.moveItem(['a','b','c'],'c',1),['a','b','c']);
});
