/* Image Toys: deterministic, local raster synthesis and loop rendering. */
(function(root,factory){
  const api=factory(typeof module==="object"&&module.exports?require("./kaoss-pad.js"):root.AudioToysPad);
  if(typeof module==="object"&&module.exports)module.exports=api;else root.ImageToysEngine=api;
})(typeof window==="object"?window:globalThis,function(path){
  "use strict";
  const TAU=Math.PI*2,clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mod=(v,n=1)=>((v%n)+n)%n;
  const WORDS=("Chrysalis Liminal Palimpsest Nocturne Vestige Entropy Penumbra Mycelium Spectral Metamorphosis Anamorphosis " +
    "Sycophant Lacuna Vesper Aporia Syzygy Nacre Ashen Threnody Nemesis Mimesis Sepulchre Phosphor Numinous " +
    "Myriapod Chitin Lichen Cicada Moth Corvid Aster Fern Fathom Halcyon Tesseract Parallax Oscillation " +
    "Sublimation Erosion Reverie Mnemosyne Lithic Apparition Dissolution Chrysoprase Hypnagogia Ouroboros " +
    "Insomnia Sfumato Incunabulum Caustic Rachis Rhizome Xylem Umbra Mnemic Silhouette Meridian Anomaly").split(" ");
  // Snapshot of Latin-script Google Fonts families. Load the chosen family,
  // not the complete library, and only after an explicit font request.
  const FONTS=("Abril Fatface|Alegreya|Alegreya Sans|Alfa Slab One|Amatic SC|Anonymous Pro|Anton|Archivo|Archivo Black|Arvo|Astloch|Barlow|Bebas Neue|Berkshire Swash|Bitter|Black Ops One|Bodoni Moda|Bowlby One SC|Bricolage Grotesque|Cabin|Cairo|Cantarell|Cardo|Chakra Petch|Chivo|Caveat|Cinzel|Cinzel Decorative|Cormorant Garamond|Cormorant Unicase|Creepster|Crimson Pro|DM Mono|DM Sans|DM Serif Display|Dancing Script|Dela Gothic One|Didact Gothic|DotGothic16|EB Garamond|Eczar|Exo 2|Fascinate|Figtree|Fira Code|Fira Sans|Fraunces|Fredericka the Great|Gloock|Gravitas One|Great Vibes|Grenze Gotisch|Hahmlet|Hanken Grotesk|IBM Plex Mono|IBM Plex Sans|IBM Plex Serif|IM Fell English|IM Fell English SC|Inconsolata|Instrument Serif|Inter|Italiana|Jost|Josefin Sans|Josefin Slab|Kanit|Karla|Khand|Koulen|Krona One|Libre Baskerville|Libre Bodoni|Libre Caslon Display|Lilita One|Limelight|Lobster|Lora|Manrope|Marcellus|Merriweather|Monoton|Montserrat|Nanum Myeongjo|Newsreader|Noto Sans|Noto Serif|Nunito|Old Standard TT|Orbitron|Oswald|Outfit|Pacifico|Passion One|Pathway Gothic One|Permanent Marker|Playfair Display|Playfair Display SC|Plus Jakarta Sans|Poiret One|Poppins|Prata|Press Start 2P|Prosto One|Quattrocento|Raleway|Righteous|Roboto|Roboto Mono|Roboto Slab|Rock Salt|Rubik|Russo One|Saira|Satisfy|Share Tech Mono|Silkscreen|Space Grotesk|Space Mono|Spectral|Spline Sans|Staatliches|Syne|Teko|Tinos|Titillium Web|Trirong|Ubuntu|Unbounded|Uncial Antiqua|Vollkorn|Work Sans|Yatra One|Yeseva One|Zilla Slab").split("|");
  const CHANNEL_IDS=["a","b","c","d"];
  const BLEND_MODES=[
    ["normal","Normal"],["multiply","Multiply"],["screen","Screen"],["overlay","Overlay"],
    ["difference","Difference"],["exclusion","Exclusion"],["darken","Darken"],["lighten","Lighten"],
    ["add","Add"],["subtract","Subtract"],["hard-light","Hard light"],["soft-light","Soft light"],
    ["mask","Luminance mask"],["displace","Displace layers below"]
  ];
  const CHANNEL_CONTROL_DEFS=[
    ["frequency","Spatial frequency",1,24,""],["distortion","Distortion",0,100,"%"],
    ["angle","Angle",0,360,"°"],["cycles","Cycles per loop",0,8,""],["opacity","Opacity",0,100,"%"]
  ];
  const TUNNEL_SOURCES=["tunnel","polygon-tunnel","spiral-tunnel","checker-tunnel"];
  // Definition order also determines the source-specific modulation menu.
  // [key, label, min, max, unit, step, default, applicable sources]
  const SOURCE_PARAMETER_DEFS=[
    ["triangleDepth","Recursion depth",0,7,"",1,5,["sierpinski"]],
    ["carpetDepth","Recursion depth",0,6,"",1,4,["carpet"]],
    ["iterations","Iterations",4,64,"",1,24,["mandelbrot","julia"]],
    ["power","Fractal power",2,5,"",1,2,["mandelbrot","julia"]],
    ["mandelX","Centre X",-2,1,"",.01,-.65,["mandelbrot"]],
    ["mandelY","Centre Y",-1.5,1.5,"",.01,0,["mandelbrot"]],
    ["juliaReal","Julia real (c)",-1.5,1.5,"",.001,-.745,["julia"]],
    ["juliaImag","Julia imaginary (c)",-1.5,1.5,"",.001,.14,["julia"]],
    ["noiseOctaves","Noise octaves",1,6,"",1,3,["noise"]],
    ["hexRings","Hexagon rings",1,12,"",1,5,["hexagonal"]],
    ["tileWidth","Arc thickness",1,20,"%",.5,4.5,["truchet"]],
    ["tileSeed","Pattern seed",0,99,"",1,0,["truchet"]],
    ["tunnelDepth","Tunnel depth",0.5,4,"",0.05,1.25,TUNNEL_SOURCES],
    ["tunnelAperture","Vanishing aperture",0.03,0.35,"",0.01,0.08,TUNNEL_SOURCES],
    ["tunnelTravel","Travel cycles",-4,4,"",1,1,TUNNEL_SOURCES],
    ["tunnelTwist","Tunnel twist",-2,2,"",0.05,0,["polygon-tunnel","spiral-tunnel","checker-tunnel"]],
    ["tunnelRibs","Ribs / arms",2,16,"",1,8,TUNNEL_SOURCES],
    ["tunnelSides","Polygon sides",3,12,"",1,6,["polygon-tunnel"]],
    ["tunnelRoundness","Polygon roundness",0,100,"%",1,0,["polygon-tunnel"]],
    ["tunnelX","Vanishing point X",-0.4,0.4,"",0.01,0,TUNNEL_SOURCES],
    ["tunnelY","Vanishing point Y",-0.4,0.4,"",0.01,0,TUNNEL_SOURCES]
  ];
  const SOURCE_PARAMETERS=Object.fromEntries(SOURCE_PARAMETER_DEFS.map(def=>[def[0],def]));
  const sourceParameterDefs=source=>SOURCE_PARAMETER_DEFS.filter(def=>def[7].includes(source));
  function sourceParameter(s,key){
    const [,,lo,hi,,step,initial]=SOURCE_PARAMETERS[key];
    const raw=Number.isFinite(s[key])?clamp(s[key],lo,hi):initial;
    return step===1?Math.round(raw):raw;
  }
  const COLOUR_COMPONENTS=[["hue","Hue",0,360,"°"],["saturation","Saturation",0,100,"%"],["lightness","Lightness",0,100,"%"]];
  const CHANNEL_TARGETS=Object.fromEntries(CHANNEL_IDS.flatMap(id=>[
    ...[...CHANNEL_CONTROL_DEFS,...SOURCE_PARAMETER_DEFS].map(([key,label,min,max])=>[id+"."+key,[id.toUpperCase()+" · "+label,min,max]]),
    ...["low","high"].flatMap(colour=>COLOUR_COMPONENTS.map(([key,label,min,max])=>
      [id+"."+colour+"."+key,[id.toUpperCase()+" · "+(colour==="low"?"Shadow":"Highlight")+" "+label.toLowerCase(),min,max]]))
  ]));
  const SOURCE_LABELS={interference:"Wave interference",stripes:"Sine stripes",radial:"Radial waves",spiral:"Spiral",grid:"Geometric grid",checker:"Checkerboard",noise:"Fractal noise",grain:"Grain",sierpinski:"Sierpiński triangle",carpet:"Sierpiński carpet",mandelbrot:"Mandelbrot",julia:"Julia set",hexagonal:"Hexagonal lattice",truchet:"Truchet tiles",tunnel:"Circular tunnel","polygon-tunnel":"Polygonal tunnel","spiral-tunnel":"Spiral tunnel","checker-tunnel":"Checker tunnel",solid:"Solid colour",text:"Typography",image:"Imported image"};
  const GLOBAL_TARGETS={
    "text.amount":["Text animation amount",0,100],
    "effects.displacement.amount":["Displacement amount",0,100],"effects.rgb.amount":["RGB split amount",0,100],"effects.rgb.feather":["RGB feather",0,5],
    "effects.dither.amount":["Dither amount",0,100],"effects.bitcrusher.bits":["Bitcrusher · Bit depth",1,8],"effects.bitcrusher.block":["Bitcrusher · Pixel size",1,32],"effects.feedback.amount":["Feedback amount",0,100],
    "effects.time.delay":["Time displacement · Delay",0,1000],"effects.time.decay":["Time displacement · Echo decay",0,100],
    "effects.colour.frequency":["Colour frequency",.25,16],"effects.colour.saturation":["Colour saturation",0,100],"effects.colour.angle":["Colour phase",0,360],"effects.ascii.cell":["ASCII · Cell size",6,32]
  };
  const TARGETS={...CHANNEL_TARGETS,...GLOBAL_TARGETS};
  function channelSections(state,id){
    const source=state[id].source,procedural=!["text","image","solid"].includes(source);
    const section=(label,defs,prefix)=>({label,targets:defs.map(([key,label,min,max,unit])=>({key:prefix+key,label,min,max,unit}))});
    const sections=[section("Source controls",CHANNEL_CONTROL_DEFS.filter(([key])=>key==="opacity"||procedural),id+".")];
    const specific=sourceParameterDefs(source);
    if(specific.length)sections.push(section("Source parameters",specific,id+"."));
    if(procedural||source==="image")sections.push(section(source==="image"?"Shadow / background colour":"Shadow colour",COLOUR_COMPONENTS,id+".low."));
    if(procedural||source==="solid")sections.push(section("Highlight colour",COLOUR_COMPONENTS,id+".high."));
    return sections;
  }
  function activeTargets(state){
    return {...Object.fromEntries(state.layerOrder.flatMap(id=>channelSections(state,id).flatMap(section=>
      section.targets.map(({key})=>[key,CHANNEL_TARGETS[key]])))),...GLOBAL_TARGETS};
  }
  const GLOBAL_GROUPS=[
    ["text","Text Animator",[["text.amount","Animation amount","%"]]],
    ["displacement","Displacement",[["effects.displacement.amount","Amount","%"]]],
    ["rgb","RGB separation",[["effects.rgb.amount","Split amount","%"],["effects.rgb.feather","Feather","%"]]],
    ["colour","Colour Frequency",[["effects.colour.frequency","Frequency",""],["effects.colour.saturation","Saturation","%"],["effects.colour.angle","Hue phase","°"]]],
    ["dither","Dithering",[["effects.dither.amount","Amount","%"]]],
    ["bitcrusher","Bitcrusher",[["effects.bitcrusher.bits","Bit depth"," bits"],["effects.bitcrusher.block","Pixel size"," px"]]],
    ["ascii","ASCII",[["effects.ascii.cell","Cell size"," px"]]],
    ["time","Time Displacement",[["effects.time.delay","Delay"," ms"],["effects.time.decay","Echo decay","%"]]],
    ["feedback","Visual feedback",[["effects.feedback.amount","Amount","%"]]]
  ];
  function targetGroups(state){
    const channels=state.layerOrder.map(id=>({id:"channel-"+id,category:"Channels",label:"Channel "+id.toUpperCase(),detail:SOURCE_LABELS[state[id].source]||"",sections:channelSections(state,id)}));
    const globals=GLOBAL_GROUPS.map(([id,label,defs])=>({id,category:id==="text"?"Text":"Effects",label,sections:[{label:"Controls",targets:defs.map(([key,label,unit])=>{
      const [,min,max]=GLOBAL_TARGETS[key];return {key,label,min,max,unit};
    })}]}));
    return [...channels,...globals.filter(g=>g.id==="text"),...state.order.map(id=>globals.find(g=>g.id===id)).filter(Boolean)];
  }
  function repairTargets(state){
    const targets=activeTargets(state),top=state.layerOrder[0];
    const fallback=(key,preferred)=>{
      const id=String(key).split(".")[0];
      if(state.layerOrder.includes(id)&&targets[id+".opacity"])return id+".opacity";
      return state.layerOrder.map(id=>id+"."+preferred).find(key=>targets[key])||top+".opacity";
    };
    if(!targets[state.mod.target])state.mod.target=fallback(state.mod.target,"distortion");
    if(!targets[state.xy.targetX])state.xy.targetX=fallback(state.xy.targetX,"frequency");
    if(!targets[state.xy.targetY])state.xy.targetY=fallback(state.xy.targetY,"opacity");
  }
  function channelDefaults(id){
    const common={...Object.fromEntries(SOURCE_PARAMETER_DEFS.map(def=>[def[0],def[6]])),visible:true,transparent:false,frequency:8,distortion:34,angle:18,cycles:1,opacity:100,blendMode:"normal",low:"#100D14",high:"#FAE5A4"};
    const source={
      a:{source:"interference",opacity:65,blendMode:"difference"},
      b:{source:"noise",frequency:6,distortion:42,angle:0,low:"#0C1220",high:"#ACA0D0"},
      c:{source:"radial",frequency:5,distortion:24,angle:0,opacity:50,blendMode:"screen",low:"#10291B",high:"#E7C15F"},
      d:{source:"spiral",frequency:4,distortion:20,angle:40,opacity:50,blendMode:"screen",low:"#191126",high:"#78C7D7"}
    };
    return {...common,...source[id]};
  }
  function addLayer(state){
    const id=CHANNEL_IDS.find(id=>!state.layerOrder.includes(id));
    if(!id)return null;
    state[id]=channelDefaults(id);state.layerOrder.unshift(id);return id;
  }
  function removeLayer(state,id){
    if(state.layerOrder.length<=1||!state.layerOrder.includes(id))return false;
    state.layerOrder=state.layerOrder.filter(layer=>layer!==id);repairTargets(state);return true;
  }
  const randomOther=(items,current,rng=Math.random)=>{
    const choices=items.filter(v=>v!==current);return choices[Math.min(choices.length-1,Math.floor(rng()*choices.length))]??current;
  };
  const randomColour=(rng=Math.random)=>"#"+Math.floor(clamp(rng(),0,.99999999)*0x1000000).toString(16).padStart(6,"0").toUpperCase();
  function relativeLuminance(hex){
    const channels=colour(hex).map(v=>{const c=v/255;return c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4);});
    return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
  }
  function contrastRatio(a,b){
    const x=relativeLuminance(a),y=relativeLuminance(b);
    return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
  }
  function randomContrastPair(previousText,previousBackground,rng=Math.random){
    const oldText=previousText.toUpperCase(),oldBackground=previousBackground.toUpperCase();
    const valid=(a,b)=>a!==oldText&&b!==oldBackground&&contrastRatio(a,b)>=4.5;
    // Sample freely in RGB space so both dark-on-light and light-on-dark
    // combinations are possible. Bound rejection sampling for every RNG.
    for(let i=0;i<64;i++){
      const text=randomColour(rng),background=randomColour(rng);
      if(valid(text,background))return {text,background};
    }
    const fallback=[["#F4E2A8","#101B35"],["#252343","#F5CEA1"],["#E2F8E4","#2E1640"],["#1F342D","#F9D3EC"]];
    const [text,background]=fallback.find(([a,b])=>valid(a,b));
    return {text,background};
  }
  function defaults(){
    return {
      ...Object.fromEntries(CHANNEL_IDS.map(id=>[id,channelDefaults(id)])),
      layerOrder:["a","b"],
      text:{word:"Chrysalis",font:"WF Schelter Antiqua",colour:"#F4D997",background:"#100D14",noFill:false,size:80,mode:"wave",scope:"character",amount:55,cycles:1,offset:18,tracking:0,enabled:true},
      effects:{displacement:{enabled:false,amount:35,mix:100,param:5},rgb:{enabled:false,amount:35,mix:100,param:0,sampling:"smooth",feather:.5,edge:"clamp"},
        colour:{enabled:false,map:"luminance",frequency:3,saturation:85,angle:0,cycles:1,mix:100},
        dither:{enabled:false,amount:50,mix:100,param:4},bitcrusher:{enabled:false,bits:4,block:4,mix:100},ascii:{enabled:false,cell:12,characters:"classic",mode:"mono",foreground:"#F4D997",background:"#000000",invert:false,mix:100},time:{enabled:false,delay:400,map:"horizontal",mix:100,echo:false,decay:65},feedback:{enabled:false,amount:65,mix:65,param:6}},
      order:["displacement","rgb","colour","dither","bitcrusher","ascii","time","feedback"],
      mod:{enabled:false,target:"a.distortion",shapeA:"sine",shapeB:"triangle",cyclesA:1,cyclesB:2,mix:0,depth:50},
      xy:{enabled:false,mode:"pad",x:.4,y:.5,targetX:"a.frequency",targetY:"a.distortion",motion:"trace",points:[],
        held:false,latched:false,graphPlaying:true,
        arp:{enabled:false,pattern:"ladder",direction:"up",axis:"x",cycles:2,steps:0,range:40,gate:80,startPhase:0}},
      output:{background:"black",colour:"#100D14",quality:90,gifThreshold:50},recordMode:"linked",duration:4,fps:24,resolution:"480x270"
    };
  }
  function get(obj,key){return key.split(".").reduce((value,k)=>value?.[k],obj);}
  function set(obj,key,value){const parts=key.split("."),last=parts.pop();parts.reduce((v,k)=>v[k],obj)[last]=value;}
  function wave(shape,phase){
    const t=mod(phase);
    return shape==="square"?(t<.5?1:-1):shape==="triangle"?1-4*Math.abs(t-.5):shape==="saw"?2*t-1:shape==="flat"?0:Math.sin(t*TAU);
  }
  // A visual arpeggio is an ordered, normalised XY pattern, not a melody.
  // Its clock is the same loop phase used by the renderer and offline GIFs.
  const ARP_PATTERNS={
    ladder:[[0,0],[1/3,1/3],[2/3,2/3],[1,1]],
    triad:[[0,0],[.5,.5],[1,1]],
    zigzag:[[0,.2],[1/3,.95],[2/3,.05],[1,.8]],
    corners:[[0,0],[1,0],[1,1],[0,1]],
    orbit:Array.from({length:8},(_,i)=>[.5+.5*Math.cos(i*TAU/8),.5+.5*Math.sin(i*TAU/8)]),
    scatter:[[.12,.75],[.82,.23],[.36,.92],[.95,.65],[.04,.15],[.64,.45],[.42,.05],[.78,.88]]
  };
  function arpPlan(arp){
    const pattern=ARP_PATTERNS[arp.pattern]||ARP_PATTERNS.ladder,count=pattern.length;
    const cycle=arp.direction==="updown"?Math.max(1,2*count-2):count;
    return {pattern,count,cycle,length:arp.steps>0?clamp(Math.round(arp.steps),1,16):cycle,cycles:clamp(Math.round(Number(arp.cycles)||1),1,16)};
  }
  function visualArp(base,arp,phase,origin=0){
    const plan=arpPlan(arp),{pattern,count,cycle,length,cycles}=plan;
    const raw=mod((phase-origin)*cycles)*length,nearest=Math.round(raw);
    const position=Math.abs(raw-nearest)<1e-9?nearest%length:raw,index=Math.floor(position);
    let i=index%cycle;
    if(arp.direction==="down")i=count-1-i;
    else if(arp.direction==="updown"&&i>=count)i=2*count-2-i;
    const gateOpen=position-index<clamp(arp.gate/100,.15,1),range=clamp(arp.range/100),[px,py]=pattern[i];
    const value=(anchor,p)=>clamp(anchor-range/2,0,1-range)+range*p;
    const x=gateOpen&&arp.axis!=="y"?value(base.x,px):base.x,y=gateOpen&&arp.axis!=="x"?value(base.y,py):base.y;
    return {x,y,step:index+1,total:length,gateOpen};
  }
  function xyPosition(xy,phase){
    const graph=xy.mode==="graph",active=!!xy.enabled&&(graph?!!xy.graphPlaying&&xy.points.length>0:!!(xy.held||xy.latched));
    const base=active&&graph?path.pathPosition(xy.points,phase,xy.motion)||xy:xy;
    const result={x:base.x,y:base.y,baseX:base.x,baseY:base.y,active,step:0,total:0,gateOpen:false};
    if(active&&xy.arp.enabled)Object.assign(result,visualArp(base,xy.arp,phase,graph?0:xy.arp.startPhase));
    return result;
  }
  // Channel colour components are virtual modulation targets: the base
  // swatch remains a hex string, and only the rendered copy is changed.
  // Accumulate both XY axes and the waveform in HSL before quantising.
  function colourTarget(key){return /^([abcd]\.(?:low|high))\.(hue|saturation|lightness)$/.exec(key);}
  function readTarget(s,key,swatches){
    const match=colourTarget(key);if(!match)return get(s,key);
    const [,path,component]=match;
    if(!swatches.has(path))swatches.set(path,hexToHsl(get(s,path)));
    return swatches.get(path)[component];
  }
  function writeTarget(s,key,value,swatches){
    const match=colourTarget(key);
    if(match){
      const [,path,component]=match;
      if(!swatches.has(path))swatches.set(path,hexToHsl(get(s,path)));
      swatches.get(path)[component]=value;
    }else {
      const channel=/^[abcd]\.([a-zA-Z]+)$/.exec(key),parameter=channel&&SOURCE_PARAMETERS[channel[1]];
      set(s,key,channel?.[1]==="cycles"||parameter?.[5]===1?Math.round(value):value);
    }
  }
  function hexToHsl(hex){
    const [r,g,b]=colour(hex).map(v=>v/255),hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo,l=(hi+lo)/2;
    let h=0,s=0;
    if(d){
      s=d/(1-Math.abs(2*l-1));
      h=hi===r?(g-b)/d:hi===g?2+(b-r)/d:4+(r-g)/d;
    }
    return {hue:mod(h*60,360),saturation:s*100,lightness:l*100};
  }
  function hslToHex({hue,saturation,lightness}){
    const h=mod(hue,360)/60,s=clamp(saturation/100),l=clamp(lightness/100),c=(1-Math.abs(2*l-1))*s,
      x=c*(1-Math.abs(h%2-1)),m=l-c/2;
    const rgb=h<1?[c,x,0]:h<2?[x,c,0]:h<3?[0,c,x]:h<4?[0,x,c]:h<5?[x,0,c]:[c,0,x];
    return "#"+rgb.map(v=>Math.round(clamp(v+m)*255).toString(16).padStart(2,"0")).join("").toUpperCase();
  }
  function parameters(state,phase){
    const s=JSON.parse(JSON.stringify(state)),xy=s.xy,m=s.mod,targets=activeTargets(s),swatches=new Map();
    const p=xyPosition(xy,phase);
    if(p.active)for(const [key,v] of [[xy.targetX,p.x],[xy.targetY,p.y]]){
      const range=targets[key];if(range)writeTarget(s,key,range[1]+clamp(v)*(range[2]-range[1]),swatches);
    }
    if(m.enabled&&targets[m.target]){
      const [,lo,hi]=targets[m.target],v=wave(m.shapeA,phase*m.cyclesA)*(1-m.mix/100)+wave(m.shapeB,phase*m.cyclesB)*m.mix/100;
      writeTarget(s,m.target,clamp(readTarget(s,m.target,swatches)+v*(m.depth/100)*(hi-lo)*.5,lo,hi),swatches);
    }
    for(const [key,value] of swatches)set(s,key,hslToHex(value));
    return s;
  }
  function colour(hex){const n=Number.parseInt(hex.slice(1),16);return [(n>>16)&255,(n>>8)&255,n&255];}
  function hash(x,y,seed=0){
    let n=Math.imul(x,374761393)+Math.imul(y,668265263)+Math.imul(seed,1442695041)|0;
    n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;
  }
  function noise(x,y,seed=0){
    const ix=Math.floor(x),iy=Math.floor(y),a=x-ix,b=y-iy,u=a*a*(3-2*a),v=b*b*(3-2*b);
    return (hash(ix,iy,seed)*(1-u)+hash(ix+1,iy,seed)*u)*(1-v)+(hash(ix,iy+1,seed)*(1-u)+hash(ix+1,iy+1,seed)*u)*v;
  }
  // Treat time as a periodic seed dimension. Interpolate neighbouring
  // seed fields with a smoothstep rather than translating or rerolling the
  // image; zero amount reproduces the exact original unseeded field.
  function evolvingSample(sample,x,y,amount,seedA,seedB,mix){
    const base=sample(x,y,0);if(!amount)return base;
    const first=seedA?sample(x,y,seedA):base;
    const next=mix?(seedB?sample(x,y,seedB):base):first;
    return base*(1-amount)+(first*(1-mix)+next*mix)*amount;
  }
  // Recursive geometry is evaluated directly in each source's coordinate
  // space. Animation offsets are periodic, so export needs no random seed.
  const fract=v=>v-Math.floor(v);
  function sierpinski(u,v,levels){
    let a=1-v,b=u-a*.5,c=v-b;
    if(Math.min(a,b,c)<0)return 0;
    for(let depth=0;depth<levels;depth++){
      if(a>=.5){a=2*a-1;b*=2;c*=2;}
      else if(b>=.5){a*=2;b=2*b-1;c*=2;}
      else if(c>=.5){a*=2;b*=2;c=2*c-1;}
      else return 0;
    }
    return 1;
  }
  function carpet(u,v,levels){
    for(let depth=0;depth<levels;depth++){
      u*=3;v*=3;
      if(Math.floor(u)===1&&Math.floor(v)===1)return 0;
      u=fract(u);v=fract(v);
    }
    return 1;
  }
  // C is the actual complex-plane coefficient; changing the integer power
  // changes the topology, not just the zoom or the coordinate distortion.
  function escapeFractal(zx,zy,cx,cy,limit,power,invLogPower,bailout=4){
    let i=0,r2=zx*zx+zy*zy;
    while(i<limit&&r2<=bailout){
      let re=zx*zx-zy*zy,im=2*zx*zy;
      for(let n=2;n<power;n++){const next=re*zx-im*zy;im=re*zy+im*zx;re=next;}
      zx=re+cx;zy=im+cy;r2=zx*zx+zy*zy;i++;
    }
    if(i===limit&&r2<=bailout)return 1;
    const smooth=i+1-Math.log2(Math.log2(Math.sqrt(Math.max(4,r2))))*invLogPower;
    return clamp(Math.sqrt(Math.max(0,smooth)/limit));
  }
  function hexLattice(x,y,rings,phase=0){
    const h=Math.sqrt(3),ax=fract(x)-.5,ay=(fract(y/h)-.5)*h,bx=fract(x-.5)-.5,by=(fract(y/h-.5)-.5)*h;
    const near=ax*ax+ay*ay<bx*bx+by*by,u=near?ax:bx,v=near?ay:by,
      radius=Math.max(Math.abs(u),Math.abs(u)*.5+Math.abs(v)*.8660254);
    // Nested concentric hexagons rather than a rectangular grid.
    return .5+.5*Math.cos(radius*TAU*rings+phase);
  }
  function truchet(x,y,width,seed){
    const ix=Math.floor(x),iy=Math.floor(y),u=fract(x),v=fract(y);
    const flip=hash(ix+seed*7919,iy-seed*3571)<.5,px=flip?1-u:u;
    const r=Math.min(Math.abs(Math.hypot(px,v)-.5),Math.abs(Math.hypot(1-px,1-v)-.5));
    return 1-clamp((r-width/100)*22);
  }
  // Perspective projection onto a tubular wall. The bounded logarithmic
  // distance gives diminishing rings towards the vanishing point, without
  // the singularity and high-frequency aliasing of 1/r at the centre.
  // A signed integer travel count makes both directions loop seamlessly.
  function tunnelPixel(x,y,source,f,dist,travel,depth,aperture,twist,ribs,sides,roundness){
    const radius=Math.hypot(x,y),angle=Math.atan2(y,x),round=clamp(roundness/100);
    const geometric=source==="tunnel"||source==="polygon-tunnel";
    let a=angle,r=radius,facet=1;
    if(geometric){
      // A cylinder has transverse rings only. Polygon seams and optional
      // twisting follow the actual sides, never an unrelated angular arm count.
      r*=1+dist*.15*Math.sin(radius*7);
      if(source==="polygon-tunnel"){
        const sector=TAU/sides,initialZ=Math.log2(1+.65/(r+aperture*.65));
        a+=twist*initialZ*.38+dist*.12*Math.sin(angle*sides+radius*4);
        const face=Math.floor((a+sector/2)/sector),local=a-face*sector;
        const correction=Math.cos(local)/Math.cos(sector/2);
        r*=1+(correction-1)*(1-round);
        const edge=Math.pow(clamp(Math.abs(local)/(sector/2)),12),
          panel=.68+.24*(.5+.5*Math.cos(face*sector+.8))+.08*edge;
        facet=round+(1-round)*panel;
      }
    }else{
      a+=dist*.45*Math.sin(angle*3+radius*4);
      r*=1+dist*.17*Math.cos(a*3);
    }
    const z=Math.log2(1+.65/(r+aperture*.65)),
      axial=z*f*depth/4+travel,around=(a/TAU+twist*z*.33)*ribs,
      ring=.5+.5*Math.cos(axial*TAU);
    // The shadow/vanishing aperture tapers the innermost fine detail.
    const edge=clamp((r-aperture*.38)/(.11+aperture*.6)),fade=edge*edge*(3-2*edge);
    let shade;
    if(geometric){
      const rib=.5+.5*Math.cos(axial*TAU*ribs);
      shade=(.12+.88*ring*ring)*(.76+.24*rib)*facet;
    }else if(source==="checker-tunnel"){
      shade=.5+.5*Math.tanh(3.4*Math.cos(axial*TAU)*Math.cos(around*TAU));
    }else{
      const helix=.5+.5*Math.cos((around-axial)*TAU);
      shade=(.08+.92*helix*helix)*(.4+.6*ring);
    }
    return clamp(shade*fade);
  }
  const NOISE_BANDS=[[1,0,0,.64],[2.1,19,0,.25],[4.3,0,13,.11],[8.7,37,0,.05],[17.5,0,31,.025],[35.1,73,0,.0125]];
  function procedural(out,w,h,s,phase){
    const theta=s.angle*Math.PI/180,co=Math.cos(theta),si=Math.sin(theta),t=mod(phase)*TAU*s.cycles,
      ct=Math.cos(t),st=Math.sin(t),f=s.frequency,dist=s.distortion/100,low=colour(s.low),high=colour(s.high),aspect=w/h,
      // Resolve and clamp controls once per frame, not once per pixel.
      triangleDepth=sourceParameter(s,"triangleDepth"),carpetDepth=sourceParameter(s,"carpetDepth"),
      limit=sourceParameter(s,"iterations"),power=sourceParameter(s,"power"),invLogPower=1/Math.log2(power),
      animate=s.cycles!==0,shiftX=animate?ct*.12:0,shiftY=animate?st*.12:0,
      mandelX=sourceParameter(s,"mandelX")+shiftX,mandelY=sourceParameter(s,"mandelY")+shiftY,
      juliaReal=sourceParameter(s,"juliaReal")+shiftX,juliaImag=sourceParameter(s,"juliaImag")+shiftY,juliaBailout=Math.max(4,juliaReal*juliaReal+juliaImag*juliaImag),
      octaves=sourceParameter(s,"noiseOctaves"),noiseWeight=NOISE_BANDS.slice(0,octaves).reduce((sum,b)=>sum+b[3],0),
      rings=sourceParameter(s,"hexRings"),tileWidth=sourceParameter(s,"tileWidth"),tileSeed=sourceParameter(s,"tileSeed"),
      // Optional Synaesthetic-only motion state leaves Optical's existing
      // deterministic loop renderer unchanged when absent.
      motion=clamp(Number.isFinite(s.intrinsicMotion?.amount)?s.intrinsicMotion.amount:0),
      motionPhase=mod(Number.isFinite(s.intrinsicMotion?.phase)?s.intrinsicMotion.phase:0),
      motionTheta=motionPhase*TAU,seedPosition=motionPhase*4,seedA=Math.floor(seedPosition),seedB=(seedA+1)%4,seedFraction=seedPosition-seedA,seedMix=seedFraction*seedFraction*(3-2*seedFraction),
      motionSin=Math.sin(motionTheta),motionCos=Math.cos(motionTheta),
      evolve=motion*(1-motionCos)*.5,wavePhase=motion*TAU*motionSin,
      mandelSeedX=motion*(.32+.9*motionCos),mandelSeedY=motion*.9*motionSin,
      triLevel=clamp(triangleDepth+motion*3.5*motionSin,0,7),carpetLevel=clamp(carpetDepth+motion*3.5*motionSin,0,6),
      triLow=Math.floor(triLevel),triMix=triLevel-triLow,carpetLow=Math.floor(carpetLevel),carpetMix=carpetLevel-carpetLow,
      animatedRings=clamp(rings+motion*2*motionCos,1,12),
      animatedWidth=clamp(tileWidth*(1+.6*motion*motionSin),1,20),
      isTunnel=TUNNEL_SOURCES.includes(s.source),
      travel=Number.isFinite(s.tunnelPhase)?mod(s.tunnelPhase):sourceParameter(s,"tunnelTravel")*t/TAU*(Number.isFinite(s.tunnelSpeed)?clamp(s.tunnelSpeed,0,12):1),tunnelDepth=sourceParameter(s,"tunnelDepth"),
      aperture=sourceParameter(s,"tunnelAperture"),twist=sourceParameter(s,"tunnelTwist"),
      ribs=sourceParameter(s,"tunnelRibs"),sides=sourceParameter(s,"tunnelSides"),roundness=sourceParameter(s,"tunnelRoundness"),
      centreX=sourceParameter(s,"tunnelX"),centreY=sourceParameter(s,"tunnelY");
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const u=(x/w-.5)*aspect,v=y/h-.5,px=(u*co-v*si)*f,py=(u*si+v*co)*f;
      let k;
      if(isTunnel){
        const x0=u-centreX,y0=v-centreY;
        k=tunnelPixel(x0*co-y0*si,x0*si+y0*co,s.source,f,dist,travel,tunnelDepth,aperture,twist,ribs,sides,roundness);
      }else{
      const a=px+Math.sin(py*1.7+t)*dist*1.7,b=py+Math.sin(px*1.5-t)*dist*1.7;
      switch(s.source){
        case "radial":k=.5+.5*Math.sin(Math.hypot(a,b)*TAU+t+wavePhase);break;
        case "spiral":k=.5+.5*Math.sin(Math.hypot(a,b)*TAU+Math.atan2(b,a)*3+t+wavePhase);break;
        case "grid":k=(.5+.5*Math.cos(a*TAU+t+wavePhase))*(.5+.5*Math.cos(b*TAU-t-wavePhase));break;
        case "checker":
          k=motion>0?.5-.5*Math.tanh((12-9*motion)*Math.sin(Math.PI*(a+ct*.5)+wavePhase*.5)*Math.sin(Math.PI*(b+st*.5)-wavePhase*.5)):(Math.floor(a+ct*.5)+Math.floor(b+st*.5))&1;break;
        case "noise":{
          const nx=a+ct*1.7,ny=b+st*1.7;k=0;
          for(let o=0;o<octaves;o++){
            const [scale,ox,oy,weight]=NOISE_BANDS[o],x1=nx*scale+ox,y1=ny*scale+oy;
            k+=weight*evolvingSample(noise,x1,y1,motion,seedA,seedB,seedMix);
          }
          k/=noiseWeight;break;
        }
        case "grain":{
          const gx=Math.floor(a*17+ct*11),gy=Math.floor(b*17+st*11);
          k=evolvingSample(hash,gx,gy,motion,seedA,seedB,seedMix);break;
        }
        case "stripes":k=.5+.5*Math.sin(a*TAU+t+wavePhase);break;
        case "sierpinski":{
          const u1=fract(a*.26+ct*.14),v1=fract(b*.26+st*.14),base=sierpinski(u1,v1,triLow);
          k=triMix&&base?base*(1-triMix)+sierpinski(u1,v1,triLow+1)*triMix:base;break;
        }
        case "carpet":{
          const u1=fract(a*.24+ct*.14),v1=fract(b*.24+st*.14),base=carpet(u1,v1,carpetLow);
          k=carpetMix&&base?base*(1-carpetMix)+carpet(u1,v1,carpetLow+1)*carpetMix:base;break;
        }
        case "mandelbrot":{
          const zoom=.65+f/6,x0=px/f*3.1/zoom+mandelX+Math.sin(b*.6+t)*dist*.12,
            y0=py/f*3.1/zoom+mandelY+Math.sin(a*.6-t)*dist*.12;
          k=escapeFractal(mandelSeedX,mandelSeedY,x0,y0,limit,power,invLogPower);break;
        }
        case "julia":{
          const zoom=.7+f/10,zx=px/f*3.25/zoom+Math.sin(b*.6+t)*dist*.16,
            zy=py/f*3.25/zoom+Math.sin(a*.6-t)*dist*.16;
          k=escapeFractal(zx,zy,juliaReal,juliaImag,limit,power,invLogPower,juliaBailout);break;
        }
        case "hexagonal":k=hexLattice(a+ct*.25,b+st*.25,animatedRings,wavePhase);break;
        case "truchet":{
          const tx=a*.7+ct*.25,ty=b*.7+st*.25,base=truchet(tx,ty,animatedWidth,tileSeed);
          k=evolve?base*(1-evolve)+truchet(tx,ty,animatedWidth,tileSeed+1)*evolve:base;break;
        }
        case "solid":k=1;break;
        case "interference":default:k=.5+.25*(Math.sin(a*TAU+t+wavePhase)+Math.sin(b*TAU-t-wavePhase));break;
      }
      }
      out[i]=low[0]+(high[0]-low[0])*k;out[i+1]=low[1]+(high[1]-low[1])*k;out[i+2]=low[2]+(high[2]-low[2])*k;out[i+3]=255;
    }
    return out;
  }
  function imageFit(ctx,image,w,h,background,transparent=false){
    ctx.clearRect(0,0,w,h);
    if(!transparent){ctx.fillStyle=background;ctx.fillRect(0,0,w,h);}
    if(!image)return;
    const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
    if(!iw||!ih)return;
    const scale=Math.min(w/iw,h/ih),dw=iw*scale,dh=ih*scale;ctx.drawImage(image,(w-dw)/2,(h-dh)/2,dw,dh);
  }
  function fontString(s,size){return size+'px "'+s.font.replace(/["\\]/g,"")+'", Georgia, serif';}
  function paintText(ctx,w,h,s,phase,animated=true,transparent=false){
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
    if(!transparent&&!s.noFill){ctx.fillStyle=s.background;ctx.fillRect(0,0,w,h);}
    const lines=String(s.word).slice(0,160).split(/\n/).slice(0,5),enabled=animated&&s.enabled,scope=animated?s.scope:"line",trackingControl=animated?s.tracking:0;
    let size=Math.min(h*.48,w*.29)*s.size/100;
    ctx.font=fontString(s,size);const longest=Math.max(1,...lines.map(line=>ctx.measureText(line).width));
    const maxChars=Math.max(1,...lines.map(line=>Array.from(line).length)),tracking=trackingControl/100*size*.55;
    size*=Math.min(1,w*.84/(longest+maxChars*Math.abs(tracking)),h*.68/(size*lines.length*1.18));
    ctx.font=fontString(s,size);ctx.textBaseline="middle";ctx.textAlign="center";
    const groups=[];
    if(scope==="whole")groups.push({text:lines.join("\n"),x:w/2,y:h/2,index:0});
    else lines.forEach((line,row)=>{
      const units=scope==="line"?[line]:scope==="word"?line.split(/(\s+)/):Array.from(line);
      const gap=trackingControl/100*size*.55, widths=units.map(v=>ctx.measureText(v).width),total=widths.reduce((a,b)=>a+b,0)+Math.max(0,units.length-1)*gap;
      let x=(w-total)/2;
      units.forEach((text,i)=>{groups.push({text,x:x+widths[i]/2,y:h/2+(row-(lines.length-1)/2)*size*1.18,index:groups.length});x+=widths[i]+gap;});
    });
    const amp=enabled?s.amount/100:0,p=mod(phase)*TAU*s.cycles;
    groups.forEach(g=>{
      let x=g.x,y=g.y,scale=1,sx=1,sy=1,shear=0,angle=0,alpha=1,fill=s.colour,value=g.text;
      const q=p-g.index*s.offset/100*TAU,v=Math.sin(q);
      if(enabled&&amp>0)switch(s.mode){
        case "wave":y+=v*amp*h*.17;break;
        case "rotate":angle=v*amp*Math.PI;break;
        case "scale":scale=Math.max(.06,1+v*amp*.85);break;
        case "tracking":x+=(g.x-w/2)*v*amp*.75;break;
        case "scatter":x+=Math.cos(q+g.index)*amp*w*.11;y+=v*amp*h*.18;break;
        case "flicker":alpha=1-amp*(.5+.5*v);break;
        case "typewriter":alpha=g.index<=(.5-.5*Math.cos(p))*groups.length?1:1-amp;break;
        case "scramble":if(.5+.5*v<amp*.4)value=Array.from(value).map((c,i)=>/\s/.test(c)?c:"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[Math.floor(hash(g.index*31+i,Math.floor(mod(phase)*s.cycles*24))*36)%36]).join("");break;
        case "orbit":x+=Math.cos(q)*amp*w*.1;y+=Math.sin(q)*amp*h*.19;angle=v*amp*.5;break;
        case "stretch":sx=1+v*amp*.85;sy=1-v*amp*.55;break;
        case "shear":shear=v*amp*.9;break;
        case "flip":sx=1-amp+amp*Math.cos(q);if(Math.abs(sx)<.025)sx=sx<0?-.025:.025;break;
        case "bend":{const bend=(g.x-w/2)/w*TAU+p; y+=Math.sin(bend)*amp*h*.28;angle=Math.atan(Math.cos(bend)*amp*h/w*1.76);break;}
        case "pendulum":{angle=v*amp*.85;x+=Math.sin(angle)*size*.6;y+=(1-Math.cos(angle))*size*.6;break;}
        case "radial":case "spiral":{
          const step=g.index/Math.max(1,groups.length),theta=step*TAU+p,
            radius=Math.min(w,h)*(.29+(s.mode==="spiral"?(step-.5)*.28:0));
          x+=(w/2+Math.cos(theta)*radius-g.x)*amp;y+=(h/2+Math.sin(theta)*radius-g.y)*amp;angle=Math.sin(theta)*amp*Math.PI*.75;break;
        }
        case "glyphshuffle":{
          if(groups.length>1){const offset=Math.floor((.5+.5*Math.sin(p))*amp*(groups.length-1)+.5);value=groups[(g.index+offset)%groups.length].text;}break;
        }
        case "colour":{const rgb=colour(s.colour),cycle=[0,1,2].map(i=>Math.round(155+100*Math.cos(q-i*TAU/3)));fill="rgb("+rgb.map((c,i)=>Math.round(c+(cycle[i]-c)*amp)).join(",")+")";break;}
      }
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale*sx,scale*sy);if(shear)ctx.transform(1,0,shear,1,0,0);ctx.globalAlpha=alpha;ctx.fillStyle=fill;
      const rows=value.split("\n"),lineY=i=>(i-(rows.length-1)/2)*size*1.18,
        draw=(dx,dy)=>rows.forEach((row,i)=>ctx.fillText(row,dx,dy+lineY(i)));
      if(enabled&&amp>0){
        if(s.mode==="extrusion")for(let i=8;i>0;i--){ctx.globalAlpha=amp*.18;draw(i*size*.055*Math.cos(q),i*size*.055*Math.sin(q));}
        if(s.mode==="tunnel")for(let i=7;i>0;i--){
          ctx.save();const z=Math.pow(.83,i)*(.9+.1*Math.cos(q+i*.5));ctx.scale(z,z);
          ctx.globalAlpha=amp*(1-i/9)*.45;draw(i*size*.16*Math.sin(q),i*size*.1*Math.cos(q));ctx.restore();
        }
        if(s.mode==="outline"){
          const wet=amp*(.5+.5*v);ctx.strokeStyle=fill;ctx.lineWidth=Math.max(.5,size*.045*amp);
          ctx.globalAlpha=alpha*(1-wet);draw(0,0);ctx.globalAlpha=alpha*wet;rows.forEach((row,i)=>ctx.strokeText(row,0,lineY(i)));ctx.restore();return;
        }
        if(["slice","dissolve","scan"].includes(s.mode)){
          const width=Math.max(size,...rows.map(row=>ctx.measureText(row).width))+size*.45,
            height=size*(rows.length*1.18+.35),left=-width/2,top=-height/2;
          if(s.mode==="slice"){
            const n=8,strip=height/n;
            for(let i=0;i<n;i++){ctx.save();ctx.beginPath();ctx.rect(-width,top+i*strip,width*2,strip+.25);ctx.clip();
              ctx.globalAlpha=alpha;draw(Math.sin(q+i*.85)*size*amp*.45,0);ctx.restore();}
          }else{
            ctx.beginPath();
            if(s.mode==="scan"){
              const reveal=1-amp*(.5+.5*v);ctx.rect(left,top,width*reveal,height);
            }else{
              const nx=12,ny=8,threshold=amp*(.5+.5*v);
              for(let iy=0;iy<ny;iy++)for(let ix=0;ix<nx;ix++)if(hash(ix+g.index*19,iy)>=threshold)
                ctx.rect(left+ix*width/nx,top+iy*height/ny,width/nx+.1,height/ny+.1);
            }
            ctx.clip();ctx.globalAlpha=alpha;draw(0,0);
          }
          ctx.restore();return;
        }
      }
      ctx.globalAlpha=alpha;draw(0,0);ctx.restore();
    });
    ctx.restore();
  }
  function luminance(data,i){return .2126*data[i]+.7152*data[i+1]+.0722*data[i+2];}
  function sample(w,h,x,y,wrap=true){return ((wrap?mod(Math.round(y),h):clamp(Math.round(y),0,h-1))*w+(wrap?mod(Math.round(x),w):clamp(Math.round(x),0,w-1)))*4;}
  function blendValue(back,front,mode,light,displaced){
    switch(mode){
      case "multiply":return back*front/255;
      case "screen":return 255-(255-back)*(255-front)/255;
      case "overlay":return back<127.5?2*back*front/255:255-2*(255-back)*(255-front)/255;
      case "hard-light":return front<127.5?2*back*front/255:255-2*(255-back)*(255-front)/255;
      case "soft-light":{
        const b=back/255,f=front/255,d=b<=.25?((16*b-12)*b+4)*b:Math.sqrt(b);
        return 255*(f<=.5?b-(1-2*f)*b*(1-b):b+(2*f-1)*(d-b));
      }
      case "difference":return Math.abs(back-front);
      case "exclusion":return back+front-2*back*front/255;
      case "darken":return Math.min(back,front);
      case "lighten":return Math.max(back,front);
      case "add":return Math.min(255,back+front);
      case "subtract":return Math.max(0,back-front);
      case "mask":return back*light/255;
      case "displace":return displaced;
      default:return front;
    }
  }
  // Composite an upper layer over the accumulated lower layers. RGB is
  // stored unassociated with alpha so a transparent backdrop never makes
  // a bottom layer disappear merely because of its blend mode.
  function composite(a,b,out,w,h,mode,opacity){
    const m=clamp(opacity/100);
    if(!m){out.set(a);return;}
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const sourceAlpha=b[i+3]/255*m,backAlpha=a[i+3]/255;
      if(!sourceAlpha){out[i]=a[i];out[i+1]=a[i+1];out[i+2]=a[i+2];out[i+3]=a[i+3];continue;}
      if(!backAlpha){out[i]=b[i];out[i+1]=b[i+1];out[i+2]=b[i+2];out[i+3]=sourceAlpha*255;continue;}
      const light=mode==="mask"||mode==="displace"?luminance(b,i):0;
      let j=i;
      if(mode==="displace"){const offset=(light/255-.5)*m;j=sample(w,h,x+offset*w*.28,y+offset*h*.28);}
      const alpha=sourceAlpha+backAlpha*(1-sourceAlpha);
      for(let c=0;c<3;c++){
        const back=a[i+c],front=b[i+c],wet=blendValue(back,front,mode,light,a[j+c]);
        // Full-opacity backdrops are the common, fast path.
        out[i+c]=backAlpha===1?back+(wet-back)*sourceAlpha:
          (sourceAlpha*((1-backAlpha)*front+backAlpha*wet)+(1-sourceAlpha)*backAlpha*back)/alpha;
      }
      out[i+3]=alpha*255;
    }
  }
  function flattenBackground(data,background="#000000"){
    const rgb=colour(background);
    for(let i=0;i<data.length;i+=4)if(data[i+3]!==255){
      const alpha=data[i+3]/255;for(let c=0;c<3;c++)data[i+c]=data[i+c]*alpha+rgb[c]*(1-alpha);data[i+3]=255;
    }
  }
  // Straight-alpha input and output, premultiplied wet/dry interpolation.
  function mixPixel(src,out,i,r,g,b,alpha,m){
    const dryA=src[i+3]*(1-m),wetA=alpha*m,total=dryA+wetA;
    out[i+3]=total;
    out[i]=total?(src[i]*dryA+r*wetA)/total:0;
    out[i+1]=total?(src[i+1]*dryA+g*wetA)/total:0;
    out[i+2]=total?(src[i+2]*dryA+b*wetA)/total:0;
  }
  // Constant-translation sampling maps are computed once per axis, rather
  // than rounding every pixel. Clamp avoids a discontinuity at the canvas
  // edge; wrap retains the original tileable, glitch-like behaviour.
  function edgeIndex(i,size,wrap){return wrap?mod(i,size):clamp(i,0,size-1);}
  function shiftMap(size,shift,stride,smooth,wrap){
    const offset=smooth?Math.floor(shift):Math.round(shift),fraction=smooth?shift-offset:0;
    const lo=new Int32Array(size),hi=new Int32Array(size);
    for(let i=0;i<size;i++){
      lo[i]=edgeIndex(i+offset,size,wrap)*stride;
      hi[i]=edgeIndex(i+offset+1,size,wrap)*stride;
    }
    return {lo,hi,fraction};
  }
  // Fractional running box filter over packed R/B pairs. Two passes along
  // each axis make a smooth tent-shaped feather with bounded work even
  // for large radii. Fractional end weights prevent abrupt radius changes.
  function boxFeather(input,out,w,h,radius,vertical,wrap){
    const r=Math.floor(radius),f=radius-r,weight=1/(2*r+1+2*f);
    if(vertical){
      // Visit complete rows contiguously, keeping a running sum per column.
      // This avoids cache-unfriendly column strides at larger resolutions.
      const width=w*2,sums=new Float64Array(width);
      for(let k=-r;k<=r;k++){
        const row=edgeIndex(k,h,wrap)*width;
        for(let x=0;x<width;x++)sums[x]+=input[row+x];
      }
      for(let y=0;y<h;y++){
        const l=edgeIndex(y-r-1,h,wrap)*width,q=edgeIndex(y+r+1,h,wrap)*width,
          remove=edgeIndex(y-r,h,wrap)*width,p=y*width;
        for(let x=0;x<width;x++){
          out[p+x]=(sums[x]+f*(input[l+x]+input[q+x]))*weight;
          sums[x]+=input[q+x]-input[remove+x];
        }
      }
      return;
    }
    const left=new Int32Array(w),right=new Int32Array(w),remove=new Int32Array(w);
    for(let i=0;i<w;i++){
      left[i]=edgeIndex(i-r-1,w,wrap)*2;
      right[i]=edgeIndex(i+r+1,w,wrap)*2;
      remove[i]=edgeIndex(i-r,w,wrap)*2;
    }
    for(let y=0;y<h;y++){
      const start=y*w*2;let red=0,blue=0;
      for(let k=-r;k<=r;k++){const j=start+edgeIndex(k,w,wrap)*2;red+=input[j];blue+=input[j+1];}
      for(let i=0;i<w;i++){
        const l=start+left[i],q=start+right[i],p=start+i*2;
        out[p]=(red+f*(input[l]+input[q]))*weight;
        out[p+1]=(blue+f*(input[l+1]+input[q+1]))*weight;
        const b=start+remove[i];red+=input[q]-input[b];blue+=input[q+1]-input[b+1];
      }
    }
  }
  function rgbSeparation(src,out,w,h,s,co,si,scratch){
    const d=s.amount/100*Math.min(w,h)*.16,m=s.mix/100,smooth=s.sampling!=="pixel",wrap=s.edge==="wrap";
    const radius=clamp(Number(s.feather)||0,0,5)*Math.min(w,h)/200;
    let data=src,stride=4;
    if(radius>0){
      // Only the separated chromatic planes are softened. Green stays at
      // its original resolution and the dry signal is never filtered.
      const size=w*h*2,buf=scratch||{};
      if(buf.a?.length!==size){buf.a=new Float32Array(size);buf.b=new Float32Array(size);}
      const {a,b}=buf;
      for(let i=0,j=0;i<src.length;i+=4,j+=2){a[j]=src[i];a[j+1]=src[i+2];}
      boxFeather(a,b,w,h,radius,false,wrap);boxFeather(b,a,w,h,radius,false,wrap);
      boxFeather(a,b,w,h,radius,true,wrap);boxFeather(b,a,w,h,radius,true,wrap);
      data=a;stride=2;
    }
    out.set(src);
    for(const c of [0,2]){
      const sign=c===0?1:-1,channel=stride===2?c/2:c;
      const x=shiftMap(w,sign*d*co,stride,smooth,wrap),y=shiftMap(h,sign*d*si,w*stride,smooth,wrap);
      const fx=x.fraction,fy=y.fraction;
      for(let row=0,i=c;row<h;row++){
        const top=y.lo[row]+channel,bottom=y.hi[row]+channel;
        for(let col=0;col<w;col++,i+=4){
          const l=x.lo[col],r=x.hi[col];
          let wet=data[top+l];
          if(fx)wet+=(data[top+r]-wet)*fx;
          if(fy){
            let lower=data[bottom+l];if(fx)lower+=(data[bottom+r]-lower)*fx;
            wet+=(lower-wet)*fy;
          }
          out[i]=src[i]+(wet-src[i])*m;
        }
      }
    }
  }
  function rgbWithAlpha(src,out,w,h,s,co,si,scratch={}){
    const n=src.length;if(scratch.alphaInput?.length!==n){
      for(const key of ["alphaInput","premul","alphaOut","colourOut"])scratch[key]=new Uint8ClampedArray(n);
    }
    const {alphaInput,premul,alphaOut,colourOut}=scratch,wet={...s,mix:100},m=s.mix/100;
    for(let i=0;i<n;i+=4){const a=src[i+3];for(let c=0;c<3;c++){alphaInput[i+c]=a;premul[i+c]=src[i+c]*a/255;}alphaInput[i+3]=premul[i+3]=255;}
    rgbSeparation(premul,colourOut,w,h,wet,co,si,scratch);rgbSeparation(alphaInput,alphaOut,w,h,wet,co,si,scratch);
    for(let i=0;i<n;i+=4){
      const a=Math.max(alphaOut[i],alphaOut[i+1],alphaOut[i+2]),factor=a?255/a:0;
      mixPixel(src,out,i,colourOut[i]*factor,colourOut[i+1]*factor,colourOut[i+2]*factor,a,m);
    }
  }
  // Spatial sample-and-hold plus quantisation of each colour component.
  // Bits=8 and block=1 are transparent, and wet=0 is always exact bypass.
  function bitcrusher(src,out,w,h,s,alphaAware=false){
    const m=clamp(s.mix/100),bits=clamp(Math.round(Number(s.bits)||8),1,8),block=clamp(Math.round(Number(s.block)||1),1,32);
    if(!m||(bits===8&&block===1)){out.set(src);return;}
    const levels=(1<<bits)-1,quantise=v=>Math.round(v*levels/255)*255/levels;
    for(let y=0;y<h;y+=block)for(let x=0;x<w;x+=block){
      const bottom=Math.min(y+block,h),right=Math.min(x+block,w);
      const sample=(Math.floor((y+bottom-1)/2)*w+Math.floor((x+right-1)/2))*4;
      const r=quantise(src[sample]),g=quantise(src[sample+1]),b=quantise(src[sample+2]);
      for(let row=y;row<bottom;row++)for(let col=x,i=(row*w+x)*4;col<right;col++,i+=4){
        if(alphaAware)mixPixel(src,out,i,r,g,b,src[sample+3],m);
        else{out[i]=src[i]+(r-src[i])*m;out[i+1]=src[i+1]+(g-src[i+1])*m;out[i+2]=src[i+2]+(b-src[i+2])*m;out[i+3]=src[i+3];}
      }
    }
  }
  // Both effects use continuous spatial maps rather than hard bands.
  function mapValue(map,x,y,w,h,light,radialScale){
    if(map==="horizontal")return w>1?x/(w-1):0;
    if(map==="vertical")return h>1?y/(h-1):0;
    if(map==="radial"){
      const dx=x-(w-1)*.5,dy=y-(h-1)*.5;
      return Math.sqrt(dx*dx+dy*dy)*radialScale;
    }
    if(map==="luminance")return light;
    return 1;
  }
  function colourFrequency(src,out,w,h,s,phase){
    const m=clamp(s.mix/100);if(!m){out.set(src);return;}
    const frequency=clamp(s.frequency,.25,16),sat=clamp(s.saturation/100),offset=s.angle/360+mod(phase)*Math.round(s.cycles),radialScale=1/(Math.hypot(w-1,h-1)*.5||1);
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const light=luminance(src,i)/255,t=mapValue(s.map,x,y,w,h,light,radialScale)*frequency+offset,hue=(t-Math.floor(t))*6;
      // Hue wheel, then scale the chroma around the source's luma to
      // preserve detail and avoid clipping bright/dark source pixels.
      const r=clamp(Math.abs(hue-3)-1),g=clamp(2-Math.abs(hue-2)),b=clamp(2-Math.abs(hue-4)),
        wheel=.2126*r+.7152*g+.0722*b,scale=Math.min(light/wheel,(1-light)/(1-wheel))*sat;
      out[i]=src[i]+((light+(r-wheel)*scale)*255-src[i])*m;
      out[i+1]=src[i+1]+((light+(g-wheel)*scale)*255-src[i+1])*m;
      out[i+2]=src[i+2]+((light+(b-wheel)*scale)*255-src[i+2])*m;
      out[i+3]=src[i+3];
    }
  }
  const MAX_DELAY_SECONDS=1,TIME_HISTORY_BYTES=48*1024*1024;
  class TimeHistory{
    constructor(){this.clear();}
    clear(){this.frames=[];this.time=0;this.phase=null;this.duration=null;this.fps=null;this.bytes=0;}
    capture(src,phase,duration,fps,advance=true){
      if(this.duration!==duration||this.fps!==fps||this.bytes!==src.byteLength){
        this.clear();this.duration=duration;this.fps=fps;this.bytes=src.byteLength;
      }
      phase=mod(phase);
      if(this.phase===null)this.phase=phase;
      if(advance){
        const delta=mod(phase-this.phase)*duration;this.phase=phase;
        this.time+=delta;
      }
      const frames=this.frames,last=frames.at(-1);
      // At most roughly one snapshot per selected output frame. Dirty
      // renders/paused edits still read the current live input, but do
      // not flood the history with duplicate snapshots.
      if(last&&(!advance||this.time-last.time<.8/fps))return;
      const cap=Math.max(2,Math.min(128,Math.floor(TIME_HISTORY_BYTES/src.byteLength)));
      let reuse=null;
      while(frames.length>1&&frames[1].time<this.time-MAX_DELAY_SECONDS-1/fps)reuse=frames.shift().data;
      if(frames.length>=cap)reuse=frames.shift().data;
      const data=reuse||new Uint8ClampedArray(src.length);data.set(src);
      frames.push({time:this.time,data});
    }
    pair(delay,current){
      const frames=this.frames,target=this.time-delay;
      if(delay<=0||!frames.length)return {a:current,b:current,f:0};
      if(target<=frames[0].time)return {a:frames[0].data,b:frames[0].data,f:0};
      let lo=0,hi=frames.length;
      while(hi-lo>1){const mid=(lo+hi)>>1;if(frames[mid].time<=target)lo=mid;else hi=mid;}
      const a=frames[lo],b=frames[hi]||{time:this.time,data:current},span=b.time-a.time;
      const f=span>0?Math.round(clamp((target-a.time)/span)*1e8)/1e8:0;
      return {a:a.data,b:b.data,f};
    }
  }
  function timeDisplacement(src,out,w,h,s,history,alphaAware=false){
    const m=clamp(s.mix/100),delay=clamp(s.delay/1000,0,MAX_DELAY_SECONDS);
    if(!m||!delay||!history?.frames.length){out.set(src);return;}
    const echo=!!s.echo,decay=clamp(s.decay/100),norm=1+decay+decay*decay,N=1024,radialScale=1/(Math.hypot(w-1,h-1)*.5||1);
    // Fractionally interpolate neighbouring captured frames. Precompute
    // the temporal lookup table once instead of searching per pixel.
    const taps=Array.from({length:N+1},(_,i)=>history.pair(delay*i/N,src));
    const half=echo?Array.from({length:N+1},(_,i)=>history.pair(delay*i/N*.5,src)):null;
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const j=Math.round(clamp(mapValue(s.map,x,y,w,h,s.map==="luminance"?luminance(src,i)/255:0,radialScale))*N),p=taps[j],q=half?.[j];
      if(alphaAware){
        const pa=p.a[i+3]*(1-p.f),pb=p.b[i+3]*p.f,qa=echo?q.a[i+3]*(1-q.f):0,qb=echo?q.b[i+3]*q.f:0,dryA=src[i+3],
          wetA=echo?(dryA+decay*(qa+qb)+decay*decay*(pa+pb))/norm:pa+pb;
        const rgb=c=>{
          const delayed=p.a[i+c]*pa+p.b[i+c]*pb,wet=echo?(src[i+c]*dryA+decay*(q.a[i+c]*qa+q.b[i+c]*qb)+decay*decay*delayed)/norm:delayed;
          return wetA?wet/wetA:0;
        };
        mixPixel(src,out,i,rgb(0),rgb(1),rgb(2),wetA,m);continue;
      }
      for(let c=0;c<3;c++){
        const k=i+c,dry=src[k],delayed=p.a[k]+(p.b[k]-p.a[k])*p.f;
        const wet=echo?(dry+decay*(q.a[k]+(q.b[k]-q.a[k])*q.f)+decay*decay*delayed)/norm:delayed;
        out[k]=dry+(wet-dry)*m;
      }
      out[i+3]=src[i+3];
    }
  }
  // A small, original 5×7 raster alphabet keeps character placement
  // deterministic between preview and exports, without font availability.
  const ASCII_GLYPHS={
    " ":[0,0,0,0,0,0,0],".":[0,0,0,0,0,0,4],":":[0,0,4,0,0,4,0],"-":[0,0,0,14,0,0,0],
    "=":[0,0,14,0,14,0,0],"+":[0,4,4,31,4,4,0],"*":[0,21,14,31,14,21,0],
    "#":[10,10,31,10,31,10,10],"%":[17,18,4,8,4,9,17],"@":[14,17,23,21,23,16,14],
    "0":[14,17,19,21,25,17,14],"1":[4,12,4,4,4,4,14],"2":[14,17,1,2,4,8,31],
    "3":[30,1,1,14,1,1,30],"4":[2,6,10,18,31,2,2],"5":[31,16,16,30,1,1,30],
    "6":[14,16,16,30,17,17,14],"7":[31,1,2,4,8,8,8],"8":[14,17,17,14,17,17,14],
    "9":[14,17,17,15,1,1,14]
  };
  const inkDensity=g=>g.reduce((sum,row)=>sum+row.toString(2).replace(/0/g,"").length,0);
  const ASCII_RAMPS=Object.fromEntries(Object.entries({classic:" .:-=+*#%@",digits:" 0123456789",binary:" 01"}).map(([key,chars])=>
    [key,Array.from(chars,c=>ASCII_GLYPHS[c]).sort((a,b)=>inkDensity(a)-inkDensity(b))]));
  function asciiEffect(src,out,w,h,s){
    const wet=clamp(s.mix/100);if(!wet){out.set(src);return;}
    const cell=clamp(Math.round(s.cell),6,32),height=Math.round(cell*8/6),
      ramp=ASCII_RAMPS[s.characters]||ASCII_RAMPS.classic,fg=colour(s.foreground),bg=colour(s.background),useSource=s.mode==="source";
    // One luminance and RGB average per cell, then draw a scaled glyph
    // with a one-column/row gap. No external fonts or uploaded assets.
    for(let y=0;y<h;y+=height)for(let x=0;x<w;x+=cell){
      const right=Math.min(x+cell,w),bottom=Math.min(y+height,h),count=(right-x)*(bottom-y);
      let r=0,g=0,b=0;
      for(let yy=y;yy<bottom;yy++)for(let xx=x,i=(yy*w+x)*4;xx<right;xx++,i+=4){r+=src[i];g+=src[i+1];b+=src[i+2];}
      r/=count;g/=count;b/=count;
      const light=(.2126*r+.7152*g+.0722*b)/255,
        glyph=ramp[Math.round(clamp(s.invert?1-light:light)*(ramp.length-1))];
      if(!useSource)[r,g,b]=fg;
      for(let yy=y;yy<bottom;yy++){
        const row=Math.floor((yy-y)*8/height),bits=glyph[row]||0;
        for(let xx=x,i=(yy*w+x)*4;xx<right;xx++,i+=4){
          const col=Math.floor((xx-x)*6/cell),ink=col<5&&(bits&(1<<(4-col)));
          out[i]=src[i]+((ink?r:bg[0])-src[i])*wet;
          out[i+1]=src[i+1]+((ink?g:bg[1])-src[i+1])*wet;
          out[i+2]=src[i+2]+((ink?b:bg[2])-src[i+2])*wet;
          out[i+3]=src[i+3];
        }
      }
    }
  }
  const BAYER=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  function effect(name,src,out,w,h,s,phase,previous,rgbScratch,timeHistory,alphaAware=false){
    if(name==="bitcrusher"){bitcrusher(src,out,w,h,s,alphaAware);return;}
    if(name==="colour"){colourFrequency(src,out,w,h,s,phase);return;}
    if(name==="ascii"){asciiEffect(src,out,w,h,s);return;}
    if(name==="time"){timeDisplacement(src,out,w,h,s,timeHistory,alphaAware);return;}
    const a=s.amount/100,m=s.mix/100,t=TAU*mod(phase),theta=s.param*Math.PI/180,co=Math.cos(theta),si=Math.sin(theta);
    if(!a||!m){out.set(src);return;}
    if(name==="rgb"){(alphaAware?rgbWithAlpha:rgbSeparation)(src,out,w,h,s,co,si,rgbScratch);return;}
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      let j=i;
      if(name==="displacement"){const d=a*Math.min(w,h)*.22;j=sample(w,h,x+Math.sin(y/h*s.param*TAU+t)*d,y+Math.cos(x/w*s.param*TAU-t)*d*.6);}
      else if(name==="feedback"&&previous){
        const zoom=1+a*.07,px=(x-w/2)/zoom,py=(y-h/2)/zoom;
        j=sample(w,h,px*co-py*si+w/2,px*si+py*co+h/2,false);
      }
      if(alphaAware&&name==="displacement"){mixPixel(src,out,i,src[j],src[j+1],src[j+2],src[j+3],m);continue;}
      if(alphaAware&&name==="feedback"&&previous){mixPixel(src,out,i,previous[j],previous[j+1],previous[j+2],previous[j+3],m*a*.96);continue;}
      for(let c=0;c<3;c++){
        let wet=src[i+c];
        if(name==="displacement")wet=src[j+c];
        else if(name==="dither"){
          const levels=Math.max(2,Math.round(s.param)),v=src[i+c]/255;
          wet=clamp(Math.floor(v*(levels-1)+(BAYER[(y%4)*4+x%4]+.5)/16*a)/(levels-1))*255;
        }else if(name==="feedback"&&previous)wet=src[i+c]*(1-a*.96)+previous[j+c]*a*.96;
        out[i+c]=src[i+c]+(wet-src[i+c])*m;
      }
      out[i+3]=src[i+3];
    }
  }
  class Renderer{
    constructor(canvas,createCanvas){
      this.canvas=canvas;this.ctx=canvas.getContext("2d",{willReadFrequently:true});
      this.source=createCanvas();this.sourceCtx=this.source.getContext("2d",{willReadFrequently:true});
      this.uploads=Object.fromEntries(CHANNEL_IDS.map(id=>[id,null]));this.previous=null;this.buffers=null;this.rgbScratch={};this.timeHistory=new TimeHistory();
    }
    reset(){this.previous=null;this.timeHistory.clear();}
    resize(w,h){
      if(this.buffers&&this.canvas.width===w&&this.canvas.height===h)return;
      this.canvas.width=this.source.width=w;this.canvas.height=this.source.height=h;
      this.buffers=Array.from({length:3},()=>new Uint8ClampedArray(w*h*4));this.frame=this.ctx.createImageData(w,h);this.rgbScratch={};this.reset();
    }
    channel(out,w,h,s,text,phase,id){
      if(s.source==="text"||s.source==="image"){
        if(s.source==="text")paintText(this.sourceCtx,w,h,text,phase,true,s.transparent);
        else imageFit(this.sourceCtx,this.uploads[id],w,h,s.low,s.transparent);
        out.set(this.sourceCtx.getImageData(0,0,w,h).data);
      }else procedural(out,w,h,s,phase);
    }
    render(state,phase,advance=true,historyPhase=phase){
      const s=parameters(state,phase),w=this.canvas.width,h=this.canvas.height;if(!this.buffers)this.resize(w,h);
      const [layer,first,second]=this.buffers;let src=first,out=second,feedback=false;
      src.fill(0);
      // UI order is top-first; render in reverse so each layer sits above
      // the complete lower stack. Skip muted and fully transparent layers.
      for(let i=s.layerOrder.length-1;i>=0;i--){
        const id=s.layerOrder[i],cfg=s[id];
        if(!cfg.visible||cfg.opacity<=0)continue;
        this.channel(layer,w,h,cfg,s.text,phase,id);
        composite(src,layer,out,w,h,cfg.blendMode,cfg.opacity);[src,out]=[out,src];
      }
      const alphaAware=s.output.background==="transparent";
      if(!alphaAware)flattenBackground(src,s.output.background==="colour"?s.output.colour:"#000000");

      if(!s.effects.time.enabled||!s.effects.time.mix){
        if(this.timeHistory.frames.length)this.timeHistory.clear();
      }
      for(const name of s.order){
        const cfg=s.effects[name];if(!cfg?.enabled||!cfg.mix)continue;
        if(name==="time")this.timeHistory.capture(src,historyPhase,s.duration,s.fps,advance);
        effect(name,src,out,w,h,cfg,phase,this.previous,this.rgbScratch,this.timeHistory,alphaAware);[src,out]=[out,src];feedback||=name==="feedback";
      }
      if(advance){
        if(feedback){this.previous??=new Uint8ClampedArray(src.length);this.previous.set(src);}
        else this.previous=null;
      }
      this.frame.data.set(src);this.ctx.putImageData(this.frame,0,0);return this.frame;
    }
  }
  // GIF89a with a fixed 3:3:2 RGB palette and bounded 9-bit LZW
  // dictionary. Reset early to avoid variable-width decoder edge cases.
  class GifWriter{
    constructor(w,h,delay,transparent=false,threshold=50){
      this.w=w;this.h=h;this.delay=Math.max(2,Math.round(delay));this.frames=0;this.parts=[];this.transparent=transparent;this.threshold=clamp(threshold,0,100)/100*255;
      const le=n=>[n&255,n>>8&255];this.le=le;
      const header=[71,73,70,56,57,97,...le(w),...le(h),0xf7,0,0];
      for(let i=0;i<256;i++){
        if(transparent){
          const index=i-1;header.push(i>0&&i<=252?Math.round(Math.floor(index/42)*255/5):0,i>0&&i<=252?Math.round(Math.floor(index/6)%7*255/6):0,i>0&&i<=252?Math.round(index%6*255/5):0);
        }else header.push(Math.round((i>>5)*255/7),Math.round(((i>>2)&7)*255/7),Math.round((i&3)*255/3));
      }
      header.push(0x21,0xff,11,...Array.from("NETSCAPE2.0",c=>c.charCodeAt(0)),3,1,0,0,0);
      this.parts.push(Uint8Array.from(header));
    }
    add(rgba,delay=this.delay){
      if(rgba.length!==this.w*this.h*4)throw Error("GIF frame size mismatch");
      const le=this.le,head=[0x21,0xf9,4,this.transparent?9:4,...le(Math.max(2,Math.round(delay))),0,0,0x2c,0,0,0,0,...le(this.w),...le(this.h),0,8];
      this.parts.push(Uint8Array.from(head));let bits=0,count=0,bytes=[],dict=new Map(),next=258;
      const flush=()=>{if(bytes.length){this.parts.push(Uint8Array.from([bytes.length,...bytes]));bytes=[];}};
      const byte=v=>{bytes.push(v);if(bytes.length===255)flush();};
      const emit=v=>{bits|=v<<count;count+=9;while(count>=8){byte(bits&255);bits>>>=8;count-=8;}};
      const index=this.transparent?i=>rgba[i+3]===0||rgba[i+3]<this.threshold?0:1+(Math.round(rgba[i]*5/255)*7+Math.round(rgba[i+1]*6/255))*6+Math.round(rgba[i+2]*5/255):
        i=>(rgba[i]&224)|((rgba[i+1]&224)>>3)|(rgba[i+2]>>6);
      emit(256);let prefix=index(0);
      for(let i=4;i<rgba.length;i+=4){
        const symbol=index(i),key=prefix*256+symbol,hit=dict.get(key);
        if(hit!==undefined){prefix=hit;continue;}
        emit(prefix);dict.set(key,next++);prefix=symbol;
        if(next>=510){emit(256);dict.clear();next=258;}
      }
      emit(prefix);emit(257);if(count)byte(bits&255);flush();this.parts.push(Uint8Array.of(0));this.frames++;
    }
    finish(){if(!this.frames)throw Error("No GIF frames");return new Blob([...this.parts,Uint8Array.of(0x3b)],{type:"image/gif"});}
  }
  return {defaults,WORDS,FONTS,CHANNEL_IDS,BLEND_MODES,TUNNEL_SOURCES,SOURCE_PARAMETER_DEFS,sourceParameterDefs,ARP_PATTERNS,arpPlan,visualArp,xyPosition,TARGETS,channelDefaults,activeTargets,targetGroups,repairTargets,hexToHsl,hslToHex,addLayer,removeLayer,randomOther,randomColour,contrastRatio,randomContrastPair,get,set,parameters,wave,procedural,paintText,composite,effect,flattenBackground,Renderer,TimeHistory,MAX_DELAY_SECONDS,GifWriter,clamp,mod,path};
});
