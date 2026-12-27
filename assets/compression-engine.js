/* Compression Cabinet: bounded, deterministic local colour mathematics,
   file identification, portable codecs and creative degradation. */
(function(root,factory){
  const common=typeof module==="object"&&module.exports,api=factory(common?require("./kaoss-pad.js"):root.AudioToysPad,common?require("./signal-toys-engine.js"):root.SignalToysEngine);
  if(common)module.exports=api;else root.CompressionEngine=api;
})(typeof window==="object"?window:globalThis,function(Pad,Signal){
  "use strict";
  const MAX_PIXELS=16_000_000,MAX_FILE=64*1024*1024,MAX_AUDIO=30,MAX_FRAME_PIXELS=25_000_000;
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),mod=(v,n=1)=>((v%n)+n)%n,byte=v=>Math.round(clamp(v,0,255)),TAU=2*Math.PI;
  const text=(b,i=0,n=b.length-i)=>String.fromCharCode(...b.subarray(i,i+n)),has=(b,s,i=0)=>b.length>=i+s.length&&text(b,i,s.length)===s;
  const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
  const imageFormats={jpeg:"JPEG",png:"PNG",webp:"WebP",qoi:"QOI",ppm:"PPM",pgm:"PGM",pbm:"PBM",tga:"TGA (RLE)"};
  const nativeMimes={jpeg:"image/jpeg",png:"image/png",webp:"image/webp"};
  const portableMimes={qoi:"image/qoi",ppm:"image/x-portable-pixmap",pgm:"image/x-portable-graymap",pbm:"image/x-portable-bitmap",tga:"image/x-tga"};
  const formats=["none",...Object.keys(imageFormats)];
  const patterns=["bars","gradient","chroma","zone","noise","alpha","tone","sweep"];
  const spaces=["601","709","2020","ycocg","yuv","rgb","gray"];
  const spaceLabels={"601":"YCbCr · BT.601","709":"YCbCr · BT.709","2020":"YCbCr · BT.2020 NCL",ycocg:"YCoCg · reversible (FLIF)",yuv:"YUV · analogue PAL model",rgb:"RGB",gray:"Greyscale"};
  const rangeLabels={full:"Full range",limited:"Limited range"};
  const matrices={"601":[.299,.114],"709":[.2126,.0722],"2020":[.2627,.0593],yuv:[.299,.114],gray:[.299,.114]};
  const shapes=["flat","sine","triangle","square","saw"];
  const effects=["none","dct","wavelet","progressive","bitplane","dither","databend","packet"];
  function identify(b,name="",mime=""){
    b=b instanceof Uint8Array?b:new Uint8Array(b);
    const ext=name.toLowerCase().split(".").pop(),v=b.length>=12?view(b):null;
    const result=(kind,format,codec="",confidence="signature")=>({kind,format,codec,confidence});
    if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return result("image","JPEG","JPEG");
    if(b.length>=8&&b[0]===137&&has(b,"PNG",1)&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10)return result("image","PNG","DEFLATE");
    if(has(b,"GIF87a")||has(b,"GIF89a"))return result("image","GIF","LZW");
    if(has(b,"qoif"))return result("image","QOI","QOI");
    if(has(b,"FLIF"))return result("image","FLIF","FLIF");
    if(b[0]===0x42&&b[1]===0x50&&b[2]===0x47&&b[3]===0xfb)return result("image","BPG","HEVC still image");
    if((b[0]===255&&b[1]===10)||(v&&v.getUint32(0)===12&&has(b,"JXL ",4)))return result("image","JPEG XL","JPEG XL");
    if(v&&v.getUint32(0)===12&&has(b,"jP  ",4))return result("image","JPEG 2000","JPEG 2000");
    if(has(b,"BM"))return result("image","BMP");
    if((has(b,"II")&&b[2]===42&&b[3]===0)||(has(b,"MM")&&b[2]===0&&b[3]===42))return result("image","TIFF");
    if(b[0]===80&&b[1]>=49&&b[1]<=54&&[9,10,13,32].includes(b[2]))return result("image",["","PBM","PGM","PPM","PBM","PGM","PPM"][b[1]-48],b[1]>=52?"Binary raster":"Text raster");
    if(has(b,"RIFF")&&has(b,"WEBP",8))return result("image","WebP","VP8/VP8L");
    if(has(b,"RIFF")&&has(b,"WAVE",8))return result("audio","WAV");
    if(has(b,"FORM")&&(has(b,"AIFF",8)||has(b,"AIFC",8)))return result("audio","AIFF");
    if(has(b,"fLaC"))return result("audio","FLAC","FLAC");
    if(has(b,"OggS")){const head=text(b,0,Math.min(512,b.length));return result(head.includes("theora")?"video":head.includes("OpusHead")||head.includes("vorbis")?"audio":"media","Ogg",head.includes("OpusHead")?"Opus":head.includes("vorbis")?"Vorbis":head.includes("theora")?"Theora":"");}
    if(has(b,"ID3")||(b[0]===255&&(b[1]&0xe0)===0xe0&&(b[1]&0x06)!==0))return result("audio","MP3","MPEG audio");
    if(b[0]===255&&(b[1]&0xf6)===0xf0)return result("audio","AAC","AAC (ADTS)");
    if(v&&has(b,"ftyp",4)){
      const brands=text(b,8,Math.min(64,b.length-8));if(/avif|avis/.test(brands))return result("image","AVIF","AV1");
      if(/heic|heix|mif1/.test(brands))return result("image","HEIF");
      return result(/M4A |M4B /.test(brands)?"audio":"media",brands.startsWith("qt  ")?"MOV":"MP4");
    }
    if(b[0]===0x1a&&b[1]===0x45&&b[2]===0xdf&&b[3]===0xa3)return result("media",text(b,0,Math.min(128,b.length)).includes("webm")?"WebM":"Matroska");
    if(has(b,"RIFF")&&has(b,"AVI ",8))return result("video","AVI");
    if(ext==="tga"&&b.length>=18&&[2,10].includes(b[2])&&[24,32].includes(b[16]))return result("image","TGA",b[2]===10?"RLE":"Raw","header + extension");
    if(ext==="json"||mime==="application/json"||/^\s*\{/.test(text(b,0,Math.min(128,b.length))))return result("project","JSON","",ext==="json"?"extension / parsed on import":"text");
    if(mime.startsWith("image/")||mime.startsWith("audio/")||mime.startsWith("video/"))return result(mime.split("/")[0],ext.toUpperCase(),"","browser MIME; unverified");
    return result("unknown",ext.toUpperCase(),"","unknown");
  }
  function size(w,h,limit=MAX_PIXELS){
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>limit)throw Error("Image dimensions exceed the working limit.");
    return w*h;
  }
  function frame(w,h,data){size(w,h);if(data&&data.length!==w*h*4)throw Error("Pixel buffer length mismatch.");return {width:w,height:h,data:data?new Uint8ClampedArray(data):new Uint8ClampedArray(w*h*4)};}
  function hash(a,b=0,c=0){let n=(Math.imul(a|0,374761393)+Math.imul(b|0,668265263)+Math.imul(c|0,1274126177))|0;n=Math.imul(n^(n>>>13),1274126177);return (n^(n>>>16))>>>0;}
  function pattern(kind,w,h,phase=0,seed=1){
    const out=frame(w,h),d=out.data,cols=[[235,235,235],[235,235,16],[16,235,235],[16,235,16],[235,16,235],[235,16,16],[16,16,235],[16,16,16]];
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const u=x/Math.max(1,w-1),v=y/Math.max(1,h-1);let rgb,a=255;
      if(kind==="bars"){
        if(v<.7)rgb=cols[Math.min(7,Math.floor(u*8))];else if(v<.86)rgb=[u*255,u*255,u*255];else rgb=cols[7-Math.min(7,Math.floor(u*8))];
      }else if(kind==="gradient")rgb=[255*u,255*v,255*clamp((Math.sin(TAU*(u+v+phase))*.5+.5))];
      else if(kind==="chroma"){
        const band=Math.min(3,Math.floor(v*4)),step=[1,2,4,8][band],on=(Math.floor(x/step)+Math.floor(y/step))%2;
        rgb=on?[255,40,77]:[12,130,255];
      }else if(kind==="zone"){
        const r2=(u-.5)**2+(v-.5)**2,t=TAU*(r2*95+phase);
        rgb=[127.5+127.5*Math.cos(t),127.5+127.5*Math.cos(t+2.1),127.5+127.5*Math.cos(t+4.2)];
      }else if(kind==="alpha"){rgb=[230*u,160+65*v,255*(1-u)];a=byte(255*v);}
      else {const n=hash(x,y,seed+Math.floor(phase*12));rgb=[n&255,(n>>>8)&255,(n>>>16)&255];}
      d[i]=rgb[0];d[i+1]=rgb[1];d[i+2]=rgb[2];d[i+3]=a;
    }return out;
  }
  function forward(r,g,b,space="601",range="full"){
    if(space==="rgb")return [r,g,b];
    if(space==="ycocg"){const p=Math.floor((r+b)/2);return [Math.floor((p+g)/2),r-b,g-p];}
    const [kr,kb]=matrices[space]||matrices["601"],y=kr*r+(1-kr-kb)*g+kb*b;
    if(space==="gray")return [y,128,128];
    if(space==="yuv")return [y,.492*(b-y),.877*(r-y)];
    const cb=(b-y)/(2*(1-kb)),cr=(r-y)/(2*(1-kr));
    return range==="limited"?[16+219*y/255,128+224*cb/255,128+224*cr/255]:[y,128+cb,128+cr];
  }
  function inverse(y,c1,c2,space="601",range="full"){
    if(space==="rgb")return [y,c1,c2];
    if(space==="ycocg"){const g=y-Math.floor(-c2/2),b=y+Math.floor((1-c2)/2)-Math.floor(c1/2);return [b+c1,g,b];}
    if(space==="gray")return [y,y,y];
    const [kr,kb]=matrices[space]||matrices["601"];let r,b;
    if(space==="yuv"){b=y+c1/.492;r=y+c2/.877;}
    else{
      if(range==="limited"){y=(y-16)*255/219;c1=(c1-128)*255/224;c2=(c2-128)*255/224;}else{c1-=128;c2-=128;}
      r=y+2*(1-kr)*c2;b=y+2*(1-kb)*c1;
    }
    return [r,(y-kr*r-kb*b)/(1-kr-kb),b];
  }
  const signedSpace=s=>s==="ycocg"||s==="yuv";
  function planes(input,space,range){
    const n=input.width*input.height,p=[new Float32Array(n),new Float32Array(n),new Float32Array(n)];
    for(let j=0,i=0;j<n;j++,i+=4){const v=forward(input.data[i],input.data[i+1],input.data[i+2],space,range);p[0][j]=v[0];p[1][j]=v[1];p[2][j]=v[2];}return p;
  }
  function subsample(values,w,h,sx,sy){
    if(sx===1&&sy===1)return values;const out=new Float32Array(values.length);
    for(let y=0;y<h;y+=sy)for(let x=0;x<w;x+=sx){let sum=0,n=0;for(let yy=y;yy<Math.min(y+sy,h);yy++)for(let xx=x;xx<Math.min(x+sx,w);xx++){sum+=values[yy*w+xx];n++;}
      for(let yy=y;yy<Math.min(y+sy,h);yy++)for(let xx=x;xx<Math.min(x+sx,w);xx++)out[yy*w+xx]=sum/n;}
    return out;
  }
  function colourProcess(input,s){
    const {width:w,height:h,data}=input,space=s.space,decoder=s.decodeSpace==="same"?space:s.decodeSpace,range=s.range,decodeRange=s.decodeRange==="same"?range:s.decodeRange;
    const pp=planes(input,space,range),p1=subsample(pp[1],w,h,s.c1x,s.c1y),p2=subsample(pp[2],w,h,s.c2x,s.c2y),out=frame(w,h);
    const q=(value,step,origin,span)=>{const bitStep=s.bits<8?span/(2**s.bits-1):0,qstep=Math.max(step>1?step:0,bitStep);return qstep?Math.round((value-origin)/qstep)*qstep+origin:value;};
    const origin=space==="rgb"||signedSpace(space)?0:128,span=signedSpace(space)?510:255;
    for(let j=0,i=0;j<w*h;j++,i+=4){
      const y=q(pp[0][j],s.lumaQuant,0,255),a=q(p1[j],s.chromaQuant,origin,span),b=q(p2[j],s.chromaQuant,origin,span),rgb=inverse(y,a,b,decoder,decodeRange);
      out.data[i]=rgb[0];out.data[i+1]=rgb[1];out.data[i+2]=rgb[2];out.data[i+3]=data[i+3];
    }return out;
  }
  function blend(a,b,mix){const o=frame(a.width,a.height);for(let i=0;i<o.data.length;i++)o.data[i]=a.data[i]*(1-mix)+b.data[i]*mix;return o;}
  function difference(a,b,boost=1){const out=frame(a.width,a.height);for(let i=0;i<out.data.length;i+=4){for(let k=0;k<3;k++)out.data[i+k]=Math.abs(a.data[i+k]-b.data[i+k])*boost;out.data[i+3]=255;}return out;}
  function metrics(a,b){let sq=0,abs=0,n=0;for(let i=0;i<a.data.length;i++){const delta=a.data[i]-b.data[i];sq+=delta*delta;abs+=Math.abs(delta);n++;}const mse=sq/Math.max(1,n);return {mse,mae:abs/Math.max(1,n),psnr:mse?10*Math.log10(255*255/mse):Infinity};}
  const COS=Array.from({length:8},(_,k)=>Array.from({length:8},(_,x)=>Math.cos(Math.PI*(2*x+1)*k/16)*(k===0?Math.sqrt(1/8):.5)));
  function dct(input,strength){
    const {width:w,height:h,data}=input,out=frame(w,h,data),block=new Float64Array(64),temp=new Float64Array(64),coeff=new Float64Array(64),step=1+strength*1.5,keep=Math.max(1,Math.round(15-strength*.13));
    for(let y=0;y<h;y+=8)for(let x=0;x<w;x+=8){
      for(let j=0;j<8;j++)for(let i=0;i<8;i++){const k=(Math.min(y+j,h-1)*w+Math.min(x+i,w-1))*4;block[j*8+i]=.299*data[k]+.587*data[k+1]+.114*data[k+2]-128;}
      for(let j=0;j<8;j++)for(let u=0;u<8;u++){let n=0;for(let i=0;i<8;i++)n+=COS[u][i]*block[j*8+i];temp[j*8+u]=n;}
      for(let v=0;v<8;v++)for(let u=0;u<8;u++){let n=0;for(let j=0;j<8;j++)n+=COS[v][j]*temp[j*8+u];const q=step*(1+(u+v)*.17);coeff[v*8+u]=u+v>keep?0:Math.round(n/q)*q;}
      for(let j=0;j<8;j++)for(let u=0;u<8;u++){let n=0;for(let v=0;v<8;v++)n+=COS[v][j]*coeff[v*8+u];temp[j*8+u]=n;}
      for(let j=0;j<Math.min(8,h-y);j++)for(let i=0;i<Math.min(8,w-x);i++){let n=0;for(let u=0;u<8;u++)n+=COS[u][i]*temp[j*8+u];const delta=n-block[j*8+i],k=((y+j)*w+x+i)*4;for(let c=0;c<3;c++)out.data[k+c]=data[k+c]+delta;}
    }return out;
  }
  function wavelet(input,strength){
    // Haar-inspired multiscale detail quantisation: block means plus
    // independently quantised residuals. Not a JPEG 2000 bitstream.
    const {width:w,height:h,data}=input,out=frame(w,h,data),levels=Math.max(1,Math.round(strength/25)),step=1+strength*.8;
    for(let c=0;c<3;c++){
      let fine=new Float32Array(w*h);for(let j=0;j<fine.length;j++)fine[j]=data[j*4+c];
      let accum=new Float32Array(fine.length);
      for(let level=1;level<=levels;level++){const coarse=subsample(fine,w,h,2**level,2**level),q=step/level;for(let j=0;j<fine.length;j++)accum[j]+=Math.round((fine[j]-coarse[j])/q)*q;fine=coarse;}
      for(let j=0;j<fine.length;j++)out.data[j*4+c]=fine[j]+accum[j];
    }return out;
  }
  function artefact(input,s,phase=0,generation=0,previous=null){
    const strength=s.strength,mix=s.effectMix/100,kind=s.effect;if(kind==="none"||!mix||(!strength&&kind!=="progressive"))return frame(input.width,input.height,input.data);
    const {width:w,height:h,data}=input;let out;
    if(kind==="dct")out=dct(input,strength);
    else if(kind==="wavelet")out=wavelet(input,strength);
    else{
      out=frame(w,h,data);const seed=s.seed+generation*901+Math.floor(phase*120),mask=255&~((1<<Math.min(7,Math.round(strength*7/100)))-1),
        scale=kind==="progressive"?Math.max(1,2**Math.round((100-s.progressive)*.06)):Math.max(2,Math.round(2+strength*.2)),bayer=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5],colors=Math.max(2,Math.round(2+(100-strength)*.14));
      for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
        if(kind==="progressive"){const j=(Math.floor(y/scale)*scale*w+Math.floor(x/scale)*scale)*4;out.data.set(data.subarray(j,j+4),i);}
        else if(kind==="bitplane"){for(let c=0;c<3;c++)out.data[i+c]=data[i+c]&mask;}
        else if(kind==="dither"){const q=255/(colors-1),d=(bayer[(y%4)*4+x%4]/16-.5)*q;for(let c=0;c<3;c++)out.data[i+c]=Math.round((data[i+c]+d)/q)*q;}
        else if(kind==="databend"){
          const n=hash(Math.floor(y/scale),seed),shift=(n%Math.max(1,Math.round(w*strength/100)))*(n&1?1:-1),j=(y*w+mod(x+shift,w))*4;
          for(let c=0;c<3;c++)out.data[i+c]=data[j+mod(c+(n%7===0?1:0),3)];
        }else if(kind==="packet"&&hash(Math.floor(x/scale),Math.floor(y/scale),seed)%100<strength){
          const j=(Math.floor(y/scale)*scale*w+Math.floor(x/scale)*scale)*4;
          if(previous?.width===w&&previous?.height===h)out.data.set(previous.data.subarray(i,i+4),i);else out.data.set(data.subarray(j,j+4),i);
        }
      }
    }return mix===1?out:blend(input,out,mix);
  }
  function mutate(bytes,amount,seed,offset=0,end=bytes.length){
    const out=new Uint8Array(bytes),from=clamp(offset,0,out.length),to=clamp(end,from,out.length),span=to-from,count=Math.min(4096,Math.round(span*clamp(amount,0,100)/10000));
    for(let i=0;i<count&&span;i++){const h=hash(i,seed);out[from+h%span]^=1<<(h>>>16&7);}return out;
  }
  const defaults=()=>({pattern:"bars",resolution:320,space:"601",decodeSpace:"same",range:"full",decodeRange:"same",bits:8,lumaQuant:1,chromaQuant:1,c1x:1,c1y:1,c2x:1,c2y:1,
    effect:"none",strength:55,effectMix:100,progressive:40,seed:1,corruption:0,generations:1,genMode:"cumulative",feedback:65,stages:[{codec:"jpeg",quality:60},{codec:"webp",quality:45}],
    mod:false,target:"quality1",shapeA:"sine",shapeB:"triangle",cyclesA:1,cyclesB:2,modMix:0,modLow:5,modHigh:95,modMode:"envelope",points:[{x:0,y:.15},{x:.33,y:.85},{x:.66,y:.35},{x:1,y:.15}],
    duration:4,fps:8,loop:"linked",output:"png",outputQuality:90,animFormat:"gif",videoCodec:"vp8",videoBitrate:1000,compare:"side",split:50,scope:"waveform",audioRate:22050,audioBits:8,audioChannels:"original",audioResample:"hold",audioCodec:"wav",audioBitrate:96});
  const targetDefs={quality1:[0,100],quality2:[0,100],quality3:[0,100],quality4:[0,100],generations:[1,8],bits:[1,8],lumaQuant:[1,64],chromaQuant:[1,64],c1x:[1,4],c1y:[1,4],c2x:[1,4],c2y:[1,4],strength:[0,100],effectMix:[0,100],progressive:[0,100],corruption:[0,100],feedback:[0,100],audioBits:[2,16]};
  const choices={pattern:patterns,resolution:[160,320,480,640],space:spaces,decodeSpace:["same",...spaces],range:["full","limited"],decodeRange:["same","full","limited"],c1x:[1,2,4],c1y:[1,2,4],c2x:[1,2,4],c2y:[1,2,4],effect:effects,genMode:["independent","cumulative","feedback"],target:Object.keys(targetDefs),shapeA:shapes,shapeB:shapes,modMode:["envelope","graph","steps"],loop:["linked","pingpong","continuous"],fps:[4,8,12,15,24],duration:[1,2,3,4,6,8],output:Object.keys(imageFormats),animFormat:["gif","apng","animated-webp","png-sequence","webm","mp4"],videoCodec:["vp8","vp9","avc"],compare:["side","split","difference"],scope:["waveform","vectorscope","parade","gamut"],audioRate:[4000,8000,11025,22050,44100,48000],audioChannels:["original","mono","stereo"],audioResample:["hold","linear","average"],audioCodec:["wav","opus-webm","opus-ogg","aac-mp4"]};
  const ranges={bits:[1,8],lumaQuant:[1,64],chromaQuant:[1,64],strength:[0,100],effectMix:[0,100],progressive:[0,100],seed:[0,99999],corruption:[0,100],generations:[1,8],feedback:[0,100],cyclesA:[1,8],cyclesB:[1,8],modMix:[0,100],modLow:[0,100],modHigh:[0,100],outputQuality:[0,100],videoBitrate:[100,5000],split:[0,100],audioBits:[2,16],audioBitrate:[16,256]};
  function validateSettings(input={}){
    const s=defaults();for(const [k,v] of Object.entries(input||{})){
      if(Object.hasOwn(choices,k)&&choices[k].includes(v))s[k]=v;
      else if(Object.hasOwn(ranges,k)&&Number.isFinite(v))s[k]=Math.round(clamp(v,...ranges[k]));
      else if(k==="mod"&&typeof v==="boolean")s[k]=v;
    }
    if(Array.isArray(input?.stages)){const stage=input.stages.slice(0,4).filter(x=>x&&formats.includes(x.codec)).map(x=>({codec:x.codec,quality:Number.isFinite(x.quality)?Math.round(clamp(x.quality,0,100)):60}));if(stage.length)s.stages=stage;}
    if(Array.isArray(input?.points)){const pts=input.points.slice(0,24).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)).map(p=>({x:clamp(p.x),y:clamp(p.y),...(p.handle&&Number.isFinite(p.handle.x)&&Number.isFinite(p.handle.y)?{handle:{x:clamp(p.handle.x,-1,1),y:clamp(p.handle.y,-1,1)}}:{})}));if(pts.length)s.points=pts;}
    return s;
  }
  function project(s){return {format:"heketrocera-compression-cabinet",version:1,settings:validateSettings(s)};}
  function readRecipe(data){if(data?.format!=="heketrocera-compression-cabinet"||data.version!==1||!data.settings||typeof data.settings!=="object")throw Error("Unsupported Compression Cabinet recipe.");return validateSettings(data.settings);}
  function wave(shape,p){const t=mod(p);return shape==="flat"?.5:shape==="square"?Number(t<.5):shape==="saw"?t:shape==="triangle"?1-Math.abs(2*t-1):(1-Math.cos(t*TAU))/2;}
  function modulation(s,p){
    if(s.modMode==="graph"||s.modMode==="steps"){
      const points=s.points.slice().sort((a,b)=>a.x-b.x),t=clamp(p===1?1:mod(p));
      if(!points.length)return .5;if(t<=points[0].x)return points[0].y;
      const i=points.findIndex(a=>a.x>t);if(i<0)return points.at(-1).y;
      const a=points[i-1],b=points[i];if(s.modMode==="steps")return a.y;
      const ax=clamp(a.x+(a.handle?.x||0),a.x,b.x),bx=clamp(b.x-(b.handle?.x||0),ax,b.x),ay=a.y+(a.handle?.y||0),by=b.y-(b.handle?.y||0);
      const cubic=(x,y,z,w,u)=>(1-u)**3*x+3*(1-u)**2*u*y+3*(1-u)*u*u*z+u**3*w;
      let lo=0,hi=1;for(let j=0;j<14;j++){const mid=(lo+hi)/2;if(cubic(a.x,ax,bx,b.x,mid)<t)lo=mid;else hi=mid;}
      return clamp(cubic(a.y,ay,by,b.y,(lo+hi)/2));
    }
    return wave(s.shapeA,p*s.cyclesA)*(1-s.modMix/100)+wave(s.shapeB,p*s.cyclesB)*s.modMix/100;
  }
  function effective(s,p){
    const out={...s,stages:s.stages.map(x=>({...x}))};if(!s.mod)return out;
    const [lo,hi]=targetDefs[s.target]||[0,100],v=Math.round(lo+(hi-lo)*(s.modLow+(s.modHigh-s.modLow)*modulation(s,p))/100);
    if(/^quality[1-4]$/.test(s.target)){const i=Number(s.target.at(-1))-1;if(out.stages[i])out.stages[i].quality=clamp(v,0,100);}else if(/^c[12][xy]$/.test(s.target))out[s.target]=v<2?1:v<3?2:4;else out[s.target]=clamp(v,lo,hi);
    return out;
  }
  function animationPlan(s,w,h){const leg=Math.round(s.duration*s.fps),count=leg*(s.loop==="pingpong"?2:1);return {leg,count,allowed:w*h*count<=MAX_FRAME_PIXELS&&w*h*count*s.generations<=100_000_000};}
  function animationPhase(i,plan,pingpong){const t=mod(i/plan.leg,pingpong?2:1);return pingpong&&t>1?2-t:t;}
  function generationInput(original,previous,mode,amount){return !previous||mode==="independent"?original:mode==="feedback"?blend(original,previous,amount/100):previous;}
  function encodeQoi(input){
    const {width:w,height:h,data}=input,n=size(w,h),out=new Uint8Array(14+n*5+8),dv=view(out);
    out.set([113,111,105,102]);dv.setUint32(4,w);dv.setUint32(8,h);out[12]=4;out[13]=0;
    let at=14,pr=0,pg=0,pb=0,pa=255,run=0;const index=new Uint8Array(256);
    const flush=()=>{if(run){out[at++]=0xc0|(run-1);run=0;}};
    for(let i=0;i<n*4;i+=4){
      const r=data[i],g=data[i+1],b=data[i+2],a=data[i+3];
      if(r===pr&&g===pg&&b===pb&&a===pa){run++;if(run===62||i===n*4-4)flush();continue;}flush();
      const u=((r*3+g*5+b*7+a*11)%64)*4;
      if(index[u]===r&&index[u+1]===g&&index[u+2]===b&&index[u+3]===a)out[at++]=u/4;
      else{index.set([r,g,b,a],u);
        const dr=((r-pr+128)&255)-128,dg=((g-pg+128)&255)-128,db=((b-pb+128)&255)-128,rg=dr-dg,bg=db-dg;
        if(a!==pa){out.set([255,r,g,b,a],at);at+=5;}
        else if(dr>=-2&&dr<=1&&dg>=-2&&dg<=1&&db>=-2&&db<=1)out[at++]=64|((dr+2)<<4)|((dg+2)<<2)|(db+2);
        else if(dg>=-32&&dg<=31&&rg>=-8&&rg<=7&&bg>=-8&&bg<=7){out[at++]=128|(dg+32);out[at++]=((rg+8)<<4)|(bg+8);}
        else{out.set([254,r,g,b],at);at+=4;}
      }pr=r;pg=g;pb=b;pa=a;
    }flush();out[at+7]=1;return out.slice(0,at+8);
  }
  function decodeQoi(b){
    if(b.length<22||!has(b,"qoif")||![3,4].includes(b[12])||b[13]>1)throw Error("Invalid QOI header.");
    const v=view(b),w=v.getUint32(4),h=v.getUint32(8),n=size(w,h),out=frame(w,h),index=new Uint8Array(256),last=b.length-8;
    if(!b.subarray(last).every((x,i)=>x===Number(i===7)))throw Error("Invalid QOI end marker.");
    let at=14,run=0,r=0,g=0,blue=0,a=255;
    const next=()=>{if(at>=last)throw Error("Truncated QOI pixel stream.");return b[at++];};
    for(let j=0,i=0;j<n;j++,i+=4){
      if(run)run--;else{
        const tag=next();if(tag===254){r=next();g=next();blue=next();}
        else if(tag===255){r=next();g=next();blue=next();a=next();}
        else if((tag&0xc0)===0){const u=(tag&63)*4;[r,g,blue,a]=index.subarray(u,u+4);}
        else if((tag&0xc0)===64){r=(r+((tag>>4&3)-2))&255;g=(g+((tag>>2&3)-2))&255;blue=(blue+((tag&3)-2))&255;}
        else if((tag&0xc0)===128){const dg=(tag&63)-32,t=next();r=(r+dg+(t>>4)-8)&255;g=(g+dg)&255;blue=(blue+dg+(t&15)-8)&255;}
        else{run=tag&63;if(run>n-j-1)throw Error("QOI run exceeds pixel count.");}
      }index.set([r,g,blue,a],((r*3+g*5+blue*7+a*11)%64)*4);out.data.set([r,g,blue,a],i);
    }if(at!==last)throw Error("Unexpected QOI trailing pixel data.");return out;
  }
  function encodePnm(input,codec){
    const {width:w,height:h,data}=input,mode=codec==="pbm"?4:codec==="pgm"?5:6,header=new TextEncoder().encode("P"+mode+"\n"+w+" "+h+"\n"+(mode===4?"":"255\n")),stride=mode===4?Math.ceil(w/8):w*(mode===6?3:1),out=new Uint8Array(header.length+stride*h);out.set(header);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,j=header.length+y*stride,l=(.299*data[i]+.587*data[i+1]+.114*data[i+2])*data[i+3]/255;
      if(mode===4){if(l<128)out[j+(x>>3)]|=128>>(x%8);}else if(mode===5)out[j+x]=byte(l);else for(let c=0;c<3;c++)out[j+x*3+c]=byte(data[i+c]*data[i+3]/255);
    }return out;
  }
  function decodePnm(b){
    let at=0;const ws=v=>[9,10,13,32].includes(v),skip=()=>{while(at<b.length){if(ws(b[at]))at++;else if(b[at]===35){while(at<b.length&&b[at]!==10)at++;}else break;}},token=()=>{skip();const begin=at;while(at<b.length&&!ws(b[at])&&b[at]!==35)at++;if(at===begin||at-begin>20)throw Error("Invalid Netpbm token.");return text(b,begin,at-begin);};
    const magic=token(),mode=Number(magic[1]);if(!/^P[1-6]$/.test(magic))throw Error("Invalid Netpbm format.");
    const w=Number(token()),h=Number(token()),n=size(w,h),max=mode===1||mode===4?1:Number(token());if(!Number.isInteger(max)||max<1||max>255)throw Error("Only 1–8 bit Netpbm samples are supported.");
    const out=frame(w,h);if(mode>=4){if(!ws(b[at]))throw Error("Missing Netpbm raster separator.");if(b[at++]===13&&b[at]===10)at++;}
    const stride=mode===4?Math.ceil(w/8):w*(mode===6?3:1);if(mode>=4&&b.length-at<stride*h)throw Error("Truncated Netpbm raster.");
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,j=at+y*stride;let rgb;
      if(mode===4){const v=b[j+(x>>3)]&(128>>(x%8))?0:255;rgb=[v,v,v];}
      else if(mode===5){const v=b[j+x]*255/max;rgb=[v,v,v];}
      else if(mode===6)rgb=[b[j+x*3]*255/max,b[j+x*3+1]*255/max,b[j+x*3+2]*255/max];
      else if(mode===3)rgb=Array.from({length:3},()=>Number(token())*255/max);
      else{const v=Number(token());rgb=Array(3).fill(mode===1?(v===1?0:255):v*255/max);}
      if(rgb.some(v=>!Number.isFinite(v)))throw Error("Invalid Netpbm sample.");out.data.set([...rgb,255],i);
    }return out;
  }
  function encodeTga(input){
    const {width:w,height:h,data}=input,n=size(w,h);if(w>65535||h>65535)throw Error("TGA dimensions too large.");const out=new Uint8Array(18+n*5),v=view(out);out[2]=10;v.setUint16(12,w,true);v.setUint16(14,h,true);out[16]=32;out[17]=0x28;
    const equal=(a,b)=>[0,1,2,3].every(c=>data[a*4+c]===data[b*4+c]);let at=18;
    const write=i=>{const p=i*4;out.set([data[p+2],data[p+1],data[p],data[p+3]],at);at+=4;};
    for(let i=0;i<n;){let run=1;while(run<128&&i+run<n&&equal(i,i+run))run++;
      if(run>1){out[at++]=0x80|(run-1);write(i);i+=run;}
      else {let count=1;while(count<128&&i+count<n&&!(i+count+1<n&&equal(i+count,i+count+1)))count++;out[at++]=count-1;for(let j=0;j<count;j++)write(i+j);i+=count;}
    }return out.slice(0,at);
  }
  function decodeTga(b){
    if(b.length<18||b[1]!==0||![2,10].includes(b[2])||![24,32].includes(b[16]))throw Error("Unsupported TGA header.");
    const v=view(b),w=v.getUint16(12,true),h=v.getUint16(14,true),n=size(w,h),out=frame(w,h),stride=b[16]/8,top=!!(b[17]&32),right=!!(b[17]&16);let at=18+b[0],i=0;
    const pixel=()=>{if(at+stride>b.length)throw Error("Truncated TGA raster.");const p=[b[at+2],b[at+1],b[at],stride===4?b[at+3]:255];at+=stride;return p;};
    const put=p=>{const x=i%w,y=Math.floor(i/w),j=((top?y:h-1-y)*w+(right?w-1-x:x))*4;out.data.set(p,j);i++;};
    while(i<n){if(b[2]===2){put(pixel());continue;}if(at>=b.length)throw Error("Truncated TGA packet.");const h=b[at++],count=(h&127)+1;if(count>n-i)throw Error("TGA packet exceeds image.");if(h&128){const p=pixel();for(let j=0;j<count;j++)put(p);}else for(let j=0;j<count;j++)put(pixel());}
    return out;
  }
  function encodePortable(input,codec){return codec==="qoi"?encodeQoi(input):codec==="tga"?encodeTga(input):["ppm","pgm","pbm"].includes(codec)?encodePnm(input,codec):null;}
  function decodePortable(bytes,codec){return codec==="qoi"?decodeQoi(bytes):codec==="tga"?decodeTga(bytes):["ppm","pgm","pbm"].includes(codec)?decodePnm(bytes):null;}
  function mutationBounds(bytes,codec){
    if(codec==="qoi")return [14,bytes.length-8];if(codec==="tga")return [18,bytes.length];if(["ppm","pgm","pbm"].includes(codec)){let i=0,n=0,target=codec==="pbm"?2:3;while(i<bytes.length&&n<target){if(bytes[i++]===10)n++;}return [i,bytes.length];}
    if(codec==="jpeg"){for(let i=2;i+4<bytes.length;i++)if(bytes[i]===255&&bytes[i+1]===218){const n=(bytes[i+2]<<8)|bytes[i+3];return [Math.min(bytes.length,i+2+n),Math.max(0,bytes.length-2)];}}
    return [Math.min(32,bytes.length),bytes.length];
  }
  function tone(kind,duration=4,rate=44100){const n=Math.round(clamp(duration,.25,MAX_AUDIO)*rate),data=new Float32Array(n);let phase=0;for(let i=0;i<n;i++){const f=kind==="sweep"?100*80**(i/Math.max(1,n-1)):440;phase+=TAU*f/rate;data[i]=.25*Math.sin(phase)*Math.min(1,i/200,(n-i)/200);}return {rate,channels:[data]};}
  function processAudio(input,s){
    const source=input.channels,rate=s.audioRate,n=Math.min(Math.round(source[0].length*rate/input.rate),MAX_AUDIO*rate),count=s.audioChannels==="mono"?1:s.audioChannels==="stereo"?2:Math.min(2,source.length),out=Array.from({length:count},()=>new Float32Array(n)),step=input.rate/rate;
    function sample(channel,k){const a=source[channel]||source[0],x=k*step,i=Math.floor(x);
      if(s.audioResample==="linear")return (a[Math.min(i,a.length-1)]||0)*(1-x+i)+(a[Math.min(i+1,a.length-1)]||0)*(x-i);
      if(s.audioResample==="average"&&step>1){let sum=0,c=0;for(let j=i;j<Math.min(a.length,i+step);j++){sum+=a[j];c++;}return c?sum/c:0;}
      return a[Math.min(i,a.length-1)]||0;}
    let scale=2**(s.audioBits-1);for(let k=0;k<n;k++){if(s.mod&&s.target==="audioBits"&&k%64===0)scale=2**(effective(s,k/Math.max(1,n-1)).audioBits-1);for(let c=0;c<count;c++){const v=count===1&&source.length>1?(sample(0,k)+sample(1,k))/2:sample(c,k);out[c][k]=clamp(Math.round(clamp(v,-1,1)*scale),-scale,scale-1)/scale;}}
    return {rate,channels:out};
  }
  function wav(input,bits=16){
    const channels=input.channels.length,n=input.channels[0].length,stride=bits===8?1:bits===24?3:2,length=n*channels*stride,bytes=new Uint8Array(44+length+(length&1)),v=view(bytes),ascii=(i,s)=>bytes.set(new TextEncoder().encode(s),i);
    ascii(0,"RIFF");v.setUint32(4,bytes.length-8,true);ascii(8,"WAVE");ascii(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,input.rate,true);v.setUint32(28,input.rate*channels*stride,true);v.setUint16(32,channels*stride,true);v.setUint16(34,stride*8,true);ascii(36,"data");v.setUint32(40,length,true);
    let pos=44;for(let i=0;i<n;i++)for(const ch of input.channels){const x=clamp(ch[i],-1,1);
      if(stride===1)bytes[pos++]=byte(x*128+128);else if(stride===2){v.setInt16(pos,Math.round(x*(x<0?32768:32767)),true);pos+=2;}
      else{const z=Math.round(x*(x<0?8388608:8388607));bytes[pos++]=z&255;bytes[pos++]=z>>8&255;bytes[pos++]=z>>16&255;}
    }return bytes;
  }
  function readWav(bytes){
    if(!has(bytes,"RIFF")||!has(bytes,"WAVE",8)||bytes.length<44)return null;const v=view(bytes);let fmt,data;
    for(let i=12;i+8<=bytes.length;){const tag=text(bytes,i,4),len=v.getUint32(i+4,true),at=i+8;if(at+len>bytes.length)throw Error("Truncated WAV chunk.");if(tag==="fmt "&&len>=16)fmt={type:v.getUint16(at,true),channels:v.getUint16(at+2,true),rate:v.getUint32(at+4,true),align:v.getUint16(at+12,true),bits:v.getUint16(at+14,true)};if(tag==="data")data={at,len};i=at+len+(len&1);}
    if(!fmt||!data||fmt.type!==1||![8,16,24,32].includes(fmt.bits)||fmt.channels<1||fmt.channels>2||fmt.rate<4000||fmt.rate>192000||fmt.align!==fmt.channels*fmt.bits/8)return null;
    const n=Math.min(Math.floor(data.len/fmt.align),fmt.rate*MAX_AUDIO),out=Array.from({length:fmt.channels},()=>new Float32Array(n)),stride=fmt.bits/8;
    for(let i=0;i<n;i++)for(let c=0;c<fmt.channels;c++){const p=data.at+i*fmt.align+c*stride,x=stride===1?(bytes[p]-128)/128:stride===2?v.getInt16(p,true)/32768:stride===3?((bytes[p]|bytes[p+1]<<8|bytes[p+2]<<16)<<8>>8)/8388608:v.getInt32(p,true)/2147483648;out[c][i]=x;}
    return {rate:fmt.rate,channels:out,sourceBits:fmt.bits,duration:data.len/(fmt.align*fmt.rate)};
  }
  function renderPatch(projectData,duration=4,rate=44100){
    // Original synthesis from imported patch settings; no recorded notes,
    // mic/loop samples or feedback measurements were stored in the JSON.
    const signal=projectData.format==="heketrocera-signal-toys",v=signal?projectData.values:null,c=projectData.controls||{},pad=projectData.pad||{},read=(k,d)=>c["data-pad-"+k]??d,n=Math.round(clamp(duration,.25,8)*rate),out=new Float32Array(n);
    const bpm=signal?v.bpm:Number(read("arp-bpm",120)),division=signal?Number(v.division):Number(read("arp-division",8)),arp=signal?v.arp:!!read("arp",false),step=60/bpm*(arp?4/division:.25),waveform=signal?v.wave:read("wave","sine"),volume=signal?v.volume:Number(read("volume",25))/100,
      key=Pad.manualKey(signal?v.key:read("manual-key","0:minor")),gate=(signal?v.gate:Number(read("arp-gate",72)))/100,ratio=signal?v.fmRatio:Number(read("fm-ratio",2)),fm=signal?v.fmIndex:Number(read("fm-index",2));
    let index=-1,frequency=440,cut=.6,phase=0,lp=0,pink=0,sustain=signal?v.sustain:Number(read("sustain",70))/100;
    for(let i=0;i<n;i++){const t=i/rate,newIndex=Math.floor(t/step);
      if(index!==newIndex){index=newIndex;const beat=t*bpm/60;
        if(signal){const effective=Signal.routed(projectData,Signal.signals(projectData,beat));frequency=Signal.noteFor(effective,index).frequency;cut=effective.cutoff;}
        else{const position=pad.surfaceMode==="graph"?(Pad.pathPosition(pad.pathPoints||[],mod(beat/Number(read("path-beats",4))),read("path-motion","trace"))||pad.position):pad.position,base=Pad.padNote(position?.x??.5,key,Number(read("octave",3)));frequency=(arp?Pad.arpNote(base,key,index,Number(read("arp-octaves",2)),read("arp-direction","up"),read("arp-pattern","triad"),Number(read("arp-steps",8))):base).frequency;cut=position?.y??.6;}
      }
      phase=mod(phase+frequency/rate);const p=phase,noise=hash(i,91)/0xffffffff*2-1;
      let value=waveform==="square"?(p<.5?1:-1):waveform==="triangle"?1-4*Math.abs(p-.5):waveform==="sawtooth"?2*p-1:waveform==="noise"?noise:waveform==="pink-noise"?(pink=.985*pink+.015*noise)*5:waveform==="fm"?Math.sin(TAU*p+Math.sin(TAU*p*ratio)*fm):Math.sin(TAU*p);
      const time=mod(t,step),on=arp?step*gate:step,attack=Math.min(on*.3,signal?v.attack:Number(read("attack",.02))),release=Math.min(.02,on*.3,signal?v.release:Number(read("release",.15))),
        env=Math.max(0,Math.min(1,time/Math.max(.001,attack),(on-time)/Math.max(.001,release))),alpha=1-Math.exp(-TAU*Math.min(rate*.45,Pad.cutoff(cut))/rate);
      lp+=alpha*(value-lp);out[i]=clamp((signal?v.filter:read("filter","lowpass"))==="highpass"?value-lp:lp,-1,1)*Math.min(.35,volume)*env*(.5+.5*sustain)*Math.min(1,i/128,(n-i)/128);
    }return {rate,channels:[out]};
  }
  return {MAX_PIXELS,MAX_FILE,MAX_AUDIO,MAX_FRAME_PIXELS,imageFormats,nativeMimes,portableMimes,patterns,spaces,spaceLabels,rangeLabels,formats,effects,choices,ranges,targetDefs,identify,size,frame,pattern,forward,inverse,planes,subsample,colourProcess,blend,difference,metrics,artefact,mutate,mutationBounds,defaults,validateSettings,project,readRecipe,wave,modulation,effective,animationPlan,animationPhase,generationInput,encodeQoi,decodeQoi,encodePnm,decodePnm,encodeTga,decodeTga,encodePortable,decodePortable,tone,processAudio,wav,readWav,renderPatch,clamp,mod};
});
