const test=require("node:test"), assert=require("node:assert/strict");
const {SongsBook}=require("../assets/songs-book.js");
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function harness({reduced=false, blocked=false}={}){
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
  const env={...element(),document,matchMedia:()=>({...element(),matches:reduced})};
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
