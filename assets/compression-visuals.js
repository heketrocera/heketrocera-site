/* Actual decoded coefficients, sample measurements and bytes, plus a deliberately
   simulated inter-frame prediction model. Raster output is shared with exports. */
(function(root,factory){
  const common=typeof module==="object"&&module.exports,api=factory(common?require("./compression-engine.js"):root.CompressionEngine);
  if(common)module.exports=api;else root.CompressionVisuals=api;
})(typeof window==="object"?window:globalThis,function(C){
  "use strict";
  const {clamp,frame,mod}=C;
  const audioViews=["spectrogram","spectrum","difference-wave","audio-bits","packet-map","audio-generations","bytes"],imageViews=["dct","image-bits","bytes","temporal-map","image-generations"];
  const labels={spectrogram:"Original / processed / residual spectrogram",spectrum:"Frequency energy comparison","difference-wave":"Original / processed / null waveform","audio-bits":"Signed 16-bit PCM bitplanes","packet-map":"Packet and displacement map","audio-generations":"Audio encoding generations",dct:"8 × 8 luma DCT · original / processed","image-bits":"Image bitplane · original / processed",bytes:"Encoded byte map","temporal-map":"Simulated reference-frame map","image-generations":"Image encoding generations"};
  const describe={spectrogram:"Three stacked time-frequency maps: original, processed, residual. Bottom of each strip is DC; top is Nyquist. Common −90 to 0 dB scale.",spectrum:"Energy averaged across the measured clip. Original gold, processed cyan, residual rust. Common linear frequency and logarithmic energy axes.","difference-wave":"Original, reconstructed and the sample-aligned residual, top to bottom. Identical time and amplitude scales.","audio-bits":"Rows are signed PCM bits 15–0 (two’s complement); columns follow time. Upper half original, lower half processed. This is an inspection representation, not the codec's own bit allocation.","packet-map":"Gold: retained. Cyan: displaced buffer. Rust: lost packet, concealed according to the selected mode. Last generation only.","audio-generations":"Each column is a generation. Gold bar: compressed byte count relative to the largest stage; red bar: RMS error (relative scale).",dct:"DCT of the selected 8 × 8 luma block before and after processing. Shared logarithmic magnitude scale; brighter cells retain stronger coefficients. This measures decoded pixels, not the encoder's internal quantisation table.","image-bits":"The selected channel and bit of the original (left) and decoded image (right). White means 1; black means 0.",bytes:"Each pixel shows a sampled encoded byte. Intensity is byte value; rust marks an actually mutated byte when the clean stream is available. No inference of discarded bytes.","temporal-map":"Each tile describes the simulated inter-frame model: gold = refreshed; cyan = reference; rust = displaced or repeated. This is not a native motion-vector parser.","image-generations":"Each column is one generation. Gold bar: encoded size; red bar: decoded pixel RMS error, relative to the highest error."};
  function resolveView(s,medium){const allowed=medium==="audio"?audioViews:imageViews;return allowed.includes(s.visualiser)?s.visualiser:medium==="audio"?"spectrogram":"dct";}
  const palette=(name,v)=>{
    v=clamp(v);if(name==="mono")return [v*255,v*255,v*255];if(name==="cyan")return [12+v*105,14+v*222,19+v*236];if(name==="thermal")return [Math.min(255,v*510),clamp((v-.2)*1.7)*255,clamp((v-.7)*3.3)*255];return [13+v*242,11+v*206,8+v*137];
  };
  const base=(w,h)=>{const f=frame(w,h);for(let i=0;i<f.data.length;i+=4){f.data[i]=11;f.data[i+1]=9;f.data[i+2]=6;f.data[i+3]=255;}return f;};
  function pixel(f,x,y,c){x=Math.floor(x);y=Math.floor(y);if(x<0||y<0||x>=f.width||y>=f.height)return;const i=(y*f.width+x)*4;f.data[i]=c[0];f.data[i+1]=c[1];f.data[i+2]=c[2];}
  function rect(f,x,y,w,h,c){for(let yy=Math.max(0,Math.floor(y));yy<Math.min(f.height,Math.ceil(y+h));yy++)for(let xx=Math.max(0,Math.floor(x));xx<Math.min(f.width,Math.ceil(x+w));xx++)pixel(f,xx,yy,c);}
  function line(f,x,y,x2,y2,c){const n=Math.max(1,Math.ceil(Math.hypot(x2-x,y2-y)));for(let i=0;i<=n;i++)pixel(f,x+(x2-x)*i/n,y+(y2-y)*i/n,c);}
  const gold=[231,192,119],cyan=[104,209,226],rust=[219,93,68],gray=[60,48,34],white=[246,229,185];
  const db=v=>clamp((10*Math.log10(Math.max(1e-12,v))+90)/90);
  function waveform(f,a,y0,h,color){
    const n=a.channels[0].length,w=f.width;line(f,0,y0+h/2,w-1,y0+h/2,gray);
    for(let x=0;x<w;x++){const start=Math.floor(x*n/w),end=Math.max(start+1,Math.floor((x+1)*n/w));let lo=1,hi=-1;for(let i=start;i<Math.min(n,end);i++){const v=a.channels[0][i];lo=Math.min(lo,v);hi=Math.max(hi,v);}line(f,x,y0+(1-clamp(hi,-1,1))*(h-2)/2,x,y0+(1-clamp(lo,-1,1))*(h-2)/2,color);}
  }
  function coeffs(f,x,y){const w=f.width,h=f.height,atX=Math.min(Math.max(0,Math.floor(x*w/8)*8),Math.max(0,w-8)),atY=Math.min(Math.max(0,Math.floor(y*h/8)*8),Math.max(0,h-8)),out=new Float64Array(64),values=new Float64Array(64);
    for(let j=0;j<8;j++)for(let i=0;i<8;i++){const k=(Math.min(h-1,atY+j)*w+Math.min(w-1,atX+i))*4;values[j*8+i]=.299*f.data[k]+.587*f.data[k+1]+.114*f.data[k+2]-128;}
    for(let v=0;v<8;v++)for(let u=0;u<8;u++){let sum=0;for(let j=0;j<8;j++)for(let i=0;i<8;i++)sum+=values[j*8+i]*Math.cos((2*i+1)*u*Math.PI/16)*Math.cos((2*j+1)*v*Math.PI/16);out[v*8+u]=sum*(u?1:Math.SQRT1_2)*(v?1:Math.SQRT1_2)/4;}
    return out;
  }
  function imageValue(f,x,y,ch){const i=(y*f.width+x)*4;return ch==="luma"?Math.round(.299*f.data[i]+.587*f.data[i+1]+.114*f.data[i+2]):f.data[i+({red:0,green:1,blue:2,alpha:3}[ch]??0)];}
  function render(view,result,s,phase=0,w=320,h=192,point={x:.5,y:.5},animate=false){
    const f=base(w,h),pal=v=>palette(s.visualiserPalette,v),r=result,third=Math.floor(h/3);
    if(!r)return f;
    if(view==="spectrogram"){
      const keys=["original","processed","residual"];for(let b=0;b<3;b++){
        const spec=r.spectra[keys[b]];if(!spec)continue;
        for(let y=0;y<third-1;y++)for(let x=0;x<w;x++){const k=Math.floor((1-y/(third-1))*(spec.bins-1)),t=Math.floor(x/w*spec.columns);pixel(f,x,b*third+y,pal(db(spec.values[t*spec.bins+k])));}
      }if(animate)line(f,phase*(w-1),0,phase*(w-1),h-1,white);
    }else if(view==="spectrum"){
      for(let i=1;i<5;i++)line(f,0,h*i/5,w,h*i/5,gray);
      for(const [key,color] of [["original",gold],["processed",cyan],["residual",rust]]){const spec=r.spectra[key];let lx=0,ly=h-1;for(let x=0;x<w;x++){const k=Math.floor(x/w*spec.bins),y=(1-db(spec.energy[k]))*(h-1);if(x)line(f,lx,ly,x,y,color);lx=x;ly=y;}}
    }else if(view==="difference-wave"){
      waveform(f,r.original,0,third,gold);waveform(f,r.aligned||r.processed,third,third,cyan);waveform(f,r.residual,2*third,third,rust);if(animate)line(f,phase*(w-1),0,phase*(w-1),h-1,white);
    }else if(view==="audio-bits"){
      for(let b=0;b<2;b++){const a=(b?r.aligned||r.processed:r.original).channels[0],span=animate?Math.min(a.length,4096):a.length,offset=animate?Math.round(phase*Math.max(0,a.length-span)):0;
        for(let y=0;y<h/2;y++)for(let x=0;x<w;x++){const bit=15-Math.min(15,Math.floor(y/(h/2)*16)),sample=clamp(Math.round(a[Math.min(a.length-1,offset+Math.floor(x/w*span))]*32768),-32768,32767)&65535;pixel(f,x,Math.floor(b*h/2+y),sample&(1<<bit)?pal(1):pal(.03));}}
    }else if(view==="packet-map"||view==="temporal-map"){
      const map=view==="packet-map"?r.packetMap:r.temporal?.map;if(!map?.length)return f;
      const cols=view==="temporal-map"?r.temporal.cols:Math.min(32,Math.max(1,Math.ceil(Math.sqrt(map.length*w/h)))),rows=Math.ceil(map.length/cols);
      for(let i=0;i<map.length;i++){const x=(i%cols)*w/cols,y=Math.floor(i/cols)*h/rows,kind=map[i];rect(f,x,y,Math.max(1,w/cols-1),Math.max(1,h/rows-1),kind===2?rust:kind===1?cyan:gold);}
      if(animate&&view==="packet-map"){const i=Math.min(map.length-1,Math.floor(phase*map.length)),x=(i%cols)*w/cols,y=Math.floor(i/cols)*h/rows;rect(f,x,y,Math.max(1,w/cols-1),2,white);}
    }else if(view==="bytes"){
      const bytes=r.stream?.bytes,clean=r.stream?.clean;if(!bytes?.length)return f;
      const tile=3,cols=Math.ceil(w/tile),rows=Math.ceil(h/tile),m=cols*rows,span=animate?Math.min(bytes.length,m):bytes.length,offset=animate?Math.floor(phase*Math.max(0,bytes.length-span)):0;
      for(let i=0;i<m;i++){const at=Math.min(bytes.length-1,offset+Math.floor(i/m*span)),v=bytes[at],changed=clean&&clean[at]!==v;rect(f,(i%cols)*tile,Math.floor(i/cols)*tile,tile,tile,changed?rust:pal(v/255));}
    }else if(view==="dct"){
      const a=coeffs(r.original,point.x,point.y),b=coeffs(r.processed,point.x,point.y),peak=Math.max(1,...a.map(Math.abs),...b.map(Math.abs)),cell=Math.min(Math.floor((w/2-4)/8),Math.floor((h-4)/8)),top=Math.floor((h-8*cell)/2);
      for(let z=0;z<2;z++){const src=z?b:a,x0=Math.floor(z*w/2+(w/2-8*cell)/2);for(let i=0;i<64;i++){const v=Math.log1p(Math.abs(src[i]))/Math.log1p(peak);rect(f,x0+(i%8)*cell,top+Math.floor(i/8)*cell,cell-1,cell-1,pal(v));}}
    }else if(view==="image-bits"){
      const bit=s.visualBit;for(let b=0;b<2;b++){const image=b?r.processed:r.original;for(let y=0;y<h;y++)for(let x=0;x<w/2;x++){const val=imageValue(image,Math.min(image.width-1,Math.floor(x/(w/2)*image.width)),Math.min(image.height-1,Math.floor(y/h*image.height)),s.visualChannel);pixel(f,Math.floor(x+b*w/2),y,val&(1<<bit)?pal(1):pal(0));}}
    }else if(view.endsWith("-generations")){
      const log=r.log||[],maxBytes=Math.max(1,...log.map(x=>x.bytes||0)),maxError=Math.max(1e-7,...log.map(x=>x.err||0)),col=w/Math.max(1,log.length);
      for(let i=0;i<log.length;i++){const x=i*col,bytes=(log[i].bytes||0)/maxBytes,error=(log[i].err||0)/maxError;rect(f,x+2,h-4-bytes*(h-10),Math.max(1,col/2-3),bytes*(h-10),gold);rect(f,x+col/2,h-4-error*(h-10),Math.max(1,col/2-3),error*(h-10),rust);}
      if(animate){const i=Math.min(log.length-1,Math.floor(phase*log.length));if(i>=0)rect(f,i*col,0,col,2,white);}
    }return f;
  }
  function hash(i,s){let n=Math.imul(i+1,0x9e3779b1)^Math.imul(s+1,0x85ebca6b);n=Math.imul(n^(n>>>16),0x7feb352d);return ((n^(n>>>15))>>>0)/4294967296;}
  function temporal(input,s,history={},index=0){
    const w=input.width,h=input.height,block=s.temporalBlock,cols=Math.ceil(w/block),rows=Math.ceil(h/block),map=new Uint8Array(cols*rows);
    if(!s.temporalOn){history.reference=null;history.previous=null;return {frame:input,map,cols,rows,keyframe:true,loss:0};}
    if(history.reference?.width!==w||history.reference?.height!==h){history.reference=null;history.previous=null;}
    const refresh=!history.reference||index%s.keyframeInterval===0&&hash(index,s.seed+31)>=s.keyframeLoss/100;
    if(refresh){history.reference=frame(w,h,input.data);history.previous=history.reference;return {frame:input,map,cols,rows,keyframe:true,loss:0};}
    const ref=history.reference,previous=history.previous||ref,out=frame(w,h,input.data),
      drop=hash(index,s.seed+71)<s.frameDrop/100,duplicate=hash(index,s.seed+123)<s.frameDuplicate/100;
    if(drop||duplicate){out.data.set(previous.data);map.fill(2);}
    else {
      for(let k=0;k<map.length;k++){
        if(hash(k,s.seed+index*57)>=s.temporalStrength/100)continue;
        map[k]=s.temporalMode==="displace"?2:1;const bx=(k%cols)*block,by=Math.floor(k/cols)*block,
          dx=s.temporalMode==="freeze"?0:Math.round(s.motionX*(.5+hash(k,s.seed+22))),dy=s.temporalMode==="freeze"?0:Math.round(s.motionY*(.5+hash(k,s.seed+62)));
        for(let y=by;y<Math.min(h,by+block);y++)for(let x=bx;x<Math.min(w,bx+block);x++){
          const i=(y*w+x)*4,j=(mod(y+dy,h)*w+mod(x+dx,w))*4;
          for(let c=0;c<4;c++)out.data[i+c]=s.temporalMode==="predict"?clamp(ref.data[j+c]+(input.data[i+c]-previous.data[i+c])*.25,0,255):ref.data[j+c];
        }
      }
    }
    history.previous=out;return {frame:out,map,cols,rows,keyframe:false,loss:map.filter(v=>v!==0).length/Math.max(1,map.length)};
  }
  // Compact parameter diagrams, not measurements of the source. Axes are
  // expressed in normalized units and rendered into a fixed SVG viewBox.
  function parameterChart(kind,s,patch,audio){
    const result={main:[],reference:[],aux:[],markers:[],caption:"",left:"",right:""},xy=(x,y)=>[12+296*clamp(x),110-100*clamp(y)],
      line=(points)=>points.map(([x,y],i)=>(i?"L":"M")+xy(x,y).map(v=>v.toFixed(2)).join(" ")).join(" "),
      sampled=(fn,n=160)=>Array.from({length:n+1},(_,i)=>[i/n,fn(i/n)]),
      hz=v=>Math.round(v).toLocaleString("en-GB")+" Hz";
    if(kind==="adsr"&&patch){
      const e=C.patchProfile(patch,s),a=e.attack/e.step,d=e.decay/e.step,g=e.gateOff/e.step,r=e.release/e.step;
      result.main=e.gateOff>0?[[0,e.attack>0?0:1],[a,1],[a+d,e.sustain],[g,e.sustain],[g+r,0],[1,0]]:[[0,0],[1,0]];
      result.markers=[[g,0],[g,1]];result.left="0 ms";result.right=Math.round(e.step*1000)+" ms";
      result.caption=(s.patchEnvelopeOverride?"Override":"Imported patch")+" · A "+Math.round(e.attack*1000)+" ms · D "+Math.round(e.decay*1000)+" ms · S "+Math.round(e.sustain*100)+"% · R "+Math.round(e.release*1000)+" ms · fitted to note step.";
    }else if(kind==="filter"&&patch){
      const e=C.patchProfile(patch,s),alpha=1-Math.exp(-2*Math.PI*e.cutoff/e.rate),lo=20,hi=e.rate/2,f=x=>lo*(hi/lo)**x;
      result.main=sampled(x=>{const omega=2*Math.PI*f(x)/e.rate,p=1-alpha,den=Math.sqrt(1+p*p-2*p*Math.cos(omega));return e.filter==="highpass"?p*Math.sqrt(2-2*Math.cos(omega))/Math.max(1e-9,den):alpha/Math.max(1e-9,den);});
      if(e.cutoff>=lo)result.markers=[[Math.log(e.cutoff/lo)/Math.log(hi/lo),0],[Math.log(e.cutoff/lo)/Math.log(hi/lo),1]];
      result.left="20 Hz";result.right=hz(hi);result.caption="Initial "+e.filter+" · cutoff "+hz(e.cutoff)+" · logarithmic frequency, linear gain. Routed cutoff may move.";
    }else if(kind==="quantisation"){
      const scale=2**(s.audioBits-1),q=x=>(clamp(Math.round((2*x-1)*scale),-scale,scale-1)/scale+1)/2;
      result.reference=[[0,0],[1,1]];result.main=[[0,q(0)]];
      if(scale<=128){for(let k=-scale+1;k<scale;k++){const x=(1+(k-.5)/scale)/2;result.main.push([x,(1+(k-1)/scale)/2],[x,(1+k/scale)/2]);}result.main.push([1,q(1)]);}
      else result.main=sampled(q,256);
      result.left="−1 in";result.right="+1 in";result.caption=s.audioBits+"-bit signed PCM · "+(scale*2).toLocaleString("en-GB")+" levels · output amplitude vertically; gold = quantised, dashed = ideal. Fine steps are below display resolution.";
    }else if(kind==="spectrum"){
      const nyquist=s.audioRate/2,wet=s.spectralOn?s.spectralMix/100:0,low=clamp(s.spectralLow/nyquist),high=clamp(s.spectralHigh/nyquist),dry=1-wet;
      result.reference=[[0,1],[1,1]];result.main=s.spectralLow>Math.min(nyquist,s.spectralHigh)?[[0,dry],[1,dry]]:[[0,low===0?1:dry],[low,low===0?1:dry],[low,1],[high,1],[high,high===1?1:dry],[1,high===1?1:dry]];
      result.left="0 Hz";result.right=hz(nyquist);result.caption=(s.spectralOn?"FFT passband · "+hz(s.spectralLow)+" – "+hz(s.spectralHigh)+" · "+s.spectralMix+"% wet":"Bypassed")+" · gain vertically; excludes signal-dependent magnitude quantisation and freeze.";
    }else if(kind==="compressor"){
      const y=db=>clamp((db+60)/60);
      result.reference=[[0,y(-60)],[1,y(0)]];result.main=sampled(x=>{const db=x*60-60;return y(s.dynamicsOn?Math.min(0,db+audio.compressorGain(db,s.dynamicsThreshold,s.dynamicsRatio,s.dynamicsKnee)+s.dynamicsMakeup):db);});
      const t=(s.dynamicsThreshold+60)/60;result.markers=[[t,0],[t,1]];
      result.left="−60 dB in";result.right="0 dB in";result.caption=(s.dynamicsOn?s.dynamicsRatio+":1 · threshold "+s.dynamicsThreshold+" dB · knee "+s.dynamicsKnee+" dB · make-up +"+s.dynamicsMakeup+" dB":"Bypassed")+" · steady-state output (−60 to 0 dB; peak clipped at 0 dB).";
    }else if(kind==="dynamics-time"){
      const attack=s.dynamicsAttack,release=s.dynamicsRelease,on=attack*3,total=on+release*4,depth=s.dynamicsOn?Math.max(0,-audio.compressorGain(0,s.dynamicsThreshold,s.dynamicsRatio,s.dynamicsKnee)):0,max=Math.max(1,depth);
      result.reference=[[0,1],[0,1-depth/max],[on/total,1-depth/max],[on/total,1],[1,1]];
      result.main=sampled(x=>{const t=x*total;return 1-(t<on?depth*(1-Math.exp(-t/attack)):depth*(1-Math.exp(-on/attack))*Math.exp(-(t-on)/release))/max;});
      result.left="0 ms";result.right=Math.round(total)+" ms";result.caption="Gain reduction vertically, from 0 dB (top) to target (bottom), for a 0 dBFS test pulse · attack "+attack+" ms · release "+release+" ms · "+depth.toFixed(1)+" dB target. "+(s.dynamicsOn?"":"Bypassed.");
    }else if(kind==="chroma"){
      // Show the spatial support of each chroma sample; 8×4 full-resolution pixels.
      const cells=(sx,sy,base)=>{let p="";for(let y=0;y<4;y+=sy)for(let x=0;x<8;x+=sx){const a=xy(x/8,base-y/10),b=xy(Math.min(8,x+sx)/8,base-Math.min(4,y+sy)/10);p+="M"+(a[0]+1)+" "+(a[1]+1)+"H"+(b[0]-1)+"V"+(b[1]-1)+"H"+(a[0]+1)+"Z ";}return p;};
      result.main=cells(s.c1x,s.c1y,1);result.aux=cells(s.c2x,s.c2y,.5);result.left="8 × 4 luma pixels";result.right="Ch. 2 / Ch. 3";
      result.caption="Gold: channel 2 ("+(32/(s.c1x*s.c1y))+" samples). Cyan: channel 3 ("+(32/(s.c2x*s.c2y))+" samples). Each rectangle averages its covered pixel block.";
    }else if(kind==="colour-quant"){
      const step=Math.max(s.lumaQuant>1?s.lumaQuant:0,s.bits<8?255/(2**s.bits-1):0),q=x=>step?Math.round(x*255/step)*step/255:x,span=["ycocg","yuv"].includes(s.space)?510:255,cstep=Math.max(s.chromaQuant>1?s.chromaQuant:0,s.bits<8?span/(2**s.bits-1):0),origin=s.space==="rgb"||span===510?0:128,
        cq=x=>{const value=x*span-(span===510?255:0);return cstep?(Math.round((value-origin)/cstep)*cstep+origin+(span===510?255:0))/span:x;};
      result.reference=[[0,0],[1,1]];result.main=sampled(q,256);result.aux=sampled(cq,256);result.left="Min input";result.right="Max input";result.caption="Gold: first-channel quantisation; cyan: colour-difference channels. "+s.bits+" bit · steps "+s.lumaQuant+" / "+s.chromaQuant+". Nominal output range; decoded RGB can differ.";
    }
    for(const k of ["main","reference","aux","markers"])if(Array.isArray(result[k]))result[k]=line(result[k]);
    return result;
  }
  return {audioViews,imageViews,labels,describe,resolveView,render,coeffs,temporal,parameterChart};
});
