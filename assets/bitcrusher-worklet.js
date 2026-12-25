/* Local bit-depth and sample-rate reduction. No capture or file I/O. */
class HeketroceraBitcrusher extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {name:"bits",defaultValue:8,minValue:2,maxValue:16,automationRate:"k-rate"},
      {name:"reduction",defaultValue:4,minValue:1,maxValue:64,automationRate:"k-rate"}
    ];
  }
  constructor() {
    super();
    this.remaining=0;
    this.held=new Float32Array(2);
    this.lastReduction=0;
    this.lastBits=0;
  }
  process(inputs,outputs,parameters) {
    const input=inputs[0]||[],output=outputs[0]||[];
    if(!output.length)return true;
    const bits=Math.max(2,Math.min(16,Math.round(parameters.bits[0])));
    const reduction=Math.max(1,Math.min(64,Math.round(parameters.reduction[0])));
    const scale=2**(bits-1);
    // Start a new sample hold immediately after a setting changes.
    if(reduction!==this.lastReduction||bits!==this.lastBits){
      this.remaining=0;this.lastReduction=reduction;this.lastBits=bits;
    }
    if(!input.length){
      this.remaining=0;this.held.fill(0);
      for(const channel of output)channel.fill(0);
      return true;
    }
    // Both channels use the same hold counter; neither is reduced to mono.
    for(let i=0;i<output[0].length;i++){
      if(this.remaining<=0){
        for(let ch=0;ch<output.length;ch++){
          const sample=input[ch]?.[i]??input[0]?.[i]??0;
          const q=Math.round(sample*scale);
          this.held[ch]=Math.max(-scale,Math.min(scale-1,q))/scale;
        }
        this.remaining=reduction;
      }
      for(let ch=0;ch<output.length;ch++)output[ch][i]=this.held[ch];
      this.remaining--;
    }
    return true;
  }
}
registerProcessor("heketrocera-bitcrusher",HeketroceraBitcrusher);
