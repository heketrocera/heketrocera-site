/* Local binary encoders and versioned project interchange for Optical Cabinet. */
(function(root,factory){
  const common=typeof module==="object"&&module.exports,api=factory(common?require("./image-toys-engine.js"):root.ImageToysEngine);
  if(common)module.exports=api;else root.ImageToysExport=api;
})(typeof window==="object"?window:globalThis,function(E){
  "use strict";
  const ascii=s=>Uint8Array.from(s,c=>c.charCodeAt(0)),u16=n=>Uint8Array.of(n&255,n>>>8&255),u32=n=>Uint8Array.of(n&255,n>>>8&255,n>>>16&255,n>>>24&255),
    be16=n=>Uint8Array.of(n>>>8&255,n&255),be32=n=>Uint8Array.of(n>>>24&255,n>>>16&255,n>>>8&255,n&255),
    u24=n=>Uint8Array.of(n&255,n>>>8&255,n>>>16&255);
  function join(parts){const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let i=0;for(const part of parts){out.set(part,i);i+=part.length;}return out;}
  const CRC_TABLE=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
  function crc32(...parts){let n=0xffffffff;for(const part of parts)for(const byte of part)n=CRC_TABLE[(n^byte)&255]^(n>>>8);return (n^0xffffffff)>>>0;}
  function pngChunk(type,data=new Uint8Array()){const name=ascii(type);return join([be32(data.length),name,data,be32(crc32(name,data))]);}
  const PNG=Uint8Array.of(137,80,78,71,13,10,26,10);
  function pngHeader(w,h){return pngChunk("IHDR",join([be32(w),be32(h),Uint8Array.of(8,6,0,0,0)]));}
  // Fallback zlib stream with stored deflate blocks, no third-party library.
  function storeDeflate(data){
    const parts=[Uint8Array.of(0x78,0x01)];let a=1,b=0;
    for(let at=0;at<data.length;at+=65535){
      const block=data.subarray(at,at+65535),n=block.length,final=at+n===data.length;
      parts.push(Uint8Array.of(final?1:0),u16(n),u16(~n),block);
      for(const byte of block){a=(a+byte)%65521;b=(b+a)%65521;}
    }
    parts.push(be32((b<<16)|a));return join(parts);
  }
  async function pngData(rgba,w,h){
    if(rgba.length!==w*h*4)throw Error("PNG frame size mismatch");
    const stride=w*4,raw=new Uint8Array((stride+1)*h);
    // Sub filter for smooth gradients; alpha remains an independent channel.
    for(let y=0;y<h;y++){
      const start=y*(stride+1),row=y*stride;raw[start]=1;
      for(let x=0;x<stride;x++)raw[start+1+x]=rgba[row+x]-(x>=4?rgba[row+x-4]:0);
    }
    if(typeof CompressionStream==="function"){
      const stream=new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    return storeDeflate(raw);
  }
  async function pngFrame(rgba,w,h){return join([PNG,pngHeader(w,h),pngChunk("IDAT",await pngData(rgba,w,h)),pngChunk("IEND")]);}
  class ApngWriter{
    constructor(w,h,count,fps){
      this.w=w;this.h=h;this.count=count;this.fps=fps;this.seq=0;this.frames=0;
      this.parts=[PNG,pngHeader(w,h),pngChunk("acTL",join([be32(count),be32(0)]))];
    }
    async add(rgba){
      const data=await pngData(rgba,this.w,this.h);
      this.parts.push(pngChunk("fcTL",join([be32(this.seq++),be32(this.w),be32(this.h),be32(0),be32(0),be16(1),be16(this.fps),Uint8Array.of(0,0)])));
      this.parts.push(this.frames?pngChunk("fdAT",join([be32(this.seq++),data])):pngChunk("IDAT",data));
      this.frames++;
    }
    finish(){if(this.frames!==this.count)throw Error("APNG frame count mismatch");return new Blob([...this.parts,pngChunk("IEND")],{type:"image/apng"});}
  }
  function riffChunk(type,data){return join([ascii(type),u32(data.length),data,data.length&1?Uint8Array.of(0):new Uint8Array()]);}
  function webpParts(bytes,w,h){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),name=i=>String.fromCharCode(...bytes.subarray(i,i+4));
    if(bytes.length<20||name(0)!=="RIFF"||name(8)!=="WEBP"||view.getUint32(4,true)+8!==bytes.length)throw Error("Browser did not encode WebP");
    const parts=[];let image=false,alpha=false;
    for(let i=12;i+8<=bytes.length;){
      const type=name(i),n=view.getUint32(i+4,true),end=i+8+n+(n&1);
      if(end>bytes.length)throw Error("Invalid WebP frame");
      const data=bytes.subarray(i+8,i+8+n);
      if(type==="ALPH"){if(image||alpha)throw Error("Invalid WebP alpha frame");alpha=true;parts.push(bytes.slice(i,end));}
      if(type==="VP8 "||type==="VP8L"){
        if(image)throw Error("Expected a still WebP frame");
        let iw,ih;
        if(type==="VP8L"){
          if(n<5||data[0]!==0x2f)throw Error("Invalid lossless WebP frame");
          const bits=(data[1]|data[2]<<8|data[3]<<16|data[4]<<24)>>>0;
          iw=(bits&0x3fff)+1;ih=((bits>>>14)&0x3fff)+1;alpha||=!!(bits&(1<<28));
        }else{
          if(n<10||data[3]!==0x9d||data[4]!==1||data[5]!==0x2a)throw Error("Invalid lossy WebP frame");
          iw=(data[6]|data[7]<<8)&0x3fff;ih=(data[8]|data[9]<<8)&0x3fff;
        }
        if(iw!==w||ih!==h)throw Error("WebP frame dimensions differ");
        image=true;parts.push(bytes.slice(i,end));
      }
      if(type==="ANMF"||type==="ANIM")throw Error("Expected a still WebP frame");
      i=end;
    }
    if(!image)throw Error("Missing WebP frame data");
    return {parts,alpha};
  }
  class AnimatedWebpWriter{
    constructor(w,h){this.w=w;this.h=h;this.frames=[];this.alpha=false;}
    add(bytes,ms,requiresAlpha=false){
      const {parts,alpha}=webpParts(bytes,this.w,this.h);if(requiresAlpha&&!alpha)throw Error("Browser WebP encoder discarded transparency");this.alpha||=alpha;
      const header=join([u24(0),u24(0),u24(this.w-1),u24(this.h-1),u24(Math.max(1,Math.round(ms))),Uint8Array.of(2)]);
      this.frames.push(riffChunk("ANMF",join([header,...parts])));
    }
    finish(){
      if(!this.frames.length)throw Error("No WebP frames");
      const chunks=[riffChunk("VP8X",join([Uint8Array.of(2|(this.alpha?16:0),0,0,0),u24(this.w-1),u24(this.h-1)])),riffChunk("ANIM",new Uint8Array(6)),...this.frames];
      return new Blob([ascii("RIFF"),u32(4+chunks.reduce((n,c)=>n+c.length,0)),ascii("WEBP"),...chunks],{type:"image/webp"});
    }
  }
  // Store already-compressed PNG files in a standard ZIP archive.
  class ZipWriter{
    constructor(){this.parts=[];this.directory=[];this.offset=0;}
    add(name,data){
      const file=ascii(name),size=data.length,crc=crc32(data),header=join([u32(0x04034b50),u16(20),u16(0),u16(0),u16(0),u16(33),u32(crc),u32(size),u32(size),u16(file.length),u16(0),file]);
      this.parts.push(header,data);
      this.directory.push(join([u32(0x02014b50),u16(20),u16(20),u16(0),u16(0),u16(0),u16(33),u32(crc),u32(size),u32(size),u16(file.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(this.offset),file]));
      this.offset+=header.length+size;
    }
    finish(){
      const count=this.directory.length,bytes=this.directory.reduce((n,p)=>n+p.length,0);
      return new Blob([...this.parts,...this.directory,join([u32(0x06054b50),u16(0),u16(0),u16(count),u16(count),u32(bytes),u32(this.offset),u16(0)])],{type:"application/zip"});
    }
  }
  const FORMAT="heketrocera-image-toys",VERSION=1;
  function projectData(state,assets={}){
    const copy=JSON.parse(JSON.stringify(state));copy.xy.held=false;
    return {format:FORMAT,version:VERSION,state:copy,assets:Object.fromEntries(E.CHANNEL_IDS.filter(id=>typeof assets[id]==="string"&&assets[id]).map(id=>[id,assets[id].slice(0,250)]))};
  }
  function rulesFromControls(controls){
    return Array.from(controls,el=>{
      const key=el.dataset.key;
      if(el.type==="checkbox")return {key,type:"boolean"};
      if(el.type==="color")return {key,type:"colour"};
      if(el.type==="range")return {key,type:"number",min:Number(el.min),max:Number(el.max),step:Number(el.step)};
      if(el.tagName==="SELECT")return {key,type:"select",options:Array.from(el.options,o=>o.value)};
      if(el.tagName==="TEXTAREA")return {key,type:"string",max:el.maxLength>0?el.maxLength:160};
      return null;
    }).filter(Boolean);
  }
  function readProject(data,rules){
    if(!data||data.format!==FORMAT||data.version!==VERSION||!data.state||typeof data.state!=="object"||Array.isArray(data.state))throw Error("Not a supported Optical Cabinet project");
    const input=data.state,s=E.defaults(),get=key=>E.get(input,key),number=(v,fallback,lo,hi)=>Number.isFinite(v)?E.clamp(v,lo,hi):fallback,validOrder=(list,known)=>Array.isArray(list)?Array.from(new Set(list.filter(v=>known.includes(v)))):[];
    for(const rule of rules){
      const {key,type}=rule,base=E.get(s,key),v=get(key);let value=base;
      if(base===undefined)continue;
      if(type==="boolean"&&typeof v==="boolean")value=v;
      else if(type==="colour"&&typeof v==="string"&&/^#[0-9a-f]{6}$/i.test(v))value=v;
      else if(type==="number"&&Number.isFinite(v)){
        value=number(v,base,rule.min,rule.max);
        if(rule.step===1)value=Math.round(value);
      }else if(type==="string"&&typeof v==="string")value=v.slice(0,rule.max);
      else if(type==="select"&&rule.options.includes(String(v)))value=typeof base==="number"?Number(v):String(v);
      E.set(s,key,value);
    }
    const layers=validOrder(input.layerOrder,E.CHANNEL_IDS);if(layers.length)s.layerOrder=layers;
    const order=validOrder(input.order,s.order);s.order=[...order,...s.order.filter(id=>!order.includes(id))];
    const font=get("text.font");if(E.FONTS.includes(font))s.text.font=font;
    for(const key of ["mod.target","xy.targetX","xy.targetY"])if(typeof get(key)==="string"&&Object.hasOwn(E.TARGETS,get(key)))E.set(s,key,get(key));
    s.xy.x=number(get("xy.x"),s.xy.x,0,1);s.xy.y=number(get("xy.y"),s.xy.y,0,1);
    s.xy.latched=get("xy.latched")===true;s.xy.graphPlaying=get("xy.graphPlaying")!==false;s.xy.held=false;
    s.xy.arp.startPhase=number(get("xy.arp.startPhase"),0,0,1);
    if(Array.isArray(get("xy.points")))s.xy.points=get("xy.points").slice(0,32).filter(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)).map(p=>{
      const point={x:E.clamp(p.x),y:E.clamp(p.y)};if(p.handle&&Number.isFinite(p.handle.x)&&Number.isFinite(p.handle.y))point.handle={x:E.clamp(p.handle.x,-1,1),y:E.clamp(p.handle.y,-1,1)};return point;
    });
    E.repairTargets(s);
    return {state:s,assets:Object.fromEntries(E.CHANNEL_IDS.filter(id=>typeof data.assets?.[id]==="string"&&data.assets[id]).map(id=>[id,data.assets[id].slice(0,250)]))};
  }
  return {crc32,pngFrame,ApngWriter,AnimatedWebpWriter,ZipWriter,webpParts,projectData,rulesFromControls,readProject};
});
