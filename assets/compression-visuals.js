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
  return {audioViews,imageViews,labels,describe,resolveView,render,coeffs,temporal};
});
