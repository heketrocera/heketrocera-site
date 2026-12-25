/* One shared cycle for each static error/holding page. The first message
   and home link remain usable without JavaScript. */
(function(){
  "use strict";
  const panel=document.querySelector("[data-status-cycle]");
  if(!panel)return;
  const slides=Array.from(panel.querySelectorAll("[data-status-slide]"));
  if(slides.length<2)return;
  const get=name=>panel.querySelector("[data-status-"+name+"]");
  const controls=get("controls"),prev=get("prev"),next=get("next"),pause=get("pause"),
    counter=get("counter"),announcement=get("announcement"),retry=get("retry");
  const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
  const interval=8000;
  let index=0,playing=!reduced.matches,timer=null;
  function clearTimer(){
    if(timer!==null)window.clearTimeout(timer);
    timer=null;
  }
  function schedule(){
    clearTimer();
    if(playing&&!document.hidden)timer=window.setTimeout(()=>{
      timer=null;show(index+1,false);schedule();
    },interval);
  }
  function show(i,announce){
    index=((i%slides.length)+slides.length)%slides.length;
    slides.forEach((slide,j)=>{slide.hidden=j!==index;});
    counter.textContent=(index+1)+" / "+slides.length;
    if(announce&&announcement){
      const heading=slides[index].querySelector("h2");
      const description=slides[index].querySelector("p");
      announcement.textContent="Message "+(index+1)+" of "+slides.length+": "+heading.textContent+". "+description.textContent;
    }
  }
  function setPlaying(value){
    playing=value;
    pause.textContent=playing?"Pause":"Play";
    pause.setAttribute("aria-label",playing?"Pause moth cycle":"Play moth cycle");
    schedule();
  }
  // Manual navigation pauses the automatic cycle so the selected message
  // can be read for as long as desired.
  prev.addEventListener("click",()=>{setPlaying(false);show(index-1,true);});
  next.addEventListener("click",()=>{setPlaying(false);show(index+1,true);});
  pause.addEventListener("click",()=>setPlaying(!playing));
  document.addEventListener("visibilitychange",schedule);
  window.addEventListener("pagehide",clearTimer);
  window.addEventListener("pageshow",schedule);
  reduced.addEventListener?.("change",event=>{if(event.matches)setPlaying(false);});
  if(retry){retry.hidden=false;retry.addEventListener("click",()=>window.location.reload());}
  show(0,false);
  controls.hidden=false;
  setPlaying(playing);
})();
