const test=require("node:test"), assert=require("node:assert/strict");
const {SongsBook}=require("../assets/songs-book.js");
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function harness({reduced=false, blocked=false, globalMotion=null}={}){
  const element=(dataset={})=>({dataset,hidden:false,disabled:false,events:{},attrs:{},textContent:"",
    addEventListener(n,f){this.events[n]=f;},setAttribute(n,v){this.attrs[n]=v;}});
  function video(){
    return {...element(),currentTime:0,readyState:4,seeking:false,playing:false,plays:0,
      play(){this.plays++;if(blocked)return Promise.reject(new Error("blocked"));this.playing=true;return Promise.resolve();},
      pause(){this.playing=false;}};
  }
  const spread=(label,count=1)=>{
    const videos=Array.from({length:count},video);
    return {...element({label}),videos,querySelectorAll:()=>videos,classList:{contains:n=>n==="songs-spread--single" && ["Front cover","Back cover"].includes(label)}};
  };
  const spreads=[spread("Front cover"),spread("Pages 1–2"),spread("Pages 3–4"),spread("Moth and moon",2),
    spread("Pages 6–7"),spread("Scribbles"),spread("Shrooms"),spread("Back cover")];
  const fields=Object.fromEntries(["stage","controls","turners","prev","next","label","count","motion","fullscreen","status"].map(n=>["[data-book-"+n+"]",element()]));
  const root={...element(),querySelector:s=>fields[s],querySelectorAll:()=>spreads,classList:{add(){}}};
  const document={...element(),hidden:false};
  const env={...element(),document,HeketroceraMotion:globalMotion,matchMedia:()=>({...element(),matches:reduced})};
  let observing;
  env.IntersectionObserver=class{
    constructor(callback){observing=callback;}
    observe(){}
  };
  const book=new SongsBook(root,env);
  const visible=value=>observing([{target:fields["[data-book-stage]"],isIntersecting:value}]);
  return {book,spreads,fields,env,document,visible};
}
test("book shows one spread at a time and pauses hidden spreads",async()=>{
  const h=harness();
  assert.equal(h.fields["[data-book-count]"].textContent,"1 / 8");
  assert.equal(h.fields["[data-book-prev]"].disabled,true);
  assert.equal(h.spreads.filter(s=>!s.hidden).length,1);
  assert.equal(h.spreads[0].videos[0].plays,0);
  h.visible(true);await flush();
  assert.equal(h.spreads[0].videos[0].playing,true);
  h.fields["[data-book-next]"].events.click();await flush();
  assert.equal(h.spreads[0].videos[0].playing,false);
  assert.equal(h.spreads[1].videos[0].playing,true);
  h.book.show(7);
  assert.equal(h.fields["[data-book-next]"].disabled,true);
  h.visible(false);assert.equal(h.spreads[7].videos[0].playing,false);
});
test("paired videos play together and sync to the left page",async()=>{
  const h=harness();h.visible(true);h.book.show(3);await flush();
  const [left,right]=h.spreads[3].videos;
  assert.ok(left.playing&&right.playing);
  left.currentTime=9.2;right.currentTime=8.9;left.events.timeupdate();
  assert.equal(right.currentTime,9.2);
  h.fields["[data-book-motion]"].events.click();
  assert.ok(!left.playing&&!right.playing);
  h.fields["[data-book-motion]"].events.click();await flush();
  assert.ok(left.playing&&right.playing);
});
test("arrow keys and swipe navigate pages, respecting boundaries",()=>{
  const h=harness();const stage=h.fields["[data-book-stage]"];
  stage.events.keydown({key:"ArrowRight",preventDefault(){}});
  assert.equal(h.book.index,1);
  stage.events.pointerdown({pointerType:"touch",pointerId:2,clientX:210,clientY:100});
  stage.events.pointerup({pointerId:2,clientX:110,clientY:104});
  assert.equal(h.book.index,2);
  stage.events.keydown({key:"End",preventDefault(){}});
  assert.equal(h.book.index,7);
  h.book.show(10);assert.equal(h.book.index,7);
});
test("reduced motion and rejected autoplay retain posters and a play control",async()=>{
  const reduced=harness({reduced:true});reduced.visible(true);await flush();
  assert.equal(reduced.spreads[0].videos[0].plays,0);
  assert.equal(reduced.fields["[data-book-motion]"].attrs["aria-label"],"Play motion");
  const block=harness({blocked:true});block.visible(true);await flush();
  assert.equal(block.fields["[data-book-motion]"].attrs["aria-label"],"Play motion");
  assert.equal(block.fields["[data-book-status]"].hidden,false);
});


test("corner turners follow the cover width and direction; boundary buttons are disabled",()=>{
  const h=harness(), stage=h.fields["[data-book-stage]"], turners=h.fields["[data-book-turners]"];
  assert.equal(turners.hidden,false);
  assert.equal(stage.dataset.layout,"single");
  h.fields["[data-book-next]"].events.click();
  assert.equal(stage.dataset.layout,"spread");
  assert.equal(stage.dataset.turn,"forward");
  h.fields["[data-book-prev]"].events.click();
  assert.equal(stage.dataset.layout,"single");
  assert.equal(stage.dataset.turn,"backward");
  assert.equal(h.fields["[data-book-prev]"].disabled,true);
  h.book.show(7);
  assert.equal(h.fields["[data-book-next]"].disabled,true);
});


test("animated navigation pauses the outgoing frame, ignores overlapping turns and restarts visited pages",async()=>{
  const h=harness();h.visible(true);h.book.show(1);await flush();
  const outgoing=h.spreads[1].videos[0];
  outgoing.currentTime=12.4;
  let finish;
  h.book.canAnimate=true;
  h.book.animateTurn=(from,to)=>{
    assert.equal(from,1);assert.equal(to,2);
    assert.equal(outgoing.playing,false);
    assert.equal(outgoing.currentTime,12.4);
    return new Promise(resolve=>{finish=resolve;});
  };
  const turn=h.book.show(2);
  await flush();
  assert.equal(h.book.turning,true);
  assert.equal(h.book.index,1);
  assert.equal(h.spreads[2].videos[0].plays,0);
  assert.equal(h.book.show(3),turn);
  finish();await turn;await flush();
  assert.equal(h.book.index,2);
  assert.equal(h.book.turning,false);
  assert.equal(h.spreads[2].videos[0].playing,true);
  assert.equal(outgoing.currentTime,12.4);
  h.book.canAnimate=false;
  h.book.show(1);await flush();
  assert.equal(outgoing.currentTime,0);
  assert.equal(outgoing.playing,true);
});

test("reduced motion and failed transitions navigate without leaving a hidden spread",async()=>{
  const reduced=harness({reduced:true});reduced.book.canAnimate=true;
  reduced.visible(true);
  reduced.book.animateTurn=()=>{throw Error("should not animate");};
  reduced.book.show(1);
  assert.equal(reduced.book.index,1);
  const h=harness();h.visible(true);await flush();
  h.book.canAnimate=true;
  h.book.animateTurn=async()=>{h.spreads[0].hidden=true;throw Error("decode failed");};
  await h.book.show(1);await flush();
  assert.equal(h.book.index,1);
  assert.equal(h.spreads.filter(s=>!s.hidden).length,1);
  assert.equal(h.book.turning,false);
});

test("a video's poster is retained until a frame from the active playback generation is presented",()=>{
  const h=harness();const v=h.spreads[0].videos[0], wrapper={dataset:{}};
  h.book.media.set(v,{ready:false,wrapper});
  let presented;
  v.requestVideoFrameCallback=callback=>{presented=callback;};
  h.env.setTimeout=()=>1;
  v.paused=false;
  h.book.presentFrame(v,h.book.playGeneration);
  assert.equal(wrapper.dataset.ready,undefined);
  presented();
  assert.equal(wrapper.dataset.ready,"true");
  h.book.media.get(v).ready=false;wrapper.dataset.ready="false";
  h.book.presentFrame(v,h.book.playGeneration);
  ++h.book.playGeneration;
  presented();
  assert.equal(wrapper.dataset.ready,"false");
});

test("a spread turn uses two stationary pages and exactly one leaf with front and back faces",async()=>{
  const h=harness();
  function node(){
    const el={children:[],classes:new Set(),events:{},dataset:{},className:"",
      append(...items){this.children.push(...items);},
      querySelectorAll(){return [];},setAttribute(){},
      addEventListener(n,f){this.events[n]=f;},removeEventListener(n){delete this.events[n];}};
    el.classList={add(...names){names.forEach(n=>el.classes.add(n));}};
    return el;
  }
  h.document.createElement=node;
  h.book.stage.append=(overlay)=>{h.book.testOverlay=overlay;};
  h.env.setTimeout=setTimeout;h.env.clearTimeout=clearTimeout;
  h.book.snapshotPage=(index,side)=>Object.assign(node(),{index,side});
  h.spreads[1].dataset.gutter="dark";
  for(const [from,to,forward] of [[1,2,true],[2,1,false]]){
    const promise=h.book.animateTurn(from,to);
    const overlay=h.book.testOverlay;
    assert.equal(overlay.dataset.gutter,"dark");
    const [left,right,leaf]=overlay.children;
    assert.deepEqual([left.index,left.side],[forward?from:to,"left"]);
    assert.deepEqual([right.index,right.side],[forward?to:from,"right"]);
    assert.equal(leaf.className,"songs-turn-leaf songs-turn-leaf--"+(forward?"forward":"backward"));
    const [front,back]=leaf.children;
    assert.deepEqual([front.index,front.side],[from,forward?"right":"left"]);
    assert.deepEqual([back.index,back.side],[to,forward?"left":"right"]);
    leaf.events.animationend({target:leaf});
    await promise;
  }
});



test("paper turn faces always use opening posters, even after a video has played", () => {
  const h=harness();
  h.document.createElement=tag=>{
    assert.notEqual(tag,"canvas","a page turn must not capture a late video frame");
    return {tag,dataset:{},children:[],append(child){this.children.push(child);}};
  };
  const full=h.spreads[1].videos[0];
  full.currentTime=28.5;full.poster="opening-spread.webp";
  const left=h.book.snapshotPage(1,"left").children[0];
  const right=h.book.snapshotPage(1,"right").children[0];
  assert.equal(left.src,full.poster);assert.equal(right.src,full.poster);
  assert.equal(left.className,"songs-turn-crop songs-turn-crop--left");
  assert.equal(right.className,"songs-turn-crop songs-turn-crop--right");
  const [splitLeft,splitRight]=h.spreads[3].videos;
  splitLeft.poster="opening-left.webp";splitRight.poster="opening-right.webp";
  splitLeft.currentTime=29;splitRight.currentTime=29;
  assert.equal(h.book.snapshotPage(3,"left").children[0].src,splitLeft.poster);
  assert.equal(h.book.snapshotPage(3,"right").children[0].src,splitRight.poster);
});

test("reopening both halves of a spread covers stale frames and seeks to zero", () => {
  const h=harness();
  h.book.show(3);
  const videos=h.spreads[3].videos;
  for(const video of videos) {
    video.currentTime=29;
    h.book.media.set(video,{ready:true,wrapper:{dataset:{ready:"true"}}});
  }
  h.book.show(4);h.book.show(3);
  for(const video of videos) {
    const media=h.book.media.get(video);
    assert.equal(video.currentTime,0);
    assert.equal(media.ready,false);
    assert.equal(media.wrapper.dataset.ready,"false");
  }
});
test("site-wide motion pause overrides autoplay and page turns without changing the book's local choice",async()=>{
  const globalMotion=require("../assets/site-motion.js").createPreference();
  const h=harness({globalMotion});h.visible(true);await flush();
  assert.equal(h.spreads[0].videos[0].playing,true);
  globalMotion.set(true);
  assert.equal(h.spreads[0].videos[0].playing,false);
  assert.equal(h.fields["[data-book-motion]"].disabled,true);
  h.fields["[data-book-motion]"].events.click();assert.equal(h.book.motion,true);
  h.book.show(1);assert.equal(h.spreads[1].videos[0].playing,false);
  globalMotion.set(false);await flush();
  assert.equal(h.spreads[1].videos[0].playing,true);
  assert.equal(h.fields["[data-book-motion]"].disabled,false);
});
