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
  const TARGETS={
    "a.frequency":["A · Frequency",1,24],"a.distortion":["A · Distortion",0,100],
    "b.frequency":["B · Frequency",1,24],"b.distortion":["B · Distortion",0,100],
    blend:["Channel blend",0,100],"text.amount":["Text animation amount",0,100],
    "effects.displacement.amount":["Displacement amount",0,100],"effects.rgb.amount":["RGB split amount",0,100],
    "effects.dither.amount":["Dither amount",0,100],"effects.feedback.amount":["Feedback amount",0,100]
  };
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
      a:{source:"interference",frequency:8,distortion:34,angle:18,cycles:1,low:"#100D14",high:"#FAE5A4"},
      b:{source:"noise",frequency:6,distortion:42,angle:0,cycles:1,low:"#0C1220",high:"#ACA0D0"},
      blendMode:"difference",blend:45,
      text:{word:"Chrysalis",font:"WF Schelter Antiqua",colour:"#F4D997",background:"#100D14",size:80,mode:"wave",scope:"character",amount:55,cycles:1,offset:18,tracking:0,enabled:true},
      effects:{displacement:{enabled:false,amount:35,mix:100,param:5},rgb:{enabled:false,amount:35,mix:100,param:0},
        dither:{enabled:false,amount:50,mix:100,param:4},feedback:{enabled:false,amount:65,mix:65,param:6}},
      order:["displacement","rgb","dither","feedback"],
      mod:{enabled:false,target:"a.distortion",shapeA:"sine",shapeB:"triangle",cyclesA:1,cyclesB:2,mix:0,depth:50},
      xy:{enabled:false,mode:"pad",x:.4,y:.5,targetX:"a.frequency",targetY:"a.distortion",motion:"trace",points:[]},
      duration:4,fps:24,resolution:"480x270"
    };
  }
  function get(obj,key){return key.split(".").reduce((value,k)=>value?.[k],obj);}
  function set(obj,key,value){const parts=key.split("."),last=parts.pop();parts.reduce((v,k)=>v[k],obj)[last]=value;}
  function wave(shape,phase){
    const t=mod(phase);
    return shape==="square"?(t<.5?1:-1):shape==="triangle"?1-4*Math.abs(t-.5):shape==="saw"?2*t-1:shape==="flat"?0:Math.sin(t*TAU);
  }
  function parameters(state,phase){
    const s=JSON.parse(JSON.stringify(state)),xy=s.xy,m=s.mod;
    if(xy.enabled){
      const p=xy.mode==="graph"?path.pathPosition(xy.points,phase,xy.motion):xy;
      if(p)for(const [key,v] of [[xy.targetX,p.x],[xy.targetY,p.y]]){
        const range=TARGETS[key];if(range)set(s,key,range[1]+clamp(v)*(range[2]-range[1]));
      }
    }
    if(m.enabled&&TARGETS[m.target]){
      const [,lo,hi]=TARGETS[m.target],v=wave(m.shapeA,phase*m.cyclesA)*(1-m.mix/100)+wave(m.shapeB,phase*m.cyclesB)*m.mix/100;
      set(s,m.target,clamp(get(s,m.target)+v*(m.depth/100)*(hi-lo)*.5,lo,hi));
    }
    return s;
  }
  function colour(hex){const n=Number.parseInt(hex.slice(1),16);return [(n>>16)&255,(n>>8)&255,n&255];}
  function hash(x,y){
    let n=Math.imul(x,374761393)+Math.imul(y,668265263)|0;
    n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;
  }
  function noise(x,y){
    const ix=Math.floor(x),iy=Math.floor(y),a=x-ix,b=y-iy,u=a*a*(3-2*a),v=b*b*(3-2*b);
    return (hash(ix,iy)*(1-u)+hash(ix+1,iy)*u)*(1-v)+(hash(ix,iy+1)*(1-u)+hash(ix+1,iy+1)*u)*v;
  }
  function procedural(out,w,h,s,phase){
    const theta=s.angle*Math.PI/180,co=Math.cos(theta),si=Math.sin(theta),t=mod(phase)*TAU*s.cycles,
      ct=Math.cos(t),st=Math.sin(t),f=s.frequency,dist=s.distortion/100,low=colour(s.low),high=colour(s.high),aspect=w/h;
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const u=(x/w-.5)*aspect,v=y/h-.5,px=(u*co-v*si)*f,py=(u*si+v*co)*f;
      const a=px+Math.sin(py*1.7+t)*dist*1.7,b=py+Math.sin(px*1.5-t)*dist*1.7;
      let k;
      switch(s.source){
        case "radial":k=.5+.5*Math.sin(Math.hypot(a,b)*TAU+t);break;
        case "spiral":k=.5+.5*Math.sin(Math.hypot(a,b)*TAU+Math.atan2(b,a)*3+t);break;
        case "grid":k=(.5+.5*Math.cos(a*TAU+t))*(.5+.5*Math.cos(b*TAU-t));break;
        case "checker":k=(Math.floor(a+ct*.5)+Math.floor(b+st*.5))&1;break;
        case "noise":{const nx=a+ct*1.7,ny=b+st*1.7;k=.64*noise(nx,ny)+.25*noise(nx*2.1+19,ny*2.1)+.11*noise(nx*4.3,ny*4.3+13);break;}
        case "grain":k=hash(Math.floor(a*17+ct*11),Math.floor(b*17+st*11));break;
        case "stripes":k=.5+.5*Math.sin(a*TAU+t);break;
        case "solid":k=1;break;
        case "interference":default:k=.5+.25*(Math.sin(a*TAU+t)+Math.sin(b*TAU-t));break;
      }
      out[i]=low[0]+(high[0]-low[0])*k;out[i+1]=low[1]+(high[1]-low[1])*k;out[i+2]=low[2]+(high[2]-low[2])*k;out[i+3]=255;
    }
    return out;
  }
  function imageFit(ctx,image,w,h,background){
    ctx.fillStyle=background;ctx.fillRect(0,0,w,h);
    if(!image)return;
    const iw=image.naturalWidth||image.width,ih=image.naturalHeight||image.height;
    if(!iw||!ih)return;
    const scale=Math.min(w/iw,h/ih),dw=iw*scale,dh=ih*scale;ctx.drawImage(image,(w-dw)/2,(h-dh)/2,dw,dh);
  }
  function fontString(s,size){return size+'px "'+s.font.replace(/["\\]/g,"")+'", Georgia, serif';}
  function paintText(ctx,w,h,s,phase,animated=true){
    ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle=s.background;ctx.fillRect(0,0,w,h);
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
      let x=g.x,y=g.y,scale=1,angle=0,alpha=1,fill=s.colour,value=g.text;
      const q=p-g.index*s.offset/100*TAU,v=Math.sin(q);
      if(enabled)switch(s.mode){
        case "wave":y+=v*amp*h*.17;break;
        case "rotate":angle=v*amp*Math.PI;break;
        case "scale":scale=Math.max(.06,1+v*amp*.85);break;
        case "tracking":x+=(g.x-w/2)*v*amp*.75;break;
        case "scatter":x+=Math.cos(q+g.index)*amp*w*.11;y+=v*amp*h*.18;break;
        case "flicker":alpha=1-amp*(.5+.5*v);break;
        case "typewriter":alpha=g.index<=(.5-.5*Math.cos(p))*groups.length?1:1-amp;break;
        case "scramble":if(.5+.5*v<amp*.4)value=Array.from(value).map((c,i)=>/\s/.test(c)?c:"ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[Math.floor(hash(g.index*31+i,Math.floor(mod(phase)*s.cycles*24))*36)%36]).join("");break;
        case "orbit":x+=Math.cos(q)*amp*w*.1;y+=Math.sin(q)*amp*h*.19;angle=v*amp*.5;break;
        case "colour":{const rgb=colour(s.colour),cycle=[0,1,2].map(i=>Math.round(155+100*Math.cos(q-i*TAU/3)));fill="rgb("+rgb.map((c,i)=>Math.round(c+(cycle[i]-c)*amp)).join(",")+")";break;}
      }
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);ctx.globalAlpha=alpha;ctx.fillStyle=fill;
      const rows=value.split("\n"),draw=(dx,dy)=>rows.forEach((row,i)=>ctx.fillText(row,dx,dy+(i-(rows.length-1)/2)*size*1.18));
      if(enabled&&s.mode==="extrusion")for(let i=8;i>0;i--){ctx.globalAlpha=amp*.18;draw(i*size*.055*Math.cos(q),i*size*.055*Math.sin(q));}
      ctx.globalAlpha=alpha;draw(0,0);ctx.restore();
    });
    ctx.restore();
  }
  function luminance(data,i){return .2126*data[i]+.7152*data[i+1]+.0722*data[i+2];}
  function sample(w,h,x,y,wrap=true){return ((wrap?mod(Math.round(y),h):clamp(Math.round(y),0,h-1))*w+(wrap?mod(Math.round(x),w):clamp(Math.round(x),0,w-1)))*4;}
  function composite(a,b,out,w,h,mode,mix){
    const m=clamp(mix/100);
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      let j=i;
      if(mode==="displace"){const offset=(luminance(b,i)/255-.5)*m;j=sample(w,h,x+offset*w*.28,y+offset*h*.28);}
      for(let c=0;c<3;c++){
        const v=a[i+c],k=b[i+c];let wet=k;
        if(mode==="multiply")wet=v*k/255;
        else if(mode==="screen")wet=255-(255-v)*(255-k)/255;
        else if(mode==="difference")wet=Math.abs(v-k);
        else if(mode==="mask")wet=v*luminance(b,i)/255;
        if(mode==="displace")out[i+c]=a[j+c];
        else out[i+c]=v+(wet-v)*m;
      }
      out[i+3]=255;
    }
  }
  const BAYER=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
  function effect(name,src,out,w,h,s,phase,previous){
    const a=s.amount/100,m=s.mix/100,t=TAU*mod(phase),theta=s.param*Math.PI/180,co=Math.cos(theta),si=Math.sin(theta);
    if(!a||!m){out.set(src);return;}
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      let j=i,k=i,l=i;
      if(name==="displacement"){const d=a*Math.min(w,h)*.22;j=sample(w,h,x+Math.sin(y/h*s.param*TAU+t)*d,y+Math.cos(x/w*s.param*TAU-t)*d*.6);}
      else if(name==="rgb"){const d=a*Math.min(w,h)*.16;k=sample(w,h,x+d*co,y+d*si);l=sample(w,h,x-d*co,y-d*si);}
      else if(name==="feedback"&&previous){
        const zoom=1+a*.07,px=(x-w/2)/zoom,py=(y-h/2)/zoom;
        j=sample(w,h,px*co-py*si+w/2,px*si+py*co+h/2,false);
      }
      for(let c=0;c<3;c++){
        let wet=src[i+c];
        if(name==="displacement")wet=src[j+c];
        else if(name==="rgb")wet=src[(c===0?k:c===2?l:i)+c];
        else if(name==="dither"){
          const levels=Math.max(2,Math.round(s.param)),v=src[i+c]/255;
          wet=clamp(Math.floor(v*(levels-1)+(BAYER[(y%4)*4+x%4]+.5)/16*a)/(levels-1))*255;
        }else if(name==="feedback"&&previous)wet=src[i+c]*(1-a*.96)+previous[j+c]*a*.96;
        out[i+c]=src[i+c]+(wet-src[i+c])*m;
      }
      out[i+3]=255;
    }
  }
  class Renderer{
    constructor(canvas,createCanvas){
      this.canvas=canvas;this.ctx=canvas.getContext("2d",{willReadFrequently:true});
      this.source=createCanvas();this.sourceCtx=this.source.getContext("2d",{willReadFrequently:true});
      this.uploads={a:null,b:null};this.previous=null;this.buffers=null;
    }
    reset(){this.previous=null;}
    resize(w,h){
      if(this.buffers&&this.canvas.width===w&&this.canvas.height===h)return;
      this.canvas.width=this.source.width=w;this.canvas.height=this.source.height=h;
      this.buffers=Array.from({length:4},()=>new Uint8ClampedArray(w*h*4));this.frame=this.ctx.createImageData(w,h);this.reset();
    }
    channel(out,w,h,s,text,phase,id){
      if(s.source==="text"||s.source==="image"){
        if(s.source==="text")paintText(this.sourceCtx,w,h,text,phase);
        else imageFit(this.sourceCtx,this.uploads[id],w,h,s.low);
        out.set(this.sourceCtx.getImageData(0,0,w,h).data);
      }else procedural(out,w,h,s,phase);
    }
    render(state,phase,advance=true){
      const s=parameters(state,phase),w=this.canvas.width,h=this.canvas.height;if(!this.buffers)this.resize(w,h);
      const [a,b,c,d]=this.buffers;this.channel(a,w,h,s.a,s.text,phase,"a");this.channel(b,w,h,s.b,s.text,phase,"b");
      composite(a,b,c,w,h,s.blendMode,s.blend);let src=c,out=d,feedback=false;
      for(const name of s.order){
        const cfg=s.effects[name];if(!cfg?.enabled||!cfg.mix)continue;
        effect(name,src,out,w,h,cfg,phase,this.previous);[src,out]=[out,src];feedback||=name==="feedback";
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
    constructor(w,h,delay){
      this.w=w;this.h=h;this.delay=Math.max(2,Math.round(delay));this.frames=0;this.parts=[];
      const le=n=>[n&255,n>>8&255];this.le=le;
      const header=[71,73,70,56,57,97,...le(w),...le(h),0xf7,0,0];
      for(let i=0;i<256;i++)header.push(Math.round((i>>5)*255/7),Math.round(((i>>2)&7)*255/7),Math.round((i&3)*255/3));
      header.push(0x21,0xff,11,...Array.from("NETSCAPE2.0",c=>c.charCodeAt(0)),3,1,0,0,0);
      this.parts.push(Uint8Array.from(header));
    }
    add(rgba,delay=this.delay){
      if(rgba.length!==this.w*this.h*4)throw Error("GIF frame size mismatch");
      const le=this.le,head=[0x21,0xf9,4,4,...le(Math.max(2,Math.round(delay))),0,0,0x2c,0,0,0,0,...le(this.w),...le(this.h),0,8];
      this.parts.push(Uint8Array.from(head));let bits=0,count=0,bytes=[],dict=new Map(),next=258;
      const flush=()=>{if(bytes.length){this.parts.push(Uint8Array.from([bytes.length,...bytes]));bytes=[];}};
      const byte=v=>{bytes.push(v);if(bytes.length===255)flush();};
      const emit=v=>{bits|=v<<count;count+=9;while(count>=8){byte(bits&255);bits>>>=8;count-=8;}};
      const index=i=>(rgba[i]&224)|((rgba[i+1]&224)>>3)|(rgba[i+2]>>6);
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
  return {defaults,WORDS,FONTS,TARGETS,randomOther,randomColour,contrastRatio,randomContrastPair,get,set,parameters,wave,procedural,paintText,composite,effect,Renderer,GifWriter,clamp,mod,path};
});
