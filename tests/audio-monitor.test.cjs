const test = require("node:test");
const assert = require("node:assert/strict");
const {LiveMonitor,MonitorGraph} = require("../assets/audio-monitor.js");

const flush = () => new Promise(resolve=>setImmediate(resolve));

function harness({sink=true,blocked=false,failSink=false}={}) {
  function element(value="") {
    return {value,hidden:false,disabled:false,textContent:"",dataset:{},attrs:{},events:{},children:[],
      addEventListener(n,f){this.events[n]=f;},
      setAttribute(n,v){this.attrs[n]=v;},
      replaceChildren(...nodes){this.children=nodes;},
      get selectedOptions(){return this.children.filter(o=>o.value===this.value);}
    };
  }
  function node(name) {
    return {name,connections:new Set(),connect(other){this.connections.add(other);},disconnect(other){
      if(other){this.connections.delete(other);}else this.connections.clear();
    }};
  }
  const analyser=node("analyser");
  let countTracksStopped=0,acquireCount=0,releaseCount=0;
  const destinations=[];
  const context={state:"running",currentTime:1,
    createAnalyser(){return node("output analyser");},
    createGain(){
      const g=node("gain");g.gain={value:0,cancelScheduledValues(){},setValueAtTime(v){this.value=v;},
        setTargetAtTime(v){this.value=v;}};return g;
    },
    createMediaStreamDestination(){
      const d=node("media destination");d.stream={getTracks:()=>[{stop(){countTracksStopped++;}}]};
      destinations.push(d);return d;
    }
  };
  const session={context,analyser};
  const clients=new Set(["scope"]);
  const input={label:"Microphone",async acquire(client){acquireCount++;clients.add(client);return session;},
    release(client){releaseCount++;clients.delete(client);}};
  let playCount=0,pausedCount=0,shouldBlock=blocked;
  const fields=Object.fromEntries(["audio","start","stop","status","volume","volume-value"].map(n=>["[data-monitor-"+n+"]",element()]));
  const audio=fields["[data-monitor-audio]"];
  Object.assign(audio,{sinkId:"",muted:true,srcObject:null,async play(){playCount++;
    if(shouldBlock)throw Object.assign(Error("blocked"),{name:"NotAllowedError"});
  },pause(){pausedCount++;}});
  if(sink)audio.setSinkId=async id=>{if(failSink&&id==="headphones")throw Error("denied");audio.sinkId=id;};
  fields["[data-monitor-volume]"].value="15";
  fields["[data-audio-output]"]=element();
  fields["[data-output-help]"]=element();
  fields["[data-output-choose]"]=element();
  let deviceList=[{kind:"audiooutput",deviceId:"headphones",label:"Headphones"},{kind:"audioinput",deviceId:"mic",label:"Mic"}];
  const devices={events:{},async enumerateDevices(){return deviceList;},async selectAudioOutput(){return deviceList[0];},
    addEventListener(n,f){this.events[n]=f;}};
  const root={...element(),querySelector:s=>fields[s],ownerDocument:{createElement:()=>element()}};
  const env={navigator:{mediaDevices:devices},isSecureContext:true};
  const monitor=new LiveMonitor(root,input,env);
  return {monitor,analyser,context,session,clients,fields,audio,devices,destinations,
    unblock(){shouldBlock=false;},setDevices(list){deviceList=list;},
    stats:()=>({acquireCount,releaseCount,playCount,pausedCount,countTracksStopped})};
}

test("analyser pass-through is silent until monitor starts and stopping does not release the visualiser",async()=>{
  const h=harness();await flush();
  assert.equal(h.analyser.connections.size,0);
  assert.equal(h.stats().playCount,0);
  await h.monitor.start();
  assert.equal(h.monitor.phase,"playing");
  assert.equal(h.analyser.connections.size,1);
  assert.equal(h.monitor.graph.gain.gain.value,.15);
  assert.equal(h.audio.srcObject,h.destinations[0].stream);
  assert.equal(h.audio.muted,false);
  h.fields["[data-monitor-volume]"].value="30";
  h.monitor.updateVolume();
  assert.equal(h.monitor.graph.gain.gain.value,.3);
  h.monitor.stop();
  assert.equal(h.analyser.connections.size,0);
  assert.deepEqual([...h.clients],["scope"]);
  assert.equal(h.audio.srcObject,null);
  assert.equal(h.stats().countTracksStopped,1);
  assert.equal(h.audio.muted,true);
});

test("select a permitted output before playback and switch while monitoring",async()=>{
  const h=harness();await flush();
  assert.deepEqual(h.fields["[data-audio-output]"].children.map(o=>o.textContent),["System default","Headphones"]);
  assert.equal(await h.monitor.switchOutput("headphones"),true);
  await h.monitor.start();
  assert.equal(h.audio.sinkId,"headphones");
  await h.monitor.switchOutput("");
  assert.equal(h.audio.sinkId,"");
  assert.equal(h.audio.muted,false);
  assert.equal(h.monitor.phase,"playing");
  h.monitor.stop();
});

test("permission denied for a sink retains the previous output",async()=>{
  const h=harness({failSink:true});await flush();await h.monitor.start();
  assert.equal(await h.monitor.switchOutput("headphones"),false);
  assert.equal(h.audio.sinkId,"");
  assert.equal(h.fields["[data-audio-output]"].value,"");
  assert.equal(h.audio.muted,false);
  h.monitor.stop();
});

test("no device selection API still monitors through default output",async()=>{
  const h=harness({sink:false});await flush();
  assert.equal(h.fields["[data-audio-output]"].disabled,true);
  assert.equal(h.fields["[data-output-choose]"].hidden,true);
  await h.monitor.start();
  assert.equal(h.monitor.phase,"playing");
  h.monitor.stop();
});

test("autoplay-blocked live audio remains muted and can be enabled by another click",async()=>{
  const h=harness({blocked:true});await h.monitor.start();
  assert.equal(h.monitor.phase,"ready");
  assert.equal(h.monitor.graph.gain.gain.value,0);
  assert.equal(h.audio.muted,true);
  assert.equal(h.stats().acquireCount,1);
  h.unblock();
  await h.monitor.start();
  assert.equal(h.monitor.phase,"playing");
  assert.equal(h.stats().acquireCount,1);
  h.monitor.stop();
});

test("lost output or input ends monitoring rather than silently switching speakers",async()=>{
  const h=harness();await flush();await h.monitor.switchOutput("headphones");await h.monitor.start();
  h.setDevices([]);
  await h.monitor.refreshDevices(true);
  assert.equal(h.monitor.phase,"error");
  assert.equal(h.audio.muted,true);
  assert.equal(h.audio.srcObject,null);
  assert.deepEqual([...h.clients],["scope"]);
  const k=harness();await k.monitor.start();
  k.monitor.inputEnded();
  assert.equal(k.monitor.phase,"idle");
  assert.equal(k.audio.srcObject,null);
  assert.equal(k.stats().releaseCount,0);
});

test("stop during pending permission prevents a late playback connection",async()=>{
  const h=harness();
  let resolve;
  h.monitor.input.acquire=()=>new Promise(r=>{resolve=r;});
  const pending=h.monitor.start();
  h.monitor.stop();
  resolve(h.session);
  await pending;
  assert.equal(h.monitor.phase,"idle");
  assert.equal(h.analyser.connections.size,0);
  assert.equal(h.stats().playCount,0);
});

test("monitor exposes only its own post-volume output analyser and clears it on stop",async()=>{
  const h=harness(),signals=[];
  h.monitor.subscribeSignal(signal=>signals.push(signal));
  await h.monitor.start();
  const graph=h.monitor.graph,session=signals.at(-1);
  assert.equal(session.context,h.context);assert.equal(session.analyser,graph.analyser);
  assert.ok(graph.gain.connections.has(graph.analyser));
  assert.ok(graph.analyser.connections.has(graph.destination));
  h.monitor.stop();
  assert.equal(signals.at(-1),null);assert.equal(graph.analyser.connections.size,0);
});
