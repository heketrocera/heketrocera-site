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
  const imageFormats={jpeg:"JPEG",png:"PNG",webp:"WebP",qoi:"QOI",ppm:"PPM",pgm:"PGM",pbm:"PBM",tga:"TGA (RLE)",pcx:"PCX (RLE RGB)",rgbe:"Radiance RGBE",gif:"GIF (indexed)"};
  const nativeMimes={jpeg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif"};
  const portableMimes={qoi:"image/qoi",ppm:"image/x-portable-pixmap",pgm:"image/x-portable-graymap",pbm:"image/x-portable-bitmap",tga:"image/x-tga",pcx:"image/x-pcx",rgbe:"image/vnd.radiance"};
  const formats=["none",...Object.keys(imageFormats)];
  const patterns=["bars","gradient","chroma","zone","noise","alpha","tone","sweep","synth"];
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
    if(has(b,"#?RADIANCE")||has(b,"#?RGBE"))return result("image","RGBE","Radiance RGBE");
    if(b.length>=128&&b[0]===10&&[0,2,3,4,5].includes(b[1])&&b[2]===1&&b[3]===8&&[1,3].includes(b[65]))return result("image","PCX","RLE");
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
  function bitplaneImage(input,s){
    if(s.imageBitMode==="off")return input;const out=frame(input.width,input.height,input.data),mask=1<<s.imageBitIndex;
    const apply=x=>s.imageBitMode==="keep"?x&mask:x&~mask,channel={red:0,green:1,blue:2,alpha:3}[s.imageBitChannel];
    for(let i=0;i<out.data.length;i+=4){
      if(channel!==undefined)out.data[i+channel]=apply(out.data[i+channel]);
      else {const v=Math.round(.299*out.data[i]+.587*out.data[i+1]+.114*out.data[i+2]),delta=apply(v)-v;for(let c=0;c<3;c++)out.data[i+c]=clamp(out.data[i+c]+delta,0,255);}
    }return out;
  }
  function blend(a,b,mix){const o=frame(a.width,a.height);for(let i=0;i<o.data.length;i++)o.data[i]=a.data[i]*(1-mix)+b.data[i]*mix;return o;}
  // Inspection uses the working raster's original coordinates, not a
  // resampled screenshot. Keep the same crop for both decoded images.
  function detailRegion(width,height,point,zoom){
    const z=clamp(zoom,1,32),w=Math.max(1,Math.round(width/z)),h=Math.max(1,Math.round(height/z));
    const px=Math.min(width-1,Math.floor(clamp(point.x)*width)),py=Math.min(height-1,Math.floor(clamp(point.y)*height));
    return {x:clamp(px-Math.floor(w/2),0,width-w),y:clamp(py-Math.floor(h/2),0,height-h),width:w,height:h};
  }
  function cropFrame(input,region){
    const {x,y,width,height}=region;if(x===0&&y===0&&width===input.width&&height===input.height)return input;
    const out=frame(width,height);for(let row=0;row<height;row++){const start=((y+row)*input.width+x)*4;out.data.set(input.data.subarray(start,start+width*4),row*width*4);}return out;
  }
  // Match object-fit:contain, including any letterboxing in tall images.
  function monitorPoint(width,height,rect,clientX,clientY){
    const scale=Math.min(rect.width/width,rect.height/height);if(!(scale>0))return null;
    const w=width*scale,h=height*scale,left=rect.left+(rect.width-w)/2,top=rect.top+(rect.height-h)/2;
    const x=(clientX-left)/w,y=(clientY-top)/h;if(x<0||x>1||y<0||y>1)return null;return {x,y};
  }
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
    duration:4,fps:8,loop:"linked",output:"png",outputQuality:90,animFormat:"gif",videoCodec:"vp8",videoBitrate:1000,compare:"side",split:50,detailEnabled:true,detailZoom:4,scope:"waveform",audioRate:22050,audioBits:8,audioChannels:"original",audioResample:"hold",audioCodec:"wav",audioBitrate:96,
    patchWave:"original",patchTranspose:0,patchCutoff:100,patchLevel:100,patchFm:100,patchSpeed:100,patchEnvelopeOverride:false,patchAttack:40,patchDecay:150,patchSustain:65,patchRelease:120,audioBitMode:"off",audioBitIndex:7,imageBitMode:"off",imageBitIndex:3,imageBitChannel:"luma",audioStages:1,audioStage1:"pcm16",audioStage2:"mulaw",audioStage3:"ima",audioStage4:"alaw",audioGenerations:1,audioGenMode:"cumulative",audioFeedback:65,audioLoop:false,residualGain:2,
    spectralOn:false,spectralBits:8,spectralLow:0,spectralHigh:24000,spectralFreeze:0,freezePoint:25,spectralMix:100,
    packetOn:false,packetLoss:20,packetMs:40,packetConceal:"repeat",bufferShift:0,midSideOn:false,midBits:12,sideBits:6,
    dynamicsOn:false,dynamicsThreshold:-18,dynamicsRatio:4,dynamicsKnee:6,dynamicsAttack:10,dynamicsRelease:120,dynamicsMakeup:0,
    visualiser:"auto",visualBit:3,visualChannel:"luma",visualiserFormat:"apng",visualiserPalette:"gold",
    temporalOn:false,temporalMode:"predict",keyframeInterval:12,keyframeLoss:0,temporalStrength:45,temporalBlock:16,motionX:12,motionY:0,frameDrop:0,frameDuplicate:0,
    batchCount:1000,batchResolution:64,batchAudioMs:250,batchEffects:false,batchImageCodec:"chain",batchAudioCodec:"chain",batchQuality:60,route1Source:"off",route1Target:"strength",route1Depth:100,route2Source:"off",route2Target:"audioBits",route2Depth:100});
  const targetDefs={batchQuality:[0,100],quality1:[0,100],quality2:[0,100],quality3:[0,100],quality4:[0,100],generations:[1,8],bits:[1,8],lumaQuant:[1,64],chromaQuant:[1,64],c1x:[1,4],c1y:[1,4],c2x:[1,4],c2y:[1,4],strength:[0,100],effectMix:[0,100],progressive:[0,100],corruption:[0,100],feedback:[0,100],audioBits:[2,16],audioBitIndex:[0,15],imageBitIndex:[0,7],audioRate:[1000,48000],audioGenerations:[1,8],spectralBits:[2,16],spectralLow:[0,12000],spectralHigh:[500,24000],spectralFreeze:[0,100],spectralMix:[0,100],packetLoss:[0,100],bufferShift:[0,100],midBits:[2,16],sideBits:[2,16],temporalStrength:[0,100],frameDrop:[0,100],motionX:[-64,64],motionY:[-64,64],keyframeLoss:[0,100]};
  const choices={pattern:patterns,resolution:[160,320,480,640],space:spaces,decodeSpace:["same",...spaces],range:["full","limited"],decodeRange:["same","full","limited"],c1x:[1,2,4],c1y:[1,2,4],c2x:[1,2,4],c2y:[1,2,4],effect:effects,genMode:["independent","cumulative","feedback"],target:Object.keys(targetDefs),shapeA:shapes,shapeB:shapes,modMode:["envelope","graph","steps"],loop:["linked","pingpong","continuous"],fps:[4,8,12,15,24],duration:[1,2,3,4,6,8],output:Object.keys(imageFormats),animFormat:["gif","apng","animated-webp","png-sequence","webm","mp4"],videoCodec:["vp8","vp9","avc"],compare:["side","split","difference"],scope:["waveform","vectorscope","parade","gamut"],audioRate:[4000,8000,11025,22050,44100,48000],audioChannels:["original","mono","stereo"],audioResample:["hold","linear","average"],audioCodec:["wav","opus-webm","opus-ogg","aac-mp4"]};
  const audioStageChoices=["none","pcm8","pcm16","pcm24","mulaw","alaw","ima","dpcm"];
  const measurementSources=["off","audioError","audioSpectralLoss","audioRatio","audioPacketLoss","imageError","imageRatio","imageBytes","imagePacketLoss"];
  const measurementTargets=["strength","bits","lumaQuant","chromaQuant","c1x","c1y","c2x","c2y","generations","temporalStrength","frameDrop","audioBits","audioGenerations","spectralBits","spectralFreeze","spectralMix","packetLoss","bufferShift","midBits","sideBits"];
  Object.assign(choices,{batchImageCodec:["chain",...Object.keys(imageFormats),"ycocg-png"],batchAudioCodec:["chain",...audioStageChoices.filter(x=>x!=="none")],batchResolution:[16,32,64,128,160,320,480,640],audioBitMode:["off","keep","remove"],imageBitMode:["off","keep","remove"],imageBitChannel:["luma","red","green","blue","alpha"],patchWave:["original","sine","square","triangle","sawtooth","fm","noise","pink-noise"],audioStage1:audioStageChoices,audioStage2:audioStageChoices,audioStage3:audioStageChoices,audioStage4:audioStageChoices,
    audioGenMode:["independent","cumulative","feedback"],packetConceal:["mute","repeat","interpolate"],
    visualiser:["auto","spectrogram","spectrum","difference-wave","audio-bits","packet-map","audio-generations","dct","image-bits","bytes","temporal-map","image-generations"],
    visualChannel:["luma","red","green","blue","alpha"],visualiserFormat:["apng","gif"],visualiserPalette:["gold","thermal","mono","cyan"],
    temporalMode:["predict","freeze","displace"],temporalBlock:[8,16,32,64],route1Source:measurementSources,route2Source:measurementSources,route1Target:measurementTargets,route2Target:measurementTargets});
  choices.audioCodec.push("mulaw","alaw","ima");
  const ranges={bits:[1,8],lumaQuant:[1,64],chromaQuant:[1,64],strength:[0,100],effectMix:[0,100],progressive:[0,100],seed:[0,99999],corruption:[0,100],generations:[1,8],feedback:[0,100],cyclesA:[1,8],cyclesB:[1,8],modMix:[0,100],modLow:[0,100],modHigh:[0,100],outputQuality:[0,100],videoBitrate:[100,5000],split:[0,100],detailZoom:[1,32],audioBits:[2,16],audioBitrate:[16,256],batchCount:[1,1000000],batchQuality:[0,100],patchAttack:[0,1000],patchDecay:[0,1500],patchSustain:[0,100],patchRelease:[0,2000],batchAudioMs:[20,8000],audioBitIndex:[0,15],imageBitIndex:[0,7],patchTranspose:[-24,24],patchCutoff:[0,200],patchLevel:[0,200],patchFm:[0,200],patchSpeed:[25,200],audioStages:[1,4],audioGenerations:[1,8],audioFeedback:[0,100],residualGain:[1,8],
    spectralBits:[2,16],spectralLow:[0,12000],spectralHigh:[500,24000],spectralFreeze:[0,100],freezePoint:[0,100],spectralMix:[0,100],
    packetLoss:[0,100],packetMs:[5,250],bufferShift:[0,100],midBits:[2,16],sideBits:[2,16],dynamicsThreshold:[-60,0],dynamicsRatio:[1,20],dynamicsKnee:[0,24],dynamicsAttack:[1,200],dynamicsRelease:[10,1000],dynamicsMakeup:[0,12],
    visualBit:[0,7],keyframeInterval:[1,48],keyframeLoss:[0,100],temporalStrength:[0,100],motionX:[-64,64],motionY:[-64,64],frameDrop:[0,100],frameDuplicate:[0,100],route1Depth:[-100,100],route2Depth:[-100,100]};
  function validateSettings(input={}){
    const s=defaults();for(const [k,v] of Object.entries(input||{})){
      if(Object.hasOwn(choices,k)&&choices[k].includes(v))s[k]=v;
      else if(Object.hasOwn(ranges,k)&&Number.isFinite(v))s[k]=Math.round(clamp(v,...ranges[k]));
      else if(["mod","audioLoop","spectralOn","packetOn","midSideOn","dynamicsOn","temporalOn","batchEffects","patchEnvelopeOverride","detailEnabled"].includes(k)&&typeof v==="boolean")s[k]=v;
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
  function routeSettings(s,measurements,medium){
    const out={...s};for(let i=1;i<=2;i++){
      const source=s["route"+i+"Source"],target=s["route"+i+"Target"],depth=s["route"+i+"Depth"]/100,value=measurements[source];
      if(source==="off"||!Number.isFinite(value)||!depth)continue;
      const isAudio=/^(audio|spectral|packet|buffer|midBits|sideBits)/.test(target);
      if((medium==="audio")!==isAudio)continue;
      const [lo,hi]=targetDefs[target]||ranges[target]||[0,100],mapped=lo+(hi-lo)*(depth<0?1-clamp(value):clamp(value));
      let v=Math.round(out[target]*(1-Math.abs(depth))+mapped*Math.abs(depth));if(/^c[12][xy]$/.test(target))v=v<2?1:v<3?2:4;
      out[target]=clamp(v,lo,hi);
    }return out;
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
  function encodePcx(input){
    const {width:w,height:h,data}=input;size(w,h);if(w>65534||h>65535)throw Error("PCX dimensions exceed header range.");
    const stride=(w+1)&~1,header=new Uint8Array(128),v=view(header);header.set([10,5,1,8]);v.setUint16(8,w-1,true);v.setUint16(10,h-1,true);v.setUint16(12,72,true);v.setUint16(14,72,true);header[65]=3;v.setUint16(66,stride,true);v.setUint16(68,1,true);v.setUint16(70,w,true);v.setUint16(72,h,true);
    const out=new Uint8Array(128+h*stride*6),row=new Uint8Array(stride);out.set(header);let at=128;
    for(let y=0;y<h;y++)for(let c=0;c<3;c++){
      for(let x=0;x<w;x++)row[x]=data[(y*w+x)*4+c];if(stride>w)row[w]=0;
      for(let x=0;x<stride;){let n=1;while(x+n<stride&&row[x+n]===row[x]&&n<63)n++;if(n>1||row[x]>=192)out[at++]=192|n;out[at++]=row[x];x+=n;}
    }return out.slice(0,at);
  }
  function decodePcx(bytes){
    if(bytes.length<128||bytes[0]!==10||bytes[2]!==1||bytes[3]!==8||![1,3].includes(bytes[65]))throw Error("Unsupported PCX header (8-bit indexed or 24-bit RGB only).");
    const v=view(bytes),w=v.getUint16(8,true)-v.getUint16(4,true)+1,h=v.getUint16(10,true)-v.getUint16(6,true)+1,n=bytes[65],stride=v.getUint16(66,true);size(w,h);if(stride<w||stride>Math.max(w+4096,8192)||(stride*n*h)>MAX_PIXELS*6)throw Error("Invalid PCX scanline.");
    const end=n===1?bytes.length-769:bytes.length;if(n===1&&(end<128||bytes[end]!==12))throw Error("Missing PCX indexed palette.");
    let at=128;const f=frame(w,h),row=new Uint8Array(stride*n);for(let y=0;y<h;y++){
      for(let x=0;x<row.length;){if(at>=end)throw Error("Truncated PCX raster.");const marker=bytes[at++],run=marker>=192?marker&63:1;if(!run||x+run>row.length)throw Error("Invalid PCX run.");if(marker>=192&&at>=end)throw Error("Truncated PCX run.");const val=marker>=192?bytes[at++]:marker;row.fill(val,x,x+run);x+=run;}
      for(let x=0;x<w;x++){const i=(y*w+x)*4;for(let c=0;c<3;c++)f.data[i+c]=n===1?bytes[end+1+row[x]*3+c]:row[c*stride+x];f.data[i+3]=255;}
    }return f;
  }
  const toLinear=x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;},toSrgb=x=>byte(255*(x<=.0031308?x*12.92:1.055*Math.max(0,x)**(1/2.4)-.055));
  function encodeRgbe(input){
    const {width:w,height:h,data}=input;size(w,h);const header=new TextEncoder().encode("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y "+h+" +X "+w+"\n"),rle=w>=8&&w<=32767,out=new Uint8Array(header.length+h*(w*4+(rle?4+4*Math.ceil(w/128):0))),row=new Uint8Array(w*4);out.set(header);let at=header.length;
    for(let y=0;y<h;y++){
      for(let x=0;x<w;x++){const i=(y*w+x)*4,r=toLinear(data[i]),g=toLinear(data[i+1]),b=toLinear(data[i+2]),peak=Math.max(r,g,b);if(peak<1e-32){row.fill(0,x*4,x*4+4);continue;}const e=Math.floor(Math.log2(peak))+1,scale=256/2**e;row.set([Math.floor(r*scale),Math.floor(g*scale),Math.floor(b*scale),e+128],x*4);}
      if(rle){out.set([2,2,w>>8,w&255],at);at+=4;for(let c=0;c<4;c++)for(let x=0;x<w;){const n=Math.min(128,w-x);out[at++]=n;for(let j=0;j<n;j++)out[at++]=row[(x+j)*4+c];x+=n;}}
      else{out.set(row,at);at+=row.length;}
    }return out.slice(0,at);
  }
  function decodeRgbe(bytes){
    let at=0;const readLine=()=>{const start=at;while(at<bytes.length&&bytes[at]!==10&&at-start<4096)at++;if(at>=bytes.length||bytes[at]!==10)throw Error("Invalid Radiance header.");const val=text(bytes,start,at-start).trim();at++;return val;};
    if(!["#?RADIANCE","#?RGBE"].includes(readLine()))throw Error("Invalid Radiance magic.");let format=false,ended=false;
    for(let i=0;i<128;i++){const line=readLine();if(line==="FORMAT=32-bit_rle_rgbe")format=true;if(!line){ended=true;break;}}
    if(!format||!ended)throw Error("Unsupported Radiance format.");const match=/^([+-])Y (\d+) ([+-])X (\d+)$/.exec(readLine());if(!match)throw Error("Unsupported Radiance orientation.");
    const w=Number(match[4]),h=Number(match[2]);size(w,h);const f=frame(w,h),row=new Uint8Array(w*4),read=()=>{if(at>=bytes.length)throw Error("Truncated Radiance raster.");return bytes[at++];};
    for(let y=0;y<h;y++){
      if(w>=8&&w<=32767&&bytes[at]===2&&bytes[at+1]===2&&((bytes[at+2]<<8)|bytes[at+3])===w){
        at+=4;for(let c=0;c<4;c++)for(let x=0;x<w;){const marker=read(),run=marker>128?marker-128:marker;if(!run||x+run>w)throw Error("Invalid RGBE run.");if(marker>128){const val=read();for(let j=0;j<run;j++)row[(x+j)*4+c]=val;}else for(let j=0;j<run;j++)row[(x+j)*4+c]=read();x+=run;}
      }else{if(at+w*4>bytes.length)throw Error("Truncated flat RGBE raster.");row.set(bytes.subarray(at,at+w*4));at+=w*4;}
      for(let x=0;x<w;x++){const i=( (match[1]==="-"?y:h-1-y)*w+(match[3]==="+"?x:w-1-x))*4,p=x*4,e=row[p+3],scale=e?2**(e-136):0;for(let c=0;c<3;c++)f.data[i+c]=toSrgb(row[p+c]*scale);f.data[i+3]=255;}
    }return f;
  }
  function encodePortable(input,codec){return codec==="qoi"?encodeQoi(input):codec==="tga"?encodeTga(input):codec==="pcx"?encodePcx(input):codec==="rgbe"?encodeRgbe(input):["ppm","pgm","pbm"].includes(codec)?encodePnm(input,codec):null;}
  function decodePortable(bytes,codec){return codec==="qoi"?decodeQoi(bytes):codec==="tga"?decodeTga(bytes):codec==="pcx"?decodePcx(bytes):codec==="rgbe"?decodeRgbe(bytes):["ppm","pgm","pbm"].includes(codec)?decodePnm(bytes):null;}
  function mutationBounds(bytes,codec){
    if(codec==="qoi")return [14,bytes.length-8];if(codec==="pcx")return [128,bytes.length];if(codec==="rgbe"){let lines=0,i=0;while(i<bytes.length&&lines<4)if(bytes[i++]===10)lines++;return [i,bytes.length];}if(codec==="tga")return [18,bytes.length];if(["ppm","pgm","pbm"].includes(codec)){let i=0,n=0,target=codec==="pbm"?2:3;while(i<bytes.length&&n<target){if(bytes[i++]===10)n++;}return [i,bytes.length];}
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
  // Select a bounded, sample-aligned range without copying the entire track.
  function audioRange(total,rate,start=0,duration=MAX_AUDIO){
    const n=Math.min(total,Math.max(1,Math.round(clamp(Number.isFinite(duration)?duration:MAX_AUDIO,0,MAX_AUDIO)*rate)));
    const first=clamp(Math.round((Number.isFinite(start)?start:0)*rate),0,total-n);
    return {first,n};
  }
  function readWav(bytes,start=0,duration=MAX_AUDIO){
    if(!has(bytes,"RIFF")||!has(bytes,"WAVE",8)||bytes.length<44)return null;const v=view(bytes);let fmt,data;
    for(let i=12;i+8<=bytes.length;){const tag=text(bytes,i,4),len=v.getUint32(i+4,true),at=i+8;if(at+len>bytes.length)throw Error("Truncated WAV chunk.");if(tag==="fmt "&&len>=16)fmt={type:v.getUint16(at,true),channels:v.getUint16(at+2,true),rate:v.getUint32(at+4,true),align:v.getUint16(at+12,true),bits:v.getUint16(at+14,true)};if(tag==="data")data={at,len};i=at+len+(len&1);}
    if(!fmt||!data||fmt.type!==1||![8,16,24,32].includes(fmt.bits)||fmt.channels<1||fmt.channels>2||fmt.rate<4000||fmt.rate>192000||fmt.align!==fmt.channels*fmt.bits/8)return null;
    const total=Math.floor(data.len/fmt.align),{first,n}=audioRange(total,fmt.rate,start,duration),out=Array.from({length:fmt.channels},()=>new Float32Array(n)),stride=fmt.bits/8;
    for(let i=0;i<n;i++)for(let c=0;c<fmt.channels;c++){const p=data.at+(first+i)*fmt.align+c*stride,x=stride===1?(bytes[p]-128)/128:stride===2?v.getInt16(p,true)/32768:stride===3?((bytes[p]|bytes[p+1]<<8|bytes[p+2]<<16)<<8>>8)/8388608:v.getInt32(p,true)/2147483648;out[c][i]=x;}
    return {rate:fmt.rate,channels:out,sourceBits:fmt.bits,duration:total/fmt.rate,start:first/fmt.rate};
  }
  function batchStages(s,medium){
    if(medium==="audio")return s.batchAudioCodec&&s.batchAudioCodec!=="chain"?[s.batchAudioCodec]:Array.from({length:s.audioStages},(_,i)=>s["audioStage"+(i+1)]).filter(x=>x!=="none");
    return s.batchImageCodec&&s.batchImageCodec!=="chain"?[{codec:s.batchImageCodec,quality:s.batchQuality}]:s.stages.filter(x=>x.codec!=="none");
  }
  // Two opaque RGB pixels hold each RGBA pixel's exact reversible YCoCg
  // components, including both signed chroma high bits and original alpha.
  // The encoded container is ordinary PNG, not a FLIF bitstream.
  function packYCoCg(input){
    const result=frame(input.width*2,input.height);
    for(let i=0,j=0;i<input.data.length;i+=4,j+=8){
      const [y,co,cg]=forward(input.data[i],input.data[i+1],input.data[i+2],"ycocg"),a=co+255,b=cg+255;
      result.data.set([y,a&255,b&255,255,input.data[i+3],(a>>8)|((b>>8)<<1),0,255],j);
    }return result;
  }
  function unpackYCoCg(input){
    if(input.width%2)throw Error("Invalid packed YCoCg width.");
    const result=frame(input.width/2,input.height);
    for(let i=0,j=0;i<result.data.length;i+=4,j+=8){
      const d=input.data,h=d[j+5];if(h>3||d[j+6]!==0||d[j+3]!==255||d[j+7]!==255)throw Error("Invalid packed YCoCg data.");
      const rgb=inverse(d[j],d[j+1]+256*(h&1)-255,d[j+2]+256*(h>>1)-255,"ycocg");
      if(rgb.some(v=>v<0||v>255))throw Error("Invalid packed YCoCg colour.");
      result.data.set([...rgb,d[j+4]],i);
    }return result;
  }
  // A note is retriggered at each rendered step. Fit the ADSR into that
  // step, preserving the attack/decay ratio and leaving room for release.
  function patchProfile(projectData={},overrides={},rate=44100){
    const signal=projectData.format==="heketrocera-signal-toys",v=projectData.values||{},c=projectData.controls||{},pad=projectData.pad||{},read=(k,d)=>c["data-pad-"+k]??d;
    const bpm=(signal?v.bpm:Number(read("arp-bpm",120)))*(overrides.patchSpeed??100)/100,arp=signal?v.arp:!!read("arp",false),division=signal?Number(v.division):Number(read("arp-division",8)),step=60/bpm*(arp?4/division:.25),gate=clamp((signal?v.gate:Number(read("arp-gate",72)))/100);
    const requested=overrides.patchEnvelopeOverride?[overrides.patchAttack/1000,overrides.patchDecay/1000,overrides.patchSustain/100,overrides.patchRelease/1000]:[signal?v.attack:Number(read("attack",.04)),signal?v.decay:Number(read("decay",.18)),signal?v.sustain:Number(read("sustain",65))/100,signal?v.release:Number(read("release",.3))];
    const [a,d,s,r]=requested,release=arp&&gate===0?0:Math.min(r,step*.8),gateOff=Math.min(arp?step*gate:step,step-release),scale=a+d>gateOff?gateOff/(a+d):1,attack=a*scale,decay=d*scale;
    const pos=pad.surfaceMode==="graph"?(Pad.pathPosition(pad.pathPoints||[],0,read("path-motion","trace"))||pad.position):pad.position;
    const cut=signal?Signal.routed(projectData,Signal.signals(projectData,0)).cutoff:pos?.y??.6,cutoff=Math.min(rate*.45,Pad.cutoff(cut)*(overrides.patchCutoff??100)/100);
    return {step,attack,decay,sustain:clamp(s),release,gateOff,requested,cutoff,rate,filter:signal?v.filter:read("filter","lowpass")};
  }
  function patchEnvelopeValue(e,t){
    if(t<0||t>=e.step||e.gateOff<=0)return 0;
    if(t<e.attack)return t/e.attack;
    if(t<e.attack+e.decay)return 1-(1-e.sustain)*(t-e.attack)/e.decay;
    if(t<e.gateOff)return e.sustain;
    return e.release>0?e.sustain*clamp(1-(t-e.gateOff)/e.release):0;
  }
  function renderPatch(projectData,duration=4,rate=44100,overrides={}){
    // Original synthesis from imported patch settings; no recorded notes,
    // mic/loop samples or feedback measurements were stored in the JSON.
    const signal=projectData.format==="heketrocera-signal-toys",v=signal?projectData.values:null,c=projectData.controls||{},pad=projectData.pad||{},read=(k,d)=>c["data-pad-"+k]??d,n=Math.round(clamp(duration,.25,8)*rate),out=new Float32Array(n);
    const bpm=(signal?v.bpm:Number(read("arp-bpm",120)))*(overrides.patchSpeed??100)/100,division=signal?Number(v.division):Number(read("arp-division",8)),arp=signal?v.arp:!!read("arp",false),step=60/bpm*(arp?4/division:.25),waveform=overrides.patchWave&&overrides.patchWave!=="original"?overrides.patchWave:signal?v.wave:read("wave","sine"),volume=signal?v.volume:Number(read("volume",25))/100,
      key=Pad.manualKey(signal?v.key:read("manual-key","0:minor")),gate=(signal?v.gate:Number(read("arp-gate",72)))/100,ratio=signal?v.fmRatio:Number(read("fm-ratio",2)),fm=(signal?v.fmIndex:Number(read("fm-index",2)))*(overrides.patchFm??100)/100;
    const envelope=patchProfile(projectData,overrides,rate);let index=-1,frequency=440,cut=.6,phase=0,lp=0,pink=0;
    for(let i=0;i<n;i++){const t=i/rate,newIndex=Math.floor(t/step);
      if(index!==newIndex){index=newIndex;const beat=t*bpm/60;
        if(signal){const effective=Signal.routed(projectData,Signal.signals(projectData,beat));frequency=Signal.noteFor(effective,index).frequency;cut=effective.cutoff;}
        else{const position=pad.surfaceMode==="graph"?(Pad.pathPosition(pad.pathPoints||[],mod(beat/Number(read("path-beats",4))),read("path-motion","trace"))||pad.position):pad.position,base=Pad.padNote(position?.x??.5,key,Number(read("octave",3)));frequency=(arp?Pad.arpNote(base,key,index,Number(read("arp-octaves",2)),read("arp-direction","up"),read("arp-pattern","triad"),Number(read("arp-steps",8))):base).frequency;cut=position?.y??.6;}
      }
      phase=mod(phase+Math.min(rate*.45,frequency*2**((overrides.patchTranspose??0)/12))/rate);const p=phase,noise=hash(i,91)/0xffffffff*2-1;
      let value=waveform==="square"?(p<.5?1:-1):waveform==="triangle"?1-4*Math.abs(p-.5):waveform==="sawtooth"?2*p-1:waveform==="noise"?noise:waveform==="pink-noise"?(pink=.985*pink+.015*noise)*5:waveform==="fm"?Math.sin(TAU*p+Math.sin(TAU*p*ratio)*fm):Math.sin(TAU*p);
      const env=patchEnvelopeValue(envelope,mod(t,step)),alpha=1-Math.exp(-TAU*Math.min(rate*.45,Pad.cutoff(cut)*(overrides.patchCutoff??100)/100)/rate);
      lp+=alpha*(value-lp);out[i]=clamp((signal?v.filter:read("filter","lowpass"))==="highpass"?value-lp:lp,-1,1)*Math.min(.35,volume*(overrides.patchLevel??100)/100)*env*Math.min(1,i/128,(n-i)/128);
    }return {rate,channels:[out]};
  }
  return {MAX_PIXELS,MAX_FILE,MAX_AUDIO,MAX_FRAME_PIXELS,imageFormats,nativeMimes,portableMimes,patterns,spaces,spaceLabels,rangeLabels,formats,effects,choices,ranges,targetDefs,measurementSources,measurementTargets,routeSettings,identify,size,frame,pattern,forward,inverse,planes,subsample,colourProcess,bitplaneImage,blend,detailRegion,cropFrame,monitorPoint,difference,metrics,artefact,mutate,mutationBounds,defaults,validateSettings,project,readRecipe,wave,modulation,effective,animationPlan,animationPhase,generationInput,encodeQoi,decodeQoi,encodePnm,decodePnm,encodeTga,decodeTga,encodePcx,decodePcx,encodeRgbe,decodeRgbe,encodePortable,decodePortable,tone,processAudio,wav,audioRange,readWav,batchStages,packYCoCg,unpackYCoCg,patchProfile,patchEnvelopeValue,renderPatch,clamp,mod};
});
