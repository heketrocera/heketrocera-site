/* Decorative separators are positioned in the actual gap between links.
   They do not take up layout space and are never drawn across wrapped rows. */
(function(root,factory){
  const api=factory();
  if(typeof module==="object"&&module.exports)module.exports=api;else api.mount(root);
})(typeof window==="object"?window:globalThis,function(){
  "use strict";
  function positions(rects,origin={left:0,top:0}){
    const visible=rects.filter(r=>r&&r.width>0&&r.height>0),out=[];
    for(let i=1;i<visible.length;i++){
      const a=visible[i-1],b=visible[i],overlap=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);
      // The next item must be to the right and on the same visual row.
      if(b.left<=a.right||overlap<Math.min(a.height,b.height)*.5)continue;
      out.push({x:(a.right+b.left)/2-origin.left,y:(Math.max(a.top,b.top)+Math.min(a.bottom,b.bottom))/2-origin.top});
    }
    return out;
  }
  function mount(env){
    const doc=env.document;
    for(const nav of doc.querySelectorAll(".site-nav")){
      const overlay=doc.createElement("span");overlay.className="site-nav-separators";overlay.setAttribute("aria-hidden","true");nav.append(overlay);
      const links=Array.from(nav.querySelectorAll("a"));let scheduled=false;
      const draw=()=>{
        scheduled=false;
        const points=positions(links.map(a=>a.getBoundingClientRect()),nav.getBoundingClientRect());
        overlay.replaceChildren(...points.map(({x,y})=>{
          const dot=doc.createElement("span");dot.className="site-nav-dot";dot.style.left=x+"px";dot.style.top=y+"px";return dot;
        }));
      };
      const schedule=()=>{if(!scheduled){scheduled=true;env.requestAnimationFrame(draw);}};
      if(env.ResizeObserver){const observer=new env.ResizeObserver(schedule);observer.observe(nav);links.forEach(a=>observer.observe(a));}
      env.addEventListener("resize",schedule);
      doc.fonts?.ready.then(schedule,schedule);doc.fonts?.addEventListener?.("loadingdone",schedule);
      schedule();
    }
  }
  return {positions,mount};
});
