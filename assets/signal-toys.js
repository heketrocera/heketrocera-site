/* Signal Toys browser controller. User actions are the only entry points for
   audio activation, animation, file reading and recording. */
(function(){
  "use strict";
  const E=window.SignalToysEngine,I=window.ImageToysEngine,P=window.AudioToysPad;
  const root=document.querySelector("[data-signal-toys]");if(!root)return;
  const q=s=>root.querySelector(s),qa=s=>Array.from(root.querySelectorAll(s)),doc=document,env=window;
  const action=name=>q('[data-action="'+name+'"]'),status=message=>q("[data-status]").textContent=message,projectStatus=message=>q("[data-project-status]").textContent=message;
  const parameterWords=Object.fromEntries(E.parameterDefs.flatMap(([key,label])=>["A","B"].map(id=>[E.parameterKey(id,key),key==="tunnelTravel"?label+" (− reverse)":["tileWidth","sourceMotion","tunnelRoundness"].includes(key)?label+" (%)":key==="tunnelSpeed"?label+" (×)":label])));
  const words={...parameterWords,recordMode:"Recording mode",angleB:"Rotation (°)",distortionB:"Distortion (%)",bpm:"Tempo (BPM)",bars:"Graph loop (bars)",division:"Note division",arp:"Enable arpeggiator",steps:"Steps",octaves:"Octave range",direction:"Direction",pattern:"Pattern",gate:"Gate (%)",mode:"Control mode",motion:"Path motion",x:"X",y:"Y",shapeA:"Envelope A",shapeB:"Envelope B",rateA:"A · cycles / beat",rateB:"B · cycles / beat",blend:"Blend · A → B (%)",smooth:"Analysis smoothing (%)",wave:"Waveform",key:"Musical key",octave:"Base octave",pitch:"Base pitch (%)",volume:"Level (%)",filter:"Filter type",cutoff:"Cutoff (log scale)",resonance:"Resonance",fmWave:"Modulator waveform",fmRatio:"FM ratio",fmIndex:"FM index",fmTrimDb:"FM gain (dB)",fmHigh:"FM high-pass (Hz)",fmLow:"FM low-pass (Hz)",attack:"Attack (s)",decay:"Decay (s)",sustain:"Sustain (%)",release:"Release (s)",pitchAmount:"Pitch envelope (st)",pitchDecay:"Pitch decay (s)",effect:"Effect",wet:"Wet (%)",feedback:"Feedback (%)",crusherEnabled:"Enable audio bitcrusher",crusherBits:"Bit depth",crusherReduction:"Sample rate divisor",crusherMix:"Wet mix (%)",sourceA:"Source A",sourceB:"Source B",layerB:"Enable channel B",blendA:"Blend mode",opacityA:"Opacity (%)",blendB:"Blend mode",opacity:"Opacity (%)",frequency:"Spatial frequency / zoom",frequencyB:"Spatial frequency",angle:"Rotation (°)",distortion:"Distortion (%)",power:"Fractal power",iterations:"Iterations",juliaReal:"Julia real (c)",juliaImag:"Julia imaginary (c)",mandelX:"Centre X",mandelY:"Centre Y",depth:"Recursion depth",low:"Shadow colour",high:"Highlight colour",lowB:"Shadow colour",highB:"Highlight colour",rgb:"RGB separation (%)",pixel:"Pixel size (px)",pixelBits:"Image bit depth (bits / channel)",text:"Enter text",textAmount:"Motion amount (%)",textMode:"Text animation",resolution:"Resolution"};
  const labels={fm:"Frequency modulation","pink-noise":"Pink noise",saw:"Sawtooth",sawtooth:"Sawtooth",flat:"Flat",updown:"Up / down",step:"Stepped",trace:"Continuous trace",lowpass:"Low-pass",highpass:"High-pass",julia:"Julia set",mandelbrot:"Mandelbrot",sierpinski:"Sierpiński triangle",carpet:"Sierpiński carpet",hexagonal:"Hexagonal lattice",truchet:"Truchet tiles",tunnel:"Circular tunnel","polygon-tunnel":"Polygonal tunnel","spiral-tunnel":"Spiral tunnel","checker-tunnel":"Checker tunnel",interference:"Wave interference",radial:"Radial waves",stripes:"Sine stripes",grid:"Geometric grid",checker:"Checkerboard",noise:"Noise",solid:"Solid colour",text:"Typography",image:"Imported image"};
  const percentages=new Set(["blend","smooth","pitch","volume","sustain","wet","feedback","opacity","opacityA","crusherMix"]);
  const create=(tag,attrs={},value)=>{const e=doc.createElement(tag);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,v));if(value!==undefined)e.textContent=value;return e;};
  const title=value=>labels[value]||value.charAt(0).toUpperCase()+value.slice(1);
  function optionLabel(key,value){if(key==="recordMode")return {continuous:"Continuous · manual",linked:"Linked · one loop",pingpong:"Ping-pong · forward / reverse"}[value];if(key==="key")return P.manualKey(value).name;if(key==="resolution")return value.replace("x"," × ");if(key==="division")return "1 / "+value;if(key==="blendB")return I.BLEND_MODES.find(([k])=>k===value)?.[1]||value;if(key==="wave"&&value==="noise")return "White noise";return title(value);}
  let state=E.defaults(),selected=-1,gesture=null,playing=false,beats=0,anchor=0,anchorBeats=0,raf=0,lastFrame=-Infinity,graph=null,context=null,starting=false,generation=0,timer=null,lastScheduled=-1,lastArp=null,lastNote=null,features={},renderError=false,upload=null,uploadEpoch=0,projectEpoch=0,opening=false,recording=null,take=null,takeDuration=0,takeLimit=120000,arranging=false;
  const canvas=q("[data-preview]"),renderer=new I.Renderer(canvas,()=>doc.createElement("canvas")),pad=q("[data-pad]"),scope=q("[data-scope]"),scopeCtx=scope.getContext("2d");
  let waveSamples=null,bins=null,tunnelTransport=E.tunnelClock(),crusherLoading=null,crusherError="";
  const scheduledSteps=new Map();
  const controlMap=new Map();
  let routingSignature="";
  function format(key,v){if(percentages.has(key))return Math.round(v*100)+"%";if(key==="cutoff")return Math.round(P.cutoff(v))+" Hz";if(key==="crusherBits")return v+" bit";if(key==="crusherReduction")return "÷"+v+(context?.sampleRate?" · "+(context.sampleRate/v/1000).toFixed(2)+" kHz":"");return Number(v.toFixed(3)).toString();}
  function makeControls(){
    for(const row of qa("[data-controls]"))for(const key of row.dataset.controls.split(" ")){
      const d=E.schema[key],label=create("label",{"data-field":key}),name=create("span",{},words[key]),id="st-field-"+key;let input,output;
      if(d.options){input=create("select",{id});for(const value of d.options)input.append(create("option",{value},optionLabel(key,value)));}
      else if(d.boolean){label.className="it-check";input=create("input",{id,type:"checkbox"});}
      else if(d.text)input=create("input",{id,type:"text",maxlength:120});
      else if(d.color)input=create("input",{id,type:"color"});
      else {input=create("input",{id,type:"range",min:d.min,max:d.max,step:d.step});output=create("output",{for:id});label.className="it-slider";name.append(" ",output);}
      label.htmlFor=id;if(d.boolean)label.append(input,name);else label.append(name,input);
      row.append(label);controlMap.set(key,{input,output,label});
      input.addEventListener("input",()=>{
        if(recording&&(["resolution","recordMode"].includes(key)||(recording.plan.totalBeats!==null&&["bpm","bars","division"].includes(key)))){updateControls();return;}
        if(key==="bpm")reanchor();
        const next=d.boolean?input.checked:d.options||d.text||d.color?input.value:Number(input.value);
        state.values[key]=E.field(key,next);
        if(key==="crusherEnabled"&&!state.values.crusherEnabled)crusherError="";
        if(key==="bpm")reanchor(beats);
        if(key==="mode"){selected=-1;drawPath();}
        if(["arp","steps","division","direction","pattern","octaves","bpm"].includes(key))resetScheduling();
        if(key==="resolution"&&recording)stopRecording("Resolution changed.");
        updateControls();updateTransport();invalidate();
      });
    }
  }
  function updateControls(){
    const v=state.values;
    for(const [key,{input,output}] of controlMap){
      if(E.schema[key].boolean)input.checked=v[key];else if(input.value!==String(v[key]))input.value=String(v[key]);
      if(output)output.textContent=format(key,v[key]);
    }
    const show=(key,yes)=>controlMap.get(key).label.hidden=!yes;
    q("[data-fm]").hidden=v.wave!=="fm";
    refreshCrusher();
    for(const id of ["A","B"]){
      const enabled=id==="A"||v.layerB,source=v["source"+id],suffix=id==="A"?"":"B",procedural=E.procedural(source),specific=new Set(E.sourceParameterKeys(id,source));
      for(const key of ["frequency","angle","distortion"])show(key+suffix,enabled&&procedural);
      show("low"+suffix,enabled&&(procedural||source==="image"));show("high"+suffix,enabled&&(procedural||source==="solid"));
      for(const k of new Set(E.parameterDefs.map(([key])=>E.parameterKey(id,key))))show(k,enabled&&specific.has(k));
    }
    show("blendA",v.layerB);show("opacityA",v.layerB);
    for(const key of ["sourceB","blendB","opacity"])show(key,v.layerB);
    if(routingSignature!==sourceSignature())drawRoutes();
    show("motion",v.mode==="graph");show("x",v.mode==="pad");show("y",v.mode==="pad");
    q("[data-graph-tools]").hidden=v.mode!=="graph";
    q("[data-adsr]").setAttribute("d",P.adsrCurve(v));
    const trace=(f)=>"M"+Array.from({length:121},(_,i)=>[2*i,36-27*f(i/120*2)].join(",")).join("L");
    const a=t=>I.wave(v.shapeA,t*v.rateA),b=t=>I.wave(v.shapeB,t*v.rateB);
    q("[data-wave-a]").setAttribute("d",trace(a));q("[data-wave-b]").setAttribute("d",trace(b));q("[data-wave-mix]").setAttribute("d",trace(t=>a(t)*(1-v.blend)+b(t)*v.blend));
    const steps=q("[data-steps]");if(steps.children.length!==v.steps){steps.replaceChildren(...Array.from({length:v.steps},(_,i)=>create("span",{},String(i+1))));}
    action("delete-point").disabled=selected<0;action("add-point").disabled=state.points.length>=32;
  }
  function groupedSelect(options,groups,value,aria){
    const s=create("select",{"aria-label":aria});
    for(const [group,keys] of groups){const g=create("optgroup",{label:group});for(const key of keys)g.append(create("option",{value:key},options[key]));s.append(g);}
    s.value=value;return s;
  }
  const sourceSignature=()=>JSON.stringify([state.values.sourceA,state.values.sourceB,state.values.layerB,state.values.crusherEnabled]);
  function drawRoutes(){
    routingSignature=sourceSignature();
    const container=q("[data-routes]");container.replaceChildren();
    const sourceGroups=[["Shared signals",["x","y","lfoA","lfoB","lfo","step","gate","beat"]],["Sound",["rms","bass","mid","treble","note"]],["Image",["brightness","hue","contrast"]]];
    const targetGroups=E.targetGroups(state.values).map(([group,keys])=>[group.startsWith("Channel ")?group+" · "+title(state.values["source"+group.slice(-1)]):group,keys]),available=E.activeTargets(state.values);
    state.routes.forEach((r,i)=>{
      const row=create("div",{class:"st-route"}),label=(name,input)=>{const l=create("label",{},name);l.append(input);return l;};
      const source=groupedSelect(E.SOURCE_LABELS,sourceGroups,r.source,"Route "+(i+1)+" source"),active=available.has(r.target),target=groupedSelect(E.TARGET_LABELS,targetGroups,active?r.target:"","Route "+(i+1)+" target");
      const notice=create("small",{class:"st-route-paused","aria-live":"polite"},active?"":"Paused · "+E.TARGET_LABELS[r.target]);notice.hidden=active;
      let placeholder;
      if(!active){placeholder=create("option",{value:""},"Choose available target");placeholder.disabled=true;target.append(placeholder);target.value="";}
      source.addEventListener("input",()=>{r.source=source.value;invalidate();});
      target.addEventListener("input",()=>{if(!available.has(target.value))return;r.target=target.value;placeholder?.remove();notice.hidden=true;notice.textContent="";invalidate();});
      const targetLabel=label("Target",target);targetLabel.append(notice);row.append(label("Source",source),targetLabel);
      for(const [key,name] of [["lo","From %"],["hi","To %"],["depth","Depth %"]]){
        const input=create("input",{type:"number",min:0,max:100,step:1,value:Math.round(r[key]*100),"aria-label":"Route "+(i+1)+" "+name});
        input.addEventListener("change",()=>{r[key]=E.clamp(Number(input.value)||0,0,100)/100;input.value=Math.round(r[key]*100);invalidate();});row.append(label(name,input));
      }
      const check=create("input",{type:"checkbox","aria-label":"Enable route "+(i+1)});check.checked=r.enabled;
      check.addEventListener("change",()=>{r.enabled=check.checked;invalidate();});const enabled=create("label",{class:"it-check"});enabled.append(check,"On");
      const remove=create("button",{type:"button","aria-label":"Remove route "+(i+1)},"×");remove.addEventListener("click",()=>{state.routes.splice(i,1);drawRoutes();invalidate();});
      row.append(enabled,remove);container.append(row);
    });
    action("add-route").disabled=state.routes.length>=16;
  }
  const svg=(tag,attrs)=>{const e=doc.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);return e;};
  const coords=p=>[p.x*100,(1-p.y)*100];
  function drawPath(){
    const points=state.values.mode==="graph"?state.points:[],g=q("[data-points]"),h=q("[data-handles]");
    q("[data-path]").setAttribute("d",points.length?"M"+coords(points[0]).join(",")+points.map((p,i)=>P.pathSegmentCommand(p,points[(i+1)%points.length])).join(""):"");
    g.replaceChildren();h.replaceChildren();
    points.forEach((p,i)=>{
      const [x,y]=coords(p);
      if(i===selected&&p.handle)for(const sign of [-1,1]){
        const [hx,hy]=coords(P.pathHandle(p,sign));if(Math.hypot(hx-x,hy-y)<.25)continue;
        h.append(svg("line",{class:"path-handle-line",x1:x,y1:y,x2:hx,y2:hy}));
        h.append(svg("circle",{class:"path-handle",cx:hx,cy:hy,r:1.55,"data-handle":sign}));
      }
      g.append(svg("circle",{class:i===selected?"path-point-selected":"path-point",cx:x,cy:y,r:2.4,"data-point":i}));
      const text=svg("text",{class:"path-point-label",x:E.clamp(x,2,98),y:E.clamp(y,2,98)});text.textContent=i+1;g.append(text);
    });
    action("delete-point").disabled=selected<0;action("add-point").disabled=state.points.length>=32;
  }
  function pointFrom(event){const r=pad.getBoundingClientRect();return{x:E.clamp((event.clientX-r.left)/r.width),y:E.clamp(1-(event.clientY-r.top)/r.height)};}
  function changePoint(p,curve=false,sign=1){
    if(state.values.mode==="pad"){state.values.x=p.x;state.values.y=p.y;updateControls();}
    else if(state.points[selected]){if(curve){const a=state.points[selected];a.handle={x:(p.x-a.x)*sign,y:(p.y-a.y)*sign};}else Object.assign(state.points[selected],p);drawPath();}
    invalidate();
  }
  pad.addEventListener("pointerdown",event=>{
    if(event.button!==0)return;event.preventDefault();pad.focus({preventScroll:true});
    const p=pointFrom(event);let curve=false,sign=1;
    if(state.values.mode==="graph"){
      const index=event.target.getAttribute("data-point"),handle=event.target.getAttribute("data-handle");
      if(handle!==null&&selected>=0){curve=true;sign=Number(handle);}
      else if(index!==null){selected=Number(index);curve=event.altKey;drawPath();}
      else if(state.points.length<32){state.points.push(p);selected=state.points.length-1;drawPath();}else return;
    }else changePoint(p);
    gesture={id:event.pointerId,curve,sign,initial:p};pad.setPointerCapture(event.pointerId);invalidate();
  });
  pad.addEventListener("pointermove",event=>{if(gesture?.id===event.pointerId)changePoint(pointFrom(event),gesture.curve||event.altKey,gesture.sign);});
  for(const type of ["pointerup","pointercancel","lostpointercapture"])pad.addEventListener(type,event=>{if(gesture?.id===event.pointerId)gesture=null;});
  function deletePoint(){if(selected<0)return;state.points.splice(selected,1);selected=Math.min(selected,state.points.length-1);drawPath();invalidate();}
  pad.addEventListener("keydown",event=>{
    if(event.key==="Delete"||event.key==="Backspace"){if(state.values.mode==="graph"){event.preventDefault();deletePoint();}return;}
    const dx=event.key==="ArrowLeft"?-1:event.key==="ArrowRight"?1:0,dy=event.key==="ArrowDown"?-1:event.key==="ArrowUp"?1:0;
    if(!dx&&!dy)return;event.preventDefault();const delta=event.shiftKey?.05:.01;
    if(state.values.mode==="graph"&&selected<0&&state.points.length)selected=0;
    const p=state.values.mode==="graph"?state.points[selected]:state.values;if(!p)return;
    if(event.altKey&&state.values.mode==="graph"){const h=p.handle||{x:0,y:0};p.handle={x:E.clamp(h.x+dx*delta,-1,1),y:E.clamp(h.y+dy*delta,-1,1)};drawPath();invalidate();}
    else changePoint({x:E.clamp(p.x+dx*delta),y:E.clamp(p.y+dy*delta)});
  });
  function clock(){return context?context.currentTime:env.performance.now()/1000;}
  function currentBeats(){return playing?anchorBeats+Math.max(0,clock()-anchor)*state.values.bpm/60:beats;}
  function reanchor(value=currentBeats()){beats=value;anchorBeats=value;anchor=clock();}
  function resetScheduling(){scheduledSteps.clear();lastScheduled=-1;if(graph){graph.stopArp();graph.release({...state.values,release:.025},true);}lastArp=null;lastNote=null;}
  function settings(v){return {...v,envAShape:"flat",envBShape:"flat",envMix:0,envARate:1,envBRate:1,volume:E.clamp(v.volume,0,.4),fmHigh:Math.min(v.fmHigh,v.fmLow)};}
  function routedAt(b){return E.routed(state,E.signals(state,b,features,recording?.plan));}
  // Use the same fail-open AudioWorklet and limiter as the Acoustic
  // Cabinet. Loading is lazy, and a stale request cannot touch a new graph.
  function applyCrusher(v){if(graph)graph.setCrusher(v.crusherEnabled,E.crusherSettings(v));}
  function updateCrusherStatus(){
    const v=state.values,notice=q("[data-crusher-status]");
    controlMap.get("crusherReduction").output.textContent=format("crusherReduction",v.crusherReduction);
    const message=!v.crusherEnabled?"Bypassed":!graph?"Queued · enable sound to apply":crusherLoading?"Preparing processor…":crusherError||"Active · affects playback, audio analysis and recording";
    if(notice.textContent!==message)notice.textContent=message;
  }
  function refreshCrusher(){
    const g=graph,v=playing&&g?routedAt(currentBeats()):state.values;
    applyCrusher(v);
    if(g&&v.crusherEnabled&&!g.crusherNode&&!crusherLoading&&!crusherError){
      const request={graph:g};crusherLoading=request;
      (async()=>{
        try{
          await g.prepareCrusher(env,"../assets/bitcrusher-worklet.js",()=>{
            if(graph!==g)return;crusherError="Processor error · dry output restored. Toggle the crusher to retry.";updateCrusherStatus();
          });
          if(graph===g&&crusherLoading===request)applyCrusher(playing?routedAt(currentBeats()):state.values);
        }catch(error){
          if(graph===g&&crusherLoading===request)crusherError=(error.message||"Bitcrusher unavailable")+" · dry output retained. Toggle the crusher to retry.";
        }finally{
          if(graph===g&&crusherLoading===request){crusherLoading=null;updateCrusherStatus();}
        }
      })();
    }
    updateCrusherStatus();
  }
  function tick(){
    if(!playing||!graph||context?.state!=="running")return;
    const b=currentBeats(),plan=recording?.plan;if(plan?.totalBeats!=null&&b>=plan.totalBeats){finishTimedRecording();return;}
    const v=routedAt(b),s=settings(v),now=context.currentTime;
    try{
      graph.settings(s,v.pitch,v.cutoff);applyCrusher(v);
      if(lastArp!==v.arp){graph.stopArp();graph.release({...s,release:.025},true);lastScheduled=-1;lastArp=v.arp;}
      if(v.arp){
        // Schedule upcoming steps, with bounded lookahead. If a tab stalls,
        // skip missed steps rather than replaying a burst of old notes.
        const timing=E.timing(v,b),sub=4/Number(v.division);
        const future=b+.10*v.bpm/60,end=Math.min(E.timing(v,future).index,plan?.totalBeats!=null?Math.ceil(plan.totalBeats/sub)-1:Infinity);
        // A tenth of a second of audio-clock lookahead allows raster
        // rendering to run without shifting the arpeggiator's beat grid.
        // Do not queue missed steps when a slow frame overruns that window.
        for(let idx=Math.max(timing.index,lastScheduled+1);idx<=end;idx++){
          const startBeat=idx*sub,when=now+Math.max(.005,(startBeat-b)*60/v.bpm);
          const nv=routedAt(Math.max(startBeat,b)),note=E.noteFor(nv,E.recordNoteIndex(idx,nv.division,plan));
          const duration=(startBeat+sub*nv.gate/100-Math.max(startBeat,b))*60/v.bpm;
          if(duration>=.015){graph.playArpNote(note,settings(nv),when,duration);scheduledSteps.set(idx,{values:nv,note,when,end:when+duration});}lastScheduled=idx;
        }
        // This describes the note belonging to the current visual step,
        // not the one scheduled slightly ahead of it.
        for(const index of scheduledSteps.keys())if(index<timing.index)scheduledSteps.delete(index);
        const note=E.noteFor(v,E.recordNoteIndex(timing.index,v.division,plan));lastNote=scheduledSteps.get(timing.index)?.note||null;features.note=E.clamp((note.midi-36)/60);
      }else{const note=E.noteFor(v,0);graph.press(note,s);lastNote=note;features.note=E.clamp((note.midi-36)/60);}
    }catch(error){pause("Audio error: "+error.message);disableSound();}
  }
  function clearAudioFeatures(){for(const key of ["rms","bass","mid","treble","note"])delete features[key];waveSamples?.fill(0);q('[data-meter="rms"]').value=0;drawScope();}
  async function enableSound(){
    if(starting||graph||opening)return;const token=++generation;starting=true;updateTransport();
    let c,g;
    try{
      const Audio=env.AudioContext||env.webkitAudioContext;if(!Audio)throw Error("Web Audio is unavailable.");
      c=new Audio();await c.resume();
      if(token!==generation){await c.close().catch(()=>{});return;}if(c.state!=="running")throw Error("Audio could not start.");
      const position=currentBeats();g=new P.PadGraph(c,"synth");g.analyser.connect(c.destination);
      context=c;graph=g;waveSamples=new Float32Array(g.analyser.fftSize);bins=new Uint8Array(g.analyser.frequencyBinCount);
      reanchor(position);resetScheduling();refreshCrusher();timer=env.setInterval(tick,20);if(playing)tick();
      c.addEventListener("statechange",()=>{if(context===c&&c.state!=="running"){pause("Audio interrupted. Enable sound to resume.");disableSound();}});
      status(playing?"Playing · sound enabled":"Paused · sound enabled");
    }catch(error){try{g?.dispose();}catch{}if(c&&c.state!=="closed")await c.close().catch(()=>{});if(token===generation)status("Sound unavailable: "+error.message);}
    finally{if(token===generation){starting=false;updateTransport();}}
  }
  async function disableSound(){
    ++generation;starting=false;if(recording?.plan.totalBeats!=null)pause("Sound disabled.");const position=currentBeats();stopRecording("Sound disabled.");
    if(timer!==null){env.clearInterval(timer);timer=null;}
    const c=context,g=graph;context=null;graph=null;crusherLoading=null;crusherError="";updateCrusherStatus();scheduledSteps.clear();reanchor(position);lastNote=null;lastArp=null;lastScheduled=-1;
    try{g?.dispose();}catch{}clearAudioFeatures();updateTransport();invalidate();status(playing?"Playing · sound off":"Paused · sound off");
    if(c&&c.state!=="closed")await c.close().catch(()=>{});
  }
  function drawScope(){
    const w=scope.width,h=scope.height;scopeCtx.fillStyle="#090705";scopeCtx.fillRect(0,0,w,h);scopeCtx.strokeStyle="#665337";scopeCtx.beginPath();scopeCtx.moveTo(0,h/2);scopeCtx.lineTo(w,h/2);scopeCtx.stroke();
    if(!waveSamples||!graph||!playing)return;
    scopeCtx.strokeStyle="#ffd563";scopeCtx.beginPath();for(let i=0;i<w;i++){const y=h/2-waveSamples[Math.floor(i*waveSamples.length/w)]*h*2;scopeCtx[i?"lineTo":"moveTo"](i,E.clamp(y,1,h-1));}scopeCtx.stroke();
  }
  function updatePadArp(p,t,effective){
    // In silent preview use the same planned sequence. With sound enabled,
    // retain the settings of the scheduled note so live graph motion cannot
    // change its displayed pitch halfway through a gate.
    const scheduled=graph&&scheduledSteps.get(t.index),gate=graph&&playing?Number(!!scheduled&&context.currentTime>=scheduled.when&&context.currentTime<scheduled.end&&!!t.gate):t.gate;
    const display=E.arpDisplay(scheduled?.values||effective,p,{...t,gate},playing),cursor=q("[data-cursor]"),ring=q("[data-arp-anchor]");
    for(const [node,x,y] of [[cursor,display.x,display.y],[ring,display.baseX,display.baseY]]){
      node.setAttribute("cx",x*100);node.setAttribute("cy",(1-y)*100);
    }
    ring.setAttribute("visibility",display.active?"visible":"hidden");
    pad.dataset.active=String(playing);pad.dataset.arp=String(display.active);
    q("[data-pad-arp-step]").textContent=display.active?display.step+" / "+display.total+(display.gateOpen?" · "+display.note:" · rest"):"—";
    q("[data-pad-arp-help]").hidden=!state.values.arp;
  }
  function updateReadouts(b,p,t,effective){
    q("[data-clock]").textContent="Beat "+(Math.floor(b)% (state.values.bars*4)+1)+(state.values.arp?" · Step "+(t.step+1):"")+(lastNote?" · "+lastNote.label:"");
    updatePadArp(p,t,effective);
    q("[data-pad-readout]").textContent="X "+p.x.toFixed(2)+" · Y "+p.y.toFixed(2);
    Array.from(q("[data-steps]").children).forEach((e,i)=>e.classList.toggle("active",playing&&state.values.arp&&i===t.step&&t.gate===1));
    for(const m of qa("[data-meter]"))m.value=features[m.dataset.meter]??0;
    const line=q("[data-scanline]");line.hidden=!q("[data-scan-toggle]").checked;line.style.top=(t.phase*100)+"%";
  }
  function render(advance=false){
    const b=currentBeats(),v=state.values,plan=recording?.plan,t=E.recordTiming(v,b,plan);
    if(graph&&playing){const a=E.audioFeatures(graph.analyser,context.sampleRate,waveSamples,bins);Object.assign(features,E.smoothFeatures(features,a,v.smooth));}
    const p=E.signals(state,b,features,plan),effective=E.routed(state,p),travel=E.advanceTunnelClock(tunnelTransport,effective,b,plan),image=E.visualState(effective,!!upload,t.phase,travel);
    const [w,h]=v.resolution.split("x").map(Number);renderer.resize(w,h);
    const frame=renderer.render(image,t.phase,advance);
    // When paused, refresh only if settings change; while running, sample one
    // completed frame and feed its features into the next modulation tick.
    Object.assign(features,E.smoothFeatures(features,E.sampleImage(frame,t.phase),v.smooth));
    updateReadouts(E.recordPosition(b,plan),p,t,effective);drawScope();updateRecordingReadout();
  }
  function safeRender(advance){try{render(advance);renderError=false;}catch(error){if(!renderError){renderError=true;pause("Rendering stopped: "+error.message);}}}
  function animation(now){raf=0;if(!playing)return;if(recording?.plan.totalBeats!=null&&currentBeats()>=recording.plan.totalBeats){finishTimedRecording();return;}if(now-lastFrame>=1000/24){lastFrame=now;safeRender(true);}if(playing)raf=env.requestAnimationFrame(animation);}
  function invalidate(){if(!playing)safeRender(false);}
  function play(){if(playing||opening)return;reanchor();playing=true;lastFrame=-Infinity;resetScheduling();updateTransport();status(graph?"Playing · sound enabled":"Playing · sound off");tick();raf=env.requestAnimationFrame(animation);}
  function pause(message){const plan=recording?.plan;if(playing){reanchor(E.recordPosition(currentBeats(),plan));playing=false;}if(plan?.mode==="pingpong")tunnelTransport.beat=beats;if(raf)env.cancelAnimationFrame(raf);raf=0;stopRecording();resetScheduling();if(graph){const p=graph.master.gain;p.cancelScheduledValues(context.currentTime);p.setValueAtTime(0,context.currentTime);}clearAudioFeatures();const p=E.signals(state,beats,features);updateReadouts(beats,p,E.timing(state.values,beats),E.routed(state,p));updateTransport();status(message||"Paused · "+(graph?"sound enabled":"sound off"));}
  function restart(){if(recording?.plan.totalBeats!=null)return;reanchor(0);tunnelTransport=E.tunnelClock();renderer.reset();features={};resetScheduling();invalidate();}
  const timeLabel=(ms,tenths=false)=>{
    const units=Math.floor(Math.max(0,ms)/(tenths?100:1000)),seconds=tenths?Math.floor(units/10):units;
    return Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0")+(tenths?"."+units%10:"");
  };
  const elapsedRecording=s=>s.elapsed??Math.max(0,env.performance.now()-s.startedAt);
  function updateRecordingReadout(){
    const s=recording,elapsed=s?elapsedRecording(s):take?takeDuration:0,limit=s?s.limitMs:take?takeLimit:E.recordPlan(state.values).limitMs;
    q("[data-record-meter]").dataset.recordState=s?(s.stopping?"stopping":"recording"):take?"ready":"idle";
    q("[data-record-label]").textContent=s?(s.stopping?"Finishing…":s.plan.mode==="pingpong"?(currentBeats()<s.plan.loopBeats?"Recording · forward":"Recording · reverse"):"Recording"):take?"Last recording":"Ready to record";
    q("[data-record-time]").textContent=timeLabel(elapsed,true);q("[data-record-limit]").textContent="/ "+timeLabel(limit,limit%1000!==0);
    const progress=q("[data-record-progress]");progress.max=limit/1000;progress.value=Math.min(elapsed,limit)/1000;
  }
  function updateTransport(){
    action("play").textContent=playing?"Pause":"Play";action("play").setAttribute("aria-pressed",playing);action("play").disabled=opening;
    action("sound").textContent=starting?"Enabling…":graph?"Disable sound":"Enable sound";action("sound").disabled=starting||opening;action("sound").setAttribute("aria-pressed",!!graph);
    const timed=state.values.recordMode!=="continuous",locked=!!recording&&recording.plan.totalBeats!==null;
    action("record").disabled=!(graph&&(playing||timed)&&!recording&&env.MediaRecorder&&canvas.captureStream&&webmMime());
    action("record").title=webmMime()&&canvas.captureStream?(timed?"Enable sound to record from the loop origin":"Play with sound enabled to record"):"WebM recording is unavailable in this browser";
    action("stop-record").disabled=!recording||recording.stopping;action("download").disabled=!take;
    for(const key of ["resolution","recordMode"])controlMap.get(key).input.disabled=!!recording;
    for(const key of ["bpm","bars","division"])controlMap.get(key).input.disabled=locked;action("restart").disabled=locked;
    updateRecordingReadout();
  }
  function webmMime(){if(!env.MediaRecorder?.isTypeSupported)return "";return ["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"].find(m=>env.MediaRecorder.isTypeSupported(m))||"";}
  function download(blob,name){const url=env.URL.createObjectURL(blob),a=create("a",{href:url,download:name});doc.body.append(a);a.click();a.remove();env.setTimeout(()=>env.URL.revokeObjectURL(url),1500);}
  function timestamp(){return new Date().toISOString().replace(/[:.]/g,"-");}
  function startRecording(){
    const plan=E.recordPlan(state.values);if(!graph||(!playing&&plan.totalBeats===null)||recording)return;const mimeType=webmMime();if(!mimeType){status("This browser cannot record WebM with audio.");return;}
    let tracks=[];
    try{
      const stream=canvas.captureStream(24);tracks=stream.getVideoTracks();
      const audio=graph.destination.stream.getAudioTracks()[0];if(!audio||!tracks.length)throw Error("Audio or video track unavailable.");
      tracks.push(audio.clone());const media=new MediaStream(tracks),recorder=new MediaRecorder(media,{mimeType,videoBitsPerSecond:2500000,audioBitsPerSecond:128000});
      if(plan.totalBeats!==null){if(playing)pause();restart();}
      const session={recorder,tracks,chunks:[],size:0,stopping:false,timer:null,failed:false,startedAt:env.performance.now(),limitMs:plan.limitMs,plan};recording=session;
      recorder.ondataavailable=e=>{if(e.data.size){session.chunks.push(e.data);session.size+=e.data.size;}if(session.size>64*1024*1024&&!session.stopping){if(plan.totalBeats!==null)pause("Recording size limit reached.");else stopRecording("Recording size limit reached.");}};
      recorder.onerror=()=>{session.failed=true;if(plan.totalBeats!==null)pause("Recording failed.");else stopRecording("Recording failed.");};
      recorder.onstop=()=>{env.clearTimeout(session.timer);tracks.forEach(t=>t.stop());if(!session.failed&&session.size){take=new Blob(session.chunks,{type:recorder.mimeType||mimeType});takeDuration=elapsedRecording(session);takeLimit=session.limitMs;status("Recording ready · "+(take.size/1024/1024).toFixed(1)+" MB");}else status("Recording failed or was empty.");if(recording===session)recording=null;updateTransport();};
      recorder.start(1000);session.startedAt=env.performance.now();if(plan.totalBeats!==null)play();session.timer=env.setTimeout(()=>plan.totalBeats===null?stopRecording("Two-minute recording limit reached."):finishTimedRecording(),session.limitMs);status("Recording audio and image…");updateTransport();
    }catch(error){tracks.forEach(t=>t.stop());recording=null;status("Recording unavailable: "+error.message);updateTransport();}
  }
  function finishTimedRecording(){const s=recording;if(!s||s.stopping||s.plan.totalBeats===null)return;reanchor(s.plan.totalBeats);safeRender(true);pause(s.plan.mode==="pingpong"?"Forward / reverse loop captured.":"Linked loop captured.");}
  function stopRecording(message){const s=recording;if(!s||s.stopping)return;s.elapsed=elapsedRecording(s);s.stopping=true;env.clearTimeout(s.timer);try{if(s.recorder.state!=="inactive")s.recorder.stop();}catch{ s.tracks.forEach(t=>t.stop());recording=null;}if(message)status(message);updateTransport();}
  async function openProject(file){
    if(!file)return;const token=++projectEpoch;if(file.size>1024*1024){opening=false;updateTransport();projectStatus("Project is too large.");return;}
    try{
      const next=E.validate(JSON.parse(await file.text()));if(token!==projectEpoch)return;
      opening=true;updateTransport();pause();await disableSound();if(token!==projectEpoch)return;
      // Remove the previous project's imported image rather than treating it
      // as part of a newly opened JSON file.
      ++uploadEpoch;upload?.close?.();upload=null;renderer.uploads.a=renderer.uploads.b=null;q("[data-upload]").value="";q("[data-upload-note]").textContent="If this project uses an imported image, choose the file again.";
      state=next;selected=-1;features={};reanchor(0);tunnelTransport=E.tunnelClock();renderer.reset();updateControls();drawPath();drawRoutes();invalidate();session?.save();projectStatus("Project opened · motion and sound off.");
    }catch(error){if(token===projectEpoch)projectStatus("Could not open project: "+error.message);}
    finally{if(token===projectEpoch){opening=false;updateTransport();}}
  }
  async function importImage(file){
    if(!file)return;const token=++uploadEpoch,note=q("[data-upload-note]");
    const fail=message=>{note.textContent="Could not import "+file.name+" · "+message+(upload?" Previous image retained.":"");};
    if(!file.size){fail("The file is empty.");return;}
    if(file.size>20*1024*1024){fail("File is "+(file.size/1024/1024).toFixed(1)+" MiB; maximum 20 MiB.");return;}
    if(/^(audio|video)\//.test(file.type||"")){fail("This input accepts still images, not audio or video. Export a PNG, JPEG or WebP frame.");return;}
    note.textContent="Decoding "+file.name+"…";
    let bitmap;
    try{
      try{bitmap=await env.createImageBitmap(file);}catch{throw Error("The browser could not decode this image format, or the file is damaged. Try PNG, JPEG or WebP.");}
      if(token!==uploadEpoch){bitmap.close();return;}
      if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>40000000){const dimensions=bitmap.width+" × "+bitmap.height;bitmap.close();throw Error("Image dimensions "+dimensions+" are invalid or exceed 40 megapixels.");}
      upload?.close?.();upload=bitmap;renderer.uploads.a=renderer.uploads.b=bitmap;note.textContent=file.name+" · "+bitmap.width+" × "+bitmap.height+" · local still image";if(state.values.sourceA!=="image"&&state.values.sourceB!=="image"){state.values.sourceA="image";updateControls();}features={};invalidate();
    }catch(error){if(token===uploadEpoch)fail(error.message||"Unknown image decoding error.");}
  }
  makeControls();drawRoutes();updateControls();drawPath();
  const grid=q("[data-panels]"),initialOrder=Array.from(grid.children);
  function reflectLayout(){if(!layout)return;const free=layout.active;action("free").setAttribute("aria-pressed",layout.preferred);action("arrange").setAttribute("aria-pressed",arranging);grid.dataset.arranging=String(arranging);for(const panel of grid.children){panel.querySelector(".it-panel-tools").hidden=!arranging;panel.querySelector("[data-free-move]").hidden=!free;panel.querySelector("[data-free-resize]").hidden=!free;for(const b of panel.querySelectorAll("[data-move-order]"))b.hidden=free;}}
  const panelIds=initialOrder.map(p=>p.dataset.panel),consent=env.HeketroceraCookies;
  const rememberButton=action("remember-layout"),layoutStatus=q("[data-layout-status]");
  function reflectRememberLayout(message){
    const enabled=consent?.allows("signalWorkspace")===true;
    rememberButton.disabled=typeof consent?.set!=="function";
    rememberButton.setAttribute("aria-pressed",String(enabled));
    const text=message??(enabled?"Layout remembered in this browser.":"Layout is kept for this visit only.");
    if(layoutStatus.textContent!==text)layoutStatus.textContent=text;
  }
  function saveLayout(){
    const saved=env.ImageToysWorkspace.saveSignalLayout(env,{order:Array.from(grid.children,p=>p.dataset.panel),preferred:layout.preferred,positions:layout.positions},panelIds);
    if(consent?.allows("signalWorkspace"))reflectRememberLayout(saved?"Layout saved in this browser.":"Browser storage unavailable; this layout may not survive a reload.");
    return saved;
  }
  function toggleRememberLayout(){
    if(!consent?.set)return;
    const remember=rememberButton.getAttribute("aria-pressed")!=="true";
    consent.refresh?.(true);
    // This is a narrowly scoped opt-in; never turn on other optional features.
    consent.set({...consent.get(),signalWorkspace:remember});
    if(remember)saveLayout();
  }
  let layout=new env.ImageToysWorkspace.FreeLayout(grid,env,()=>reflectLayout(),saveLayout);
  const savedLayout=env.ImageToysWorkspace.loadSignalLayout(env,panelIds);
  if(savedLayout){
    const panels=new Map(initialOrder.map(p=>[p.dataset.panel,p]));
    for(const id of savedLayout.order)grid.append(panels.get(id));
    layout.restore(savedLayout);
  }
  reflectRememberLayout();
  if(consent?.allows("signalWorkspace")&&!savedLayout)saveLayout();
  consent?.subscribe((choice,previous)=>{
    reflectRememberLayout();
    if(choice?.signalWorkspace&&!previous?.signalWorkspace){
      // A different tab may have opted in and saved its layout already.
      // Do not replace that layout with this tab's stale arrangement.
      if(!env.ImageToysWorkspace.loadSignalLayout(env,panelIds))saveLayout();
    }
  });
  for(const button of qa("[data-move-order]"))button.addEventListener("click",()=>{
    if(!arranging||layout.active)return;const panel=button.closest("[data-panel]");
    if(+button.dataset.moveOrder<0&&panel.previousElementSibling)grid.insertBefore(panel,panel.previousElementSibling);
    else if(+button.dataset.moveOrder>0&&panel.nextElementSibling)grid.insertBefore(panel,panel.nextElementSibling);
    else return;
    saveLayout();
  });
  const handlers={
    play:()=>playing?pause():play(),restart,sound:()=>graph?disableSound():enableSound(),
    png:()=>canvas.toBlob(b=>b?download(b,"signal-toys-"+timestamp()+".png"):status("PNG export failed."),"image/png"),
    record:startRecording,"stop-record":()=>recording?.plan.totalBeats!=null?pause("Recording stopped."):stopRecording(),"download":()=>take&&download(take,"signal-toys-"+timestamp()+".webm"),
    save:()=>{download(new Blob([JSON.stringify(E.project(state),null,2)],{type:"application/json"}),"signal-toys-"+timestamp()+".json");projectStatus("Project settings saved · media files are separate.");},
    open:()=>q("[data-project-file]").click(),
    "add-route":()=>{if(state.routes.length<16){state.routes.push(E.route("lfo",E.activeTargets(state.values).has("distortion")?"distortion":"rgb",0,1,.5));drawRoutes();invalidate();}},
    "reset-routes":()=>{state.routes=E.defaults().routes;drawRoutes();invalidate();},
    "add-point":()=>{if(state.points.length<32){state.points.push({x:state.values.x,y:state.values.y});selected=state.points.length-1;drawPath();invalidate();}},
    "delete-point":deletePoint,"clear-points":()=>{state.points=[];selected=-1;drawPath();invalidate();},"reset-points":()=>{state.points=E.defaults().points;selected=-1;drawPath();invalidate();},
    free:()=>{arranging=true;layout.setArranging(true);layout.setPreferred(!layout.preferred);reflectLayout();},"remember-layout":toggleRememberLayout,"arrange":()=>{arranging=!arranging;layout.setArranging(arranging);reflectLayout();},"reset-layout":()=>{layout.reset();arranging=false;layout.setArranging(false);initialOrder.forEach(p=>grid.append(p));reflectLayout();saveLayout();}
  };
  for(const [name,handler] of Object.entries(handlers))action(name).addEventListener("click",handler);
  q("[data-project-file]").addEventListener("change",event=>{const f=event.target.files[0];event.target.value="";openProject(f);});
  q("[data-upload]").addEventListener("change",event=>{const file=event.target.files[0];event.target.value="";importImage(file);});
  q("[data-scan-toggle]").addEventListener("change",()=>q("[data-scanline]").hidden=!q("[data-scan-toggle]").checked);
  env.addEventListener("pagehide",()=>{if(layout.gesture)layout.finish();pause();disableSound();});doc.addEventListener("visibilitychange",()=>{if(doc.hidden&&playing)pause("Paused because the page is hidden.");});
  reflectLayout();updateTransport();invalidate();
  const S=env.CabinetSession;
  const groupFor=k=>{
    if(["wave","key","octave","pitch"].includes(k))return "Oscillator";
    if(k.startsWith("crusher"))return "Audio bitcrusher";
    if(k.startsWith("fm")&&k!=="fmTrimDb")return "FM";
    if(["filter","cutoff","resonance","effect","wet","feedback"].includes(k))return "Filter & effects";
    if(["attack","decay","sustain","release","pitchAmount","pitchDecay"].includes(k))return "Note & pitch envelope";
    if(["arp","steps","octaves","division","direction","pattern","gate"].includes(k))return "Arpeggiator";
    if(["shapeA","shapeB","rateA","rateB","blend","smooth"].includes(k))return "Dual envelope";
    if(["mode","motion","x","y"].includes(k))return "XY pad / graph";
    if(["rgb","pixel","pixelBits"].includes(k))return "Visual effects";
    if(["textMode","textAmount"].includes(k))return "Typography";
    if(["sourceA","frequency","low","high","angle","distortion","blendA","opacityA","power","iterations","juliaReal","juliaImag","mandelX","mandelY","depth"].includes(k)||E.parameterDefs.some(([name])=>E.parameterKey("A",name)===k))return "Channel A";
    if(["sourceB","layerB","frequencyB","blendB","opacity","lowB","highB","angleB","distortionB"].includes(k)||E.parameterDefs.some(([name])=>E.parameterKey("B",name)===k)||["powerB","iterationsB","juliaRealB","juliaImagB","mandelXB","mandelYB"].includes(k))return "Channel B";
  };
  const restore=doc=>{state=E.validate(doc);selected=-1;gesture=null;features={};reanchor(0);tunnelTransport=E.tunnelClock();renderer.reset();updateControls();drawPath();drawRoutes();updateTransport();invalidate();};
  const session=S?.attach({root,env,kind:"synaesthetic",capture:()=>E.project(state),restore,reset:restore,busy:()=>!!(playing||graph||starting||opening||recording),
    groups:[...new Set(Object.keys(E.schema).map(groupFor).filter(Boolean))],randomise:locks=>{
      const doc=E.project(state);S.randomise(doc.values,Object.entries(E.schema).map(([key,d])=>({key,...d})),groupFor,locks);
      if(!locks.has("XY pad / graph")&&doc.values.mode==="graph")doc.points=Array.from({length:4},()=>({x:.1+.8*Math.random(),y:.1+.8*Math.random()}));
      restore(doc);
    }});
})();
