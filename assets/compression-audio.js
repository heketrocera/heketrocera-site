/* Local PCM, G.711, IMA ADPCM and experimental spectral/packet processing.
   All operations are deterministic and use decoded user or procedural PCM. */
(function(root,factory){
  const common=typeof module==="object"&&module.exports,api=factory(common?require("./compression-engine.js"):root.CompressionEngine);
  if(common)module.exports=api;else root.CompressionAudio=api;
})(typeof window==="object"?window:globalThis,function(C){
  "use strict";
  const {clamp,mod}=C,TAU=2*Math.PI;
  const names={none:"No codec",pcm8:"8-bit PCM",pcm16:"16-bit PCM",pcm24:"24-bit PCM",mulaw:"G.711 μ-law",alaw:"G.711 A-law",ima:"IMA ADPCM",dpcm:"DPCM · laboratory 4-bit"};
  const portable=["mulaw","alaw","ima"],stages=Object.keys(names);
  const copy=a=>({rate:a.rate,channels:a.channels.map(ch=>new Float32Array(ch))});
  const sample=x=>clamp(Math.round(x*32768),-32768,32767);
  function muEncode(x){
    const pcm=sample(x),sign=pcm<0?128:0,v=Math.min(32635,Math.abs(pcm))+132;
    let exponent=7;for(let m=0x4000;exponent>0&&!(v&m);m>>=1)exponent--;
    return (~(sign|exponent<<4|(v>>(exponent+3)&15)))&255;
  }
  function muDecode(code){const n=(~code)&255,t=((n&15)<<3)+132;return ((n&128)?132-(t<<((n>>4)&7)):(t<<((n>>4)&7))-132)/32768;}
  function aEncode(x){
    let pcm=sample(x),mask=pcm>=0?0xd5:0x55;if(pcm<0)pcm=-pcm-1;
    let exponent=0;for(let v=pcm>>8;v;v>>=1)exponent++;
    exponent=Math.min(exponent,7);
    const m=exponent===0?(pcm>>4)&15:(pcm>>(exponent+3))&15;
    return ((exponent<<4)|m)^mask;
  }
  function aDecode(code){const a=code^0x55,seg=(a&112)>>4;let t=(a&15)<<4;t=seg===0?t+8:seg===1?t+264:(t+264)<<(seg-1);return ((a&128)?t:-t)/32768;}
  const stepTable=[7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767];
  const indexTable=[-1,-1,-1,-1,2,4,6,8];
  function imaStep(state,nibble){
    const step=stepTable[state.index],delta=(step>>3)+((nibble&1)?step>>2:0)+((nibble&2)?step>>1:0)+((nibble&4)?step:0);
    state.pred=clamp(state.pred+((nibble&8)?-delta:delta),-32768,32767);state.index=clamp(state.index+indexTable[nibble&7],0,88);
    return state.pred;
  }
  function imaCode(state,value){
    let delta=value-state.pred,n=delta<0?8:0;if(delta<0)delta=-delta;let step=stepTable[state.index];if(delta>=step){n|=4;delta-=step;}step>>=1;if(delta>=step){n|=2;delta-=step;}step>>=1;if(delta>=step)n|=1;imaStep(state,n);return n;
  }
  function riff(format,rate,ch,align,bits,samples,payload,samplesPerBlock=0){
    const fmtSize=format===17?20:18,offset=12+8+fmtSize+12+8,bytes=new Uint8Array(offset+payload.length+(payload.length&1)),v=new DataView(bytes.buffer),str=(i,s)=>{for(let j=0;j<s.length;j++)bytes[i+j]=s.charCodeAt(j);};
    str(0,"RIFF");v.setUint32(4,bytes.length-8,true);str(8,"WAVE");str(12,"fmt ");v.setUint32(16,fmtSize,true);v.setUint16(20,format,true);v.setUint16(22,ch,true);v.setUint32(24,rate,true);v.setUint32(28,format===17?Math.round(rate*align/samplesPerBlock):rate*align,true);v.setUint16(32,align,true);v.setUint16(34,bits,true);v.setUint16(36,format===17?2:0,true);if(format===17)v.setUint16(38,samplesPerBlock,true);
    const f=20+fmtSize;str(f,"fact");v.setUint32(f+4,4,true);v.setUint32(f+8,samples,true);str(f+12,"data");v.setUint32(f+16,payload.length,true);bytes.set(payload,offset);return bytes;
  }
  function encode(audio,codec){
    const ch=audio.channels.length,n=audio.channels[0].length;if(ch<1||ch>2||!n||n>C.MAX_AUDIO*192000)throw Error("Invalid audio bounds");
    if(/^pcm(8|16|24)$/.test(codec))return C.wav(audio,Number(codec.slice(3)));
    if(codec==="mulaw"||codec==="alaw"){
      const fn=codec==="mulaw"?muEncode:aEncode,payload=new Uint8Array(ch*n);
      for(let i=0;i<n;i++)for(let c=0;c<ch;c++)payload[i*ch+c]=fn(audio.channels[c][i]);
      return riff(codec==="mulaw"?7:6,audio.rate,ch,ch,8,n,payload);
    }
    if(codec==="ima"){
      const align=256*ch,spb=505,blocks=Math.ceil(n/spb),payload=new Uint8Array(blocks*align),dv=new DataView(payload.buffer),indices=new Array(ch).fill(0);
      for(let b=0;b<blocks;b++){
        const pos=b*spb,at=b*align,states=[];
        for(let c=0;c<ch;c++){const pred=sample(audio.channels[c][pos]);dv.setInt16(at+c*4,pred,true);payload[at+c*4+2]=indices[c];states.push({pred,index:indices[c]});}
        let out=at+4*ch;
        for(let off=1;off<spb;off+=8)for(let c=0;c<ch;c++){
          const channel=audio.channels[c],state=states[c];
          for(let j=0;j<8;j+=2){const a=imaCode(state,sample(channel[Math.min(n-1,pos+off+j)])),b=imaCode(state,sample(channel[Math.min(n-1,pos+off+j+1)]));payload[out++]=a|(b<<4);}
        }
        states.forEach((s,c)=>indices[c]=s.index);
      }
      return riff(17,audio.rate,ch,align,4,n,payload,spb);
    }
    if(codec==="dpcm"){
      // Deliberately private format: fixed signed 4-bit differences at 1/32 full scale.
      const data=new Uint8Array(Math.ceil(n*ch/2)),last=new Float64Array(ch);
      let k=0;for(let i=0;i<n;i++)for(let c=0;c<ch;c++,k++){const q=clamp(Math.round((audio.channels[c][i]-last[c])*32),-8,7);last[c]=clamp(last[c]+q/32,-1,1);data[k>>1]|=(q&15)<<((k&1)*4);}return data;
    }
    throw Error("Unsupported audio codec");
  }
  function readWav(bytes,start=0,duration=C.MAX_AUDIO){
    const tag=(i,s)=>bytes.length>=i+s.length&&Array.from(s,(c,j)=>bytes[i+j]===c.charCodeAt(0)).every(Boolean);
    if(!tag(0,"RIFF")||!tag(8,"WAVE"))return null;
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let fmt=null,data=null,fact=null;
    for(let i=12;i+8<=bytes.length;){const n=v.getUint32(i+4,true),at=i+8;if(at+n>bytes.length)throw Error("Truncated WAV chunk");
      if(tag(i,"fmt ")&&n>=16)fmt={format:v.getUint16(at,true),ch:v.getUint16(at+2,true),rate:v.getUint32(at+4,true),align:v.getUint16(at+12,true),bits:v.getUint16(at+14,true),spb:n>=20?v.getUint16(at+18,true):0};
      if(tag(i,"fact")&&n>=4)fact=v.getUint32(at,true);if(tag(i,"data"))data=bytes.subarray(at,at+n);i=at+n+(n&1);
    }
    if(!fmt||!data||![6,7,17].includes(fmt.format))return null;
    const {format,ch,rate,align,bits,spb}=fmt;if(ch<1||ch>2||rate<4000||rate>192000||!align)throw Error("Unsupported WAV channel or rate");
    if(format!==17){
      if(align!==ch||bits!==8)throw Error("Invalid G.711 framing");
      const count=Math.min(Math.floor(data.length/ch),fact??Infinity),{first,n}=C.audioRange(count,rate,start,duration),channels=Array.from({length:ch},()=>new Float32Array(n)),fn=format===7?muDecode:aDecode;
      for(let i=0;i<n;i++)for(let c=0;c<ch;c++)channels[c][i]=fn(data[(first+i)*ch+c]);
      return {rate,channels,sourceBits:8,duration:count/rate,start:first/rate,sourceCodec:format===7?"G.711 μ-law":"G.711 A-law"};
    }
    if(bits!==4||align<4*ch||(align-4*ch)%(4*ch)!==0||spb!==1+(align-4*ch)*2/ch)throw Error("Invalid IMA ADPCM block geometry");
    const total=Math.min(Math.floor(data.length/align)*spb,fact??Infinity),{first,n}=C.audioRange(total,rate,start,duration),channels=Array.from({length:ch},()=>new Float32Array(n)),d=new DataView(data.buffer,data.byteOffset,data.byteLength);
    for(let b=Math.floor(first/spb);n&&b*spb<first+n;b++){
      const at=b*align,states=[];for(let c=0;c<ch;c++){const pred=d.getInt16(at+c*4,true),index=data[at+c*4+2];if(index>88)throw Error("Invalid IMA ADPCM index");states.push({pred,index});if(b*spb>=first)channels[c][b*spb-first]=pred/32768;}
      let i=at+4*ch;for(let off=1;off<spb;off+=8)for(let c=0;c<ch;c++)for(let j=0;j<8;j+=2){
        const packed=data[i++],state=states[c];for(let k=0;k<2;k++){const val=imaStep(state,(packed>>(k*4))&15),p=b*spb+off+j+k-first;if(p>=0&&p<n)channels[c][p]=val/32768;}
      }
    }
    return {rate,channels,sourceBits:4,duration:total/rate,start:first/rate,sourceCodec:"IMA ADPCM"};
  }
  function decode(bytes,codec,template){
    if(/^pcm/.test(codec))return C.readWav(bytes);
    if(codec==="dpcm"){let k=0;const last=new Float64Array(template.channels.length),out=copy(template);for(let i=0;i<out.channels[0].length;i++)for(let c=0;c<out.channels.length;c++,k++){const nib=(bytes[k>>1]>>((k&1)*4))&15;last[c]=clamp(last[c]+(nib>7?nib-16:nib)/32,-1,1);out.channels[c][i]=last[c];}return out;}
    return readWav(bytes);
  }
  function fft(re,im,inverse=false){
    const n=re.length;
    for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
    for(let len=2;len<=n;len*=2){const ang=(inverse?1:-1)*TAU/len,cs=Math.cos(ang),sn=Math.sin(ang);
      for(let i=0;i<n;i+=len){let wr=1,wi=0;for(let j=0;j<len/2;j++){const a=i+j,b=a+len/2,rr=wr*re[b]-wi*im[b],ii=wr*im[b]+wi*re[b];re[b]=re[a]-rr;im[b]=im[a]-ii;re[a]+=rr;im[a]+=ii;const t=wr*cs-wi*sn;wi=wr*sn+wi*cs;wr=t;}}
    }if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n;}
  }
  const fftSize=512,window=Float64Array.from({length:fftSize},(_,i)=>Math.sin(Math.PI*(i+.5)/fftSize));
  function windowFFT(ch,start,re,im){im.fill(0);for(let j=0;j<re.length;j++)re[j]=(ch[start+j]||0)*window[j];fft(re,im);}
  function parameter(s,key,p){return s.mod&&s.target===key?C.effective(s,p)[key]:s[key];}
  function spectral(audio,s){
    if(!s.spectralOn||s.spectralMix===0)return audio;
    const n=audio.channels[0].length,N=fftSize,hop=N/2,out=copy(audio),re=new Float64Array(N),im=new Float64Array(N),frozen=new Float64Array(N/2+1);
    for(let c=0;c<audio.channels.length;c++){
      const src=audio.channels[c],dst=new Float64Array(n),weight=new Float64Array(n);
      windowFFT(src,Math.round(clamp(s.freezePoint/100)*(n-1))-hop,re,im);for(let k=0;k<=N/2;k++)frozen[k]=Math.hypot(re[k],im[k]);
      for(let at=-hop;at<n;at+=hop){
        windowFFT(src,at,re,im);let peak=0;const p=clamp((at+hop)/Math.max(1,n-1));
        const bits=parameter(s,"spectralBits",p),low=parameter(s,"spectralLow",p),high=parameter(s,"spectralHigh",p),freeze=parameter(s,"spectralFreeze",p)/100,mix=parameter(s,"spectralMix",p)/100;
        for(let k=0;k<=N/2;k++)peak=Math.max(peak,Math.hypot(re[k],im[k]));
        const quantum=bits<16?peak/(2**bits-1):0;
        for(let k=0;k<=N/2;k++){
          const magnitude=Math.hypot(re[k],im[k]),hz=k*audio.rate/N,pass=hz>=low&&hz<=high,
            modified=pass?((quantum?Math.round(magnitude/quantum)*quantum:magnitude)*(1-freeze)+frozen[k]*freeze):0,
            target=magnitude*(1-mix)+modified*mix,scale=magnitude>1e-12?target/magnitude:0;
          re[k]*=scale;im[k]*=scale;if(k&&k<N/2){re[N-k]=re[k];im[N-k]=-im[k];}
        }
        fft(re,im,true);for(let j=0;j<N;j++){const i=at+j;if(i>=0&&i<n){dst[i]+=re[j]*window[j];weight[i]+=window[j]**2;}}
      }
      for(let i=0;i<n;i++)out.channels[c][i]=clamp(dst[i]/Math.max(1e-10,weight[i]),-1,1);
    }return out;
  }
  function hash(i,seed){let n=Math.imul(i+1,0x9e3779b1)^Math.imul(seed+1,0x85ebca6b);n=Math.imul(n^(n>>>16),0x7feb352d);return ((n^(n>>>15))>>>0)/4294967296;}
  function packets(audio,s,generation=0){
    const n=audio.channels[0].length,block=Math.max(1,Math.round(audio.rate*s.packetMs/1000)),count=Math.ceil(n/block),map=new Uint8Array(count),dst=copy(audio);
    if(!s.packetOn)return {audio,map,block};
    for(let k=0;k<count;k++){
      const at=k*block,end=Math.min(n,at+block),p=at/Math.max(1,n-1),lost=hash(k,s.seed+generation*117)<parameter(s,"packetLoss",p)/100,shifted=hash(k,s.seed+generation*117+251)<parameter(s,"bufferShift",p)/100;
      if(!lost&&!shifted)continue;map[k]=lost?2:1;
      const shift=Math.max(0,Math.min(count-1,k+Math.floor(hash(k,s.seed+411)*9)-4))*block;
      for(let c=0;c<dst.channels.length;c++){
        const src=audio.channels[c],out=dst.channels[c],before=at?out[at-1]:0,after=end<n?src[end]:0;
        for(let i=at;i<end;i++){let v;if(lost)v=s.packetConceal==="repeat"?src[Math.max(0,at-block+i-at)]||0:s.packetConceal==="interpolate"?before+(after-before)*(i-at+1)/(end-at+1):0;else v=src[Math.min(n-1,shift+i-at)];out[i]=v;}
      }
    }return {audio:dst,map,block};
  }
  function rateMod(audio,s){
    if(!s.mod||s.target!=="audioRate")return audio;
    const out=copy(audio),n=out.channels[0].length;let next=0,held=0,interval=1;
    for(let i=0;i<n;i++){if(i%32===0)interval=audio.rate/Math.min(audio.rate,Math.max(1000,parameter(s,"audioRate",i/n)));if(i>=next){held=i;next=i+interval;}for(let c=0;c<out.channels.length;c++)out.channels[c][i]=audio.channels[c][held];}return out;
  }
  function bitplane(audio,s){
    if(s.audioBitMode==="off")return audio;const out=copy(audio),n=audio.channels[0].length;let mask=1<<s.audioBitIndex;
    for(let i=0;i<n;i++){if(i%64===0)mask=1<<parameter(s,"audioBitIndex",i/Math.max(1,n-1));for(let c=0;c<out.channels.length;c++){const v=sample(audio.channels[c][i])&65535,q=s.audioBitMode==="keep"?v&mask:v&~mask;out.channels[c][i]=(q>32767?q-65536:q)/32768;}}
    return out;
  }
  function midSide(audio,s){
    if(!s.midSideOn||audio.channels.length!==2)return audio;
    const out=copy(audio),[l,r]=audio.channels,[a,b]=out.channels,n=l.length;
    let m=1,ss=1;for(let i=0;i<n;i++){if(i%64===0){m=2**(parameter(s,"midBits",i/n)-1);ss=2**(parameter(s,"sideBits",i/n)-1);}
      const mid=clamp(Math.round((l[i]+r[i])*.5*m),-m,m-1)/m,side=clamp(Math.round((l[i]-r[i])*.5*ss),-ss,ss-1)/ss;
      a[i]=clamp(mid+side,-1,1);b[i]=clamp(mid-side,-1,1);
    }return out;
  }
  function compressorGain(db,threshold,ratio,knee){
    const d=db-threshold;if(knee>0&&d>-knee/2&&d<knee/2)return (1/ratio-1)*(d+knee/2)**2/(2*knee);
    return d>0?(1/ratio-1)*d:0;
  }
  function dynamics(audio,s){
    if(!s.dynamicsOn)return audio;
    const out=copy(audio),n=audio.channels[0].length,a=Math.exp(-1/(audio.rate*s.dynamicsAttack/1000)),r=Math.exp(-1/(audio.rate*s.dynamicsRelease/1000));let gain=0;
    for(let i=0;i<n;i++){
      const level=Math.max(...audio.channels.map(ch=>Math.abs(ch[i]))),db=20*Math.log10(Math.max(1e-7,level)),target=compressorGain(db,s.dynamicsThreshold,s.dynamicsRatio,s.dynamicsKnee),coeff=target<gain?a:r;gain=coeff*gain+(1-coeff)*target;
      const linear=10**((gain+s.dynamicsMakeup)/20);for(let c=0;c<out.channels.length;c++)out.channels[c][i]=clamp(audio.channels[c][i]*linear,-1,1);
    }return out;
  }
  const mixAudio=(a,b,t)=>({rate:a.rate,channels:a.channels.map((ch,c)=>Float32Array.from(ch,(v,i)=>v*(1-t)+b.channels[c][i]*t))});
  function grid(a,rate,count,mode="linear"){
    const n=Math.min(Math.round(a.channels[0].length*rate/a.rate),rate*C.MAX_AUDIO),out={rate,channels:Array.from({length:count},()=>new Float32Array(n))},step=a.rate/rate;
    function get(ch,i){
      const pos=i*step,j=Math.floor(pos),v=ch[Math.min(j,ch.length-1)]||0;
      if(mode==="hold")return v;
      if(mode==="average"&&step>1){let total=0,num=0;for(let k=j;k<Math.min(ch.length,j+step);k++){total+=ch[k];num++;}return num?total/num:0;}
      return v+(pos-j)*((ch[Math.min(j+1,ch.length-1)]||0)-v);
    }
    for(let c=0;c<count;c++)for(let i=0;i<n;i++)out.channels[c][i]=count===1&&a.channels.length>1?(get(a.channels[0],i)+get(a.channels[1],i))*.5:get(a.channels[c]||a.channels[0],i);
    return out;
  }
  function residual(a,b){return {rate:a.rate,channels:a.channels.map((ch,c)=>Float32Array.from(ch,(v,i)=>v-(b.channels[c]?.[i]||0)))};}
  function rms(a){let sum=0,n=0;for(const ch of a.channels)for(const v of ch){sum+=v*v;n++;}return Math.sqrt(sum/Math.max(1,n));}
  function metrics(original,processed){
    const error=residual(original,processed),err=rms(error),src=rms(original),out=rms(processed);return {error,err,src,out,snr:err?20*Math.log10(Math.max(1e-12,src)/err):Infinity};
  }
  function spectrogram(audio,columns=120){
    const N=fftSize,n=audio.channels[0].length,cols=Math.max(1,Math.min(200,columns)),bins=N/2+1,re=new Float64Array(N),im=new Float64Array(N),values=new Float32Array(cols*bins),energy=new Float64Array(bins);
    for(let x=0;x<cols;x++){const at=Math.round(x/Math.max(1,cols-1)*(n-1))-N/2;for(let c=0;c<audio.channels.length;c++){windowFFT(audio.channels[c],at,re,im);for(let k=0;k<bins;k++){const v=(re[k]*re[k]+im[k]*im[k])/(N*N*audio.channels.length);values[x*bins+k]+=v;energy[k]+=v/cols;}}}
    return {columns:cols,bins,values,energy,rate:audio.rate};
  }
  function highBandLoss(a,b){let x=0,y=0;for(let k=Math.ceil(a.bins*.5);k<a.bins;k++){x+=a.energy[k];y+=b.energy[k];}return x>1e-12?clamp((x-y)/x):0;}
  async function process(input,settings,token={},yieldStep=async()=>{},progress=()=>{}){
    const s=settings,countChannels=s.audioChannels==="mono"?1:s.audioChannels==="stereo"?2:input.channels.length,working=grid(input,s.audioRate,countChannels,s.audioResample),comparisonRate=Math.max(Math.min(input.rate,48000),s.audioRate),comparisonChannels=Math.max(countChannels,input.channels.length),original=grid(input,comparisonRate,comparisonChannels),log=[],takes=[],raw=working.channels[0].length*working.channels.length*2,automate=s.mod&&s.target==="audioGenerations",count=automate?8:s.audioGenerations;
    let previous=null,stream=null,packetMap=null,block=1;
    const n=working.channels[0].length;if(n*working.channels.length*count>22_000_000)throw Error("Audio generation budget exceeded; reduce sample rate or generations.");
    for(let index=0;index<count;index++){
      if(token.cancelled)throw Error("Cancelled");
      const start=!previous||s.audioGenMode==="independent"?working:s.audioGenMode==="feedback"?mixAudio(working,previous,s.audioFeedback/100):previous;
      let a=C.processAudio(start,s);a=rateMod(a,s);a=spectral(a,s);a=bitplane(a,s);a=midSide(a,s);a=dynamics(a,s);const packet=packets(a,s,index);a=packet.audio;packetMap=packet.map;block=packet.block;
      const codec=s["audioStage"+(index%s.audioStages+1)],effectBytes=codec==="none"?null:encode(a,codec);
      if(effectBytes){a=decode(effectBytes,codec,a);if(!a||a.channels[0].length!==n)throw Error("Audio stage changed sample count");stream={codec,bytes:effectBytes};}
      previous=a;takes.push(a);
      const error=metrics(original,grid(a,comparisonRate,comparisonChannels,"hold"));
      log.push({codec,index:index+1,bytes:effectBytes?.length??null,snr:error.snr,err:error.err,ratio:effectBytes?raw/effectBytes.length:null,packetLoss:packet.map.filter(v=>v===2).length/Math.max(1,packet.map.length)});
      progress(index+1,count);await yieldStep();
    }
    let processed=previous;
    if(automate){processed=copy(previous);let g=0;for(let i=0;i<n;i++){if(i%64===0)g=clamp(parameter(s,"audioGenerations",i/Math.max(1,n-1))-1,0,takes.length-1);for(let c=0;c<processed.channels.length;c++)processed.channels[c][i]=takes[g].channels[c][i];}}
    const aligned=grid(processed,comparisonRate,comparisonChannels,"hold"),m=metrics(original,aligned),origSpec=spectrogram(original),procSpec=spectrogram(aligned),diffSpec=spectrogram(m.error),lost=highBandLoss(origSpec,procSpec);
    return {original,processed,aligned,residual:m.error,log,stream,packetMap,block,metrics:{err:m.err,src:m.src,out:m.out,snr:m.snr,highBandLoss:lost,ratio:log.at(-1)?.ratio??1,packetLoss:log.at(-1)?.packetLoss??0},spectra:{original:origSpec,processed:procSpec,residual:diffSpec},effective:s};
  }
  function amplify(audio,gain){return {rate:audio.rate,channels:audio.channels.map(ch=>Float32Array.from(ch,v=>clamp(v*gain,-1,1)))};}
  return {names,portable,stages,muEncode,muDecode,aEncode,aDecode,encode,decode,readWav,fft,spectral,packets,bitplane,midSide,dynamics,compressorGain,rateMod,residual,rms,metrics,spectrogram,process,amplify,grid};
});
