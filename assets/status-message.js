/* Pick one original moth/message pair per new document. This deliberately
   runs in the head so CSS can display the chosen pair from the first paint. */
(function(){
  "use strict";
  const choice=String(1+Math.floor(Math.random()*4));
  document.documentElement.dataset.statusChoice=choice;
  function show(){
    for(const variant of document.querySelectorAll("[data-status-variant]")){
      variant.hidden=variant.dataset.statusVariant!==choice;
    }
    const retry=document.querySelector("[data-status-retry]");
    if(retry){
      retry.hidden=false;
      retry.addEventListener("click",()=>window.location.reload());
    }
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",show,{once:true});
  else show();
})();
