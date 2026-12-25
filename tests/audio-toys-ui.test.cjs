const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const analysis = require('../assets/audio-toys-analysis.js');
const script = fs.readFileSync(require.resolve('../assets/audio-toys.js'), 'utf8');

function harness({ denied = false, tabAudio = true, surface = "browser", missingMic = false } = {}) {
  const element = (dataset = {}, value = '') => ({
    dataset, value, textContent: '', disabled: false, attributes: {}, events: {},
    addEventListener(name, fn) { this.events[name] = fn; },
    setAttribute(name, value) { this.attributes[name] = value; }
  });
  const fills = [], strokes = [];
  const ctx = new Proxy({
    fill() { fills.push({colour: this.fillStyle, alpha: this.globalAlpha}); },
    stroke() { strokes.push({colour: this.strokeStyle, alpha: this.globalAlpha}); }
  }, { get: (target, name) => target[name] ??
    (name === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}) });
  function instrument(fields) {
    const canvas = Object.assign(element(), {
      getContext: () => ctx,
      getBoundingClientRect: () => ({ width: 500, height: 500 })
    });
    const buttons = [element({keyMode:'chromatic'}), element({keyMode:'camelot'})];
    const els = { canvas, '[data-listen]': element(), '[data-instrument-status]': element(), ...fields };
    return { ...element(), els, buttons, querySelector: selector => els[selector], querySelectorAll: () => buttons };
  }
  const keySignal=Object.assign(element({},'input'),{options:[{disabled:false},{disabled:true},{disabled:true}]});
  const key = instrument({'[data-key-source]':keySignal,'[data-key-value]':element(), '[data-key-detail]':element(), '[data-key-note]':element()});
  const signal=Object.assign(element({},'input'),{options:[{disabled:false},{disabled:true}]});
  const spectrumSignal=Object.assign(element({},'input'),{options:[{disabled:false},{disabled:true},{disabled:true}]});
  const spectrum=instrument({'[data-spectrum-source]':spectrumSignal,'[data-spectrum-range]':element({},'100'),
    '[data-spectrum-hold]':element(),'[data-spectrum-clear]':element(),'[data-spectrum-frequency]':element(),'[data-spectrum-level]':element()});
  const scope = instrument({'[data-scope-source]':signal,'[data-scope-time]':element({},'25'), '[data-scope-gain]':element({},'1'),
    '[data-scope-peak]':element(), '[data-scope-rate]':element()});
  let requests = 0, stopped = 0, closed = 0, next = 0;
  const callbacks = new Map(), events = {};
  const select = element({}, 'microphone'), help = element();
  const videoTrack = { events: {}, stop() { stopped++; }, getSettings: () => ({ displaySurface: surface }),
    addEventListener(name, fn) { this.events[name] = fn; } };
  let tabRequests = 0, tabOptions;
  const track = { events: {}, stop() { stopped++; }, addEventListener(name, fn) { this.events[name] = fn; } };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  let testFrequency = 0, testAmplitude = 0.12, spectralPeaks = null;
  const analyser = { fftSize:8192, frequencyBinCount:4096,
    getFloatTimeDomainData: dst => {
      if (!testFrequency) return dst.fill(0);
      for (let i = 0; i < dst.length; i++) dst[i] = testAmplitude * Math.sin(2 * Math.PI * testFrequency * i / 48000);
    },
    getFloatFrequencyData: dst => {
      dst.fill(-Infinity);
      for (const [frequency, db] of spectralPeaks || (testFrequency ? [[testFrequency, -12]] : [])) {
        const bin = Math.round(frequency * 8192 / 48000);
        dst[bin - 1] = db - 20; dst[bin] = db; dst[bin + 1] = db - 20;
      }
    } };
  class AudioContext {
    state = 'running';
    sampleRate = 48000;
    createMediaStreamSource() { return { connect(dest) { assert.equal(dest, analyser); }, disconnect() {} }; }
    createAnalyser() { return analyser; }
    async close() { this.state = 'closed'; closed++; }
  }
  let scopeController,monitorListener;
  const window = { AudioToysAnalysis:analysis, AudioContext, isSecureContext:true, AudioToysMonitor:{LiveMonitor:class{subscribeSignal(listener){monitorListener=listener;}}}, AudioToysPad:{Pad:class{constructor(root,input,env,monitor,scope){scopeController=scope;}}}, addEventListener:(n,f)=>{events[n]=f;} };
  const navigator = { mediaDevices:{ async getUserMedia() { requests++;
    if (denied) throw Object.assign(new Error('denied'), {name:'NotAllowedError'});
    if (missingMic) throw Object.assign(new Error('missing'), {name:'NotFoundError'});
    return stream;
  }, async getDisplayMedia(options) {
    tabRequests++;
    tabOptions = options;
    return {
      getTracks: () => tabAudio ? [track, videoTrack] : [videoTrack],
      getAudioTracks: () => tabAudio ? [track] : [],
      getVideoTracks: () => [videoTrack]
    };
  } } };
  vm.runInNewContext(script, {window,navigator,document:{querySelector:s=>({
      '[data-key-instrument]':key, '[data-scope-instrument]':scope,'[data-spectrum-instrument]':spectrum,'[data-kaoss-pad]':{},
      '[data-audio-monitor]':{},'[data-audio-input]':select, '[data-audio-input-help]':help
    }[s])},
    requestAnimationFrame:fn=>{callbacks.set(++next,fn);return next;},
    cancelAnimationFrame:id=>callbacks.delete(id)});
  const click = root => root.els['[data-listen]'].events.click();
  const frame = time => { const pending = [...callbacks.values()];callbacks.clear();pending.forEach(fn=>fn(time)); };
  return { key, scope, spectrum, spectrumSignal, signal, keySignal, scopeController, monitorSignal:session=>monitorListener(session), click, frame, events, select, help, videoTrack, fills, strokes,
    async setSpectrumSignal(value){spectrumSignal.value=value;await spectrumSignal.events.change();},
    async setKeySignal(value){keySignal.value=value;await keySignal.events.change();},
    async setScopeSignal(value){signal.value=value;await signal.events.change();},
    setTestFrequency(frequency, amplitude = 0.12) { testFrequency = frequency; testAmplitude = amplitude; spectralPeaks = null; },
    setSpectralPeaks(peaks) { spectralPeaks = peaks; },
    setSource(value) { select.value=value; select.events.change(); },
    tabRequests:()=>tabRequests, tabOptions:()=>tabOptions,
    counts:()=>({requests,stopped,closed}) };
}
test('mode toggle and independent stop controls share one microphone', async () => {
  const h = harness();
  h.key.buttons[1].events.click();
  assert.equal(h.key.dataset.mode, 'camelot');
  assert.equal(h.key.buttons[1].attributes['aria-pressed'], 'true');
  await Promise.all([h.click(h.key), h.click(h.scope)]);
  assert.equal(h.key.dataset.state,'listening');
  assert.equal(h.scope.dataset.state,'listening');
  assert.equal(h.counts().requests,1);
  h.frame(3000);
  assert.equal(h.scope.els['[data-scope-rate]'].textContent,'48.0 kHz');
  assert.equal(h.key.els['[data-key-value]'].textContent,'—');
  await h.click(h.key);
  assert.equal(h.key.dataset.state,'idle');
  assert.equal(h.counts().stopped,0);
  await h.click(h.scope);
  assert.deepEqual(h.counts(),{requests:1,stopped:1,closed:1});
});
test('permission denial leaves a retryable error state', async () => {
  const h = harness({denied:true});
  await h.click(h.key);
  assert.equal(h.key.dataset.state,'error');
  assert.match(h.key.els['[data-instrument-status]'].textContent,/permission was denied/);
  assert.equal(h.key.els['[data-listen]'].disabled,false);
});
test('pagehide releases the microphone', async () => {
  const h = harness();
  await h.click(h.scope);
  h.events.pagehide();
  assert.equal(h.scope.dataset.state,'idle');
  assert.equal(h.counts().stopped,1);
});

test('tab input needs no microphone and shares one audio session between instruments', async () => {
  const h = harness({missingMic:true});
  h.setSource('tab');
  await Promise.all([h.click(h.key), h.click(h.scope)]);
  assert.equal(h.counts().requests,0);
  assert.equal(h.tabRequests(),1);
  assert.equal(h.tabOptions().video.displaySurface,'browser');
  assert.equal(h.tabOptions().systemAudio,'exclude');
  assert.equal(h.select.disabled,true);
  assert.equal(h.key.els['[data-instrument-status]'].textContent,'Tab audio on');
  await h.click(h.key);
  assert.equal(h.counts().stopped,0);
  await h.click(h.scope);
  assert.equal(h.counts().stopped,2);
  assert.equal(h.select.disabled,false);
});

test('browser share stop releases both instruments and tracks', async () => {
  const h = harness();
  h.setSource('tab');
  await Promise.all([h.click(h.key),h.click(h.scope)]);
  h.videoTrack.events.ended();
  assert.equal(h.key.dataset.state,'idle');
  assert.equal(h.scope.dataset.state,'idle');
  assert.equal(h.counts().stopped,2);
  assert.equal(h.select.disabled,false);
});

test('tab without shared audio gives actionable error and stops video', async () => {
  const h = harness({tabAudio:false});
  h.setSource('tab');
  await h.click(h.scope);
  assert.equal(h.scope.dataset.state,'error');
  assert.match(h.scope.els['[data-instrument-status]'].textContent,/No tab audio/);
  assert.equal(h.counts().stopped,1);
  assert.equal(h.select.disabled,false);
});

test('non-tab share rejected and all tracks stopped', async () => {
  const h = harness({surface:'monitor'});
  h.setSource('tab');
  await h.click(h.scope);
  assert.equal(h.scope.dataset.state,'error');
  assert.match(h.scope.els['[data-instrument-status]'].textContent,/select a browser tab/);
  assert.equal(h.counts().stopped,2);
});
test('no microphone suggests tab input and permits switching', async () => {
  const h = harness({missingMic:true});
  await h.click(h.scope);
  assert.match(h.scope.els['[data-instrument-status]'].textContent,/Browser tab instead/);
  h.setSource('tab');
  await h.click(h.scope);
  assert.equal(h.scope.dataset.state,'listening');
  h.events.pagehide();
});


test('Camelot glows on individual pitches before a key is established and fades in silence', async () => {
  const h = harness();
  h.key.buttons[1].events.click();
  h.setSource('tab');
  await h.click(h.key);
  h.setTestFrequency(440);
  h.fills.length = 0;
  h.frame(100);
  assert.match(h.key.els['[data-key-detail]'].textContent,/Prominent tone/);
  assert.equal(h.key.els['[data-key-value]'].textContent,'A4');
  assert.ok(h.fills.some(fill => fill.colour === analysis.COLOURS[9] && fill.alpha > 0.2));
  h.setTestFrequency(261.625565);
  h.fills.length = 0;
  h.frame(200);
  assert.equal(h.key.els['[data-key-value]'].textContent,'C4');
  assert.ok(h.fills.some(fill => fill.colour === analysis.COLOURS[0] && fill.alpha > 0.2));
  h.setTestFrequency(0);
  for (let t = 300; t < 1600; t += 16) h.frame(t);
  h.fills.length = 0;
  h.frame(1700);
  assert.ok(!h.fills.some(fill => analysis.COLOURS.includes(fill.colour)));
  assert.equal(h.key.els['[data-key-value]'].textContent,'—');
  h.events.pagehide();
});


test('chromatic mode illuminates multiple spectral pitch classes and displays the dominant one', async () => {
  const h = harness();
  h.setSource('tab');
  await h.click(h.key);
  h.setTestFrequency(440);
  h.setSpectralPeaks([[440, -12], [261.625565, -16]]);
  h.strokes.length = 0;
  h.frame(100);
  assert.equal(h.key.els['[data-key-value]'].textContent,'A4');
  assert.ok(h.strokes.some(stroke => stroke.colour === analysis.COLOURS[9] && stroke.alpha > 0.3));
  assert.ok(h.strokes.some(stroke => stroke.colour === analysis.COLOURS[0] && stroke.alpha > 0.1));
  h.events.pagehide();
});

test('quiet isolated tone still illuminates and gets a chromatic readout', async () => {
  const h = harness();
  await h.click(h.key);
  h.setTestFrequency(440, 0.003);
  h.setSpectralPeaks([[440,-77]]);
  h.frame(100);
  assert.equal(h.key.els['[data-key-value]'].textContent,'A4');
  h.events.pagehide();
});

test('dense spectral input lights at most six Camelot tonic segments while chromatic remains unrestricted', async () => {
  const h = harness();
  h.setSource('tab');
  h.key.buttons[1].events.click();
  await h.click(h.key);
  h.setTestFrequency(440);
  h.setSpectralPeaks([[261.63,-12],[293.66,-14],[329.63,-13],[349.23,-16],[392,-15],[440,-12]]);
  h.fills.length = 0;
  h.frame(100);
  const coloured = h.fills.filter(fill => analysis.COLOURS.includes(fill.colour));
  assert.ok(coloured.length > 0 && coloured.length <= 6);
  h.key.buttons[0].events.click();
  h.strokes.length = 0;
  for (let t = 200; t < 320; t += 16) h.frame(t);
  assert.ok(new Set(h.strokes.filter(stroke => analysis.COLOURS.includes(stroke.colour)).map(stroke => stroke.colour)).size > 3);
  h.events.pagehide();
});


test('scope can switch between tab input and pad output without controlling the pad or recapturing an active source', async()=>{
  const h=harness();h.setSource('tab');h.setTestFrequency(440);
  await h.click(h.key);
  await h.click(h.scope);assert.equal(h.tabRequests(),1);
  const padSession={context:{state:'running',sampleRate:44100},analyser:{
    fftSize:8192,getFloatTimeDomainData(a){a.fill(.1);}
  }};
  h.scopeController.showPad(padSession);
  assert.equal(h.signal.value,'pad');assert.equal(h.signal.options[1].disabled,false);
  h.frame(3000);assert.equal(h.scope.els['[data-scope-rate]'].textContent,'44.1 kHz');
  await h.setScopeSignal('input');h.frame(4000);
  assert.equal(h.scope.els['[data-scope-rate]'].textContent,'48.0 kHz');
  assert.equal(h.tabRequests(),1);assert.equal(h.key.dataset.state,'listening');
  h.scopeController.showPad(padSession);assert.equal(h.signal.value,'input');
  h.scopeController.clearPad(padSession.analyser);
  assert.equal(h.scope.dataset.state,'listening');assert.equal(h.signal.options[1].disabled,true);
});
test('pad scope can stop and resume without any microphone capture; closing pad resets selection',async()=>{
  const h=harness();
  const session={context:{state:'running',sampleRate:44100},analyser:{
    fftSize:8192,getFloatTimeDomainData(a){a.fill(.02);}
  }};
  h.scopeController.showPad(session);assert.equal(h.scope.dataset.state,'listening');
  await h.click(h.scope);assert.equal(h.scope.dataset.state,'idle');
  await h.click(h.scope);h.frame(2000);assert.equal(h.scope.els['[data-scope-rate]'].textContent,'44.1 kHz');
  assert.equal(h.counts().requests,0);
  h.scopeController.clearPad(session.analyser);assert.equal(h.signal.value,'input');
  assert.equal(h.scope.dataset.state,'idle');assert.equal(h.signal.options[1].disabled,true);
});

test('key visualiser switches between pad, live monitor and shared input without capturing local output',async()=>{
  const h=harness();
  const localSession=frequency=>({context:{state:'running',sampleRate:48000},analyser:{
    fftSize:8192,frequencyBinCount:4096,
    getFloatTimeDomainData(dst){for(let i=0;i<dst.length;i++)dst[i]=.12*Math.sin(2*Math.PI*frequency*i/48000);},
    getFloatFrequencyData(dst){dst.fill(-Infinity);const bin=Math.round(frequency*8192/48000);dst[bin]=-12;dst[bin-1]=-32;dst[bin+1]=-32;}
  }});
  const pad=localSession(440),monitor=localSession(261.62556);
  h.scopeController.showPad(pad);h.monitorSignal(monitor);
  assert.equal(h.keySignal.options[1].disabled,false);assert.equal(h.keySignal.options[2].disabled,false);
  await h.setKeySignal('pad');await h.click(h.key);h.frame(100);
  assert.equal(h.key.els['[data-key-value]'].textContent,'A4');
  await h.setKeySignal('monitor');h.frame(200);
  assert.equal(h.key.els['[data-key-value]'].textContent,'C4');
  assert.equal(h.key.els['[data-instrument-status]'].textContent,'Live monitor output');
  assert.equal(h.counts().requests,0);assert.equal(h.tabRequests(),0);assert.equal(h.scope.dataset.state,'listening');
  h.monitorSignal(null);assert.equal(h.key.dataset.state,'idle');assert.equal(h.keySignal.value,'input');
  assert.equal(h.keySignal.options[2].disabled,true);
  await h.click(h.key);assert.equal(h.counts().requests,1);
  await h.setKeySignal('pad');assert.equal(h.counts().stopped,1);assert.equal(h.key.dataset.state,'listening');
  h.scopeController.clearPad(pad.analyser);assert.equal(h.key.dataset.state,'idle');assert.equal(h.keySignal.value,'input');
});

test('spectrum shares the input, displays peak dB and frequency, and has independent peak hold',async()=>{
  const h=harness();
  h.setTestFrequency(1000);
  await Promise.all([h.click(h.key),h.click(h.spectrum)]);
  assert.equal(h.counts().requests,1);
  h.frame(100);
  assert.equal(h.spectrum.els['[data-spectrum-frequency]'].textContent,'1 kHz');
  assert.equal(h.spectrum.els['[data-spectrum-level]'].textContent,'-12.0 dBFS');
  const hold=h.spectrum.els['[data-spectrum-hold]'],clear=h.spectrum.els['[data-spectrum-clear]'];
  assert.equal(clear.disabled,true);hold.events.click();
  assert.equal(hold.attributes['aria-pressed'],'true');assert.equal(clear.disabled,false);
  h.frame(200);clear.events.click();
  hold.events.click();assert.equal(clear.disabled,true);
  await h.click(h.key);assert.equal(h.counts().stopped,0);
  await h.click(h.spectrum);assert.equal(h.counts().stopped,1);
});
test('spectrum analyses Stridulator and monitor output without requesting capture',async()=>{
  const h=harness();
  const session=frequency=>({context:{state:'running',sampleRate:48000},analyser:{
    fftSize:8192,frequencyBinCount:4096,getFloatTimeDomainData(a){a.fill(0);},
    getFloatFrequencyData(a){a.fill(-Infinity);a[Math.round(frequency*8192/48000)]=-18;}
  }});
  const pad=session(1000),monitor=session(4000);
  h.scopeController.showPad(pad);h.monitorSignal(monitor);
  assert.equal(h.spectrumSignal.options[1].disabled,false);assert.equal(h.spectrumSignal.options[2].disabled,false);
  await h.setSpectrumSignal('pad');await h.click(h.spectrum);h.frame(100);
  assert.equal(h.spectrum.els['[data-spectrum-frequency]'].textContent,'1 kHz');
  assert.equal(h.spectrum.els['[data-spectrum-level]'].textContent,'-18.0 dBFS');
  await h.setSpectrumSignal('monitor');h.frame(400);
  assert.equal(h.spectrum.els['[data-spectrum-frequency]'].textContent,'4 kHz');
  assert.equal(h.spectrum.els['[data-instrument-status]'].textContent,'Live monitor output');
  assert.equal(h.counts().requests,0);assert.equal(h.tabRequests(),0);
  h.monitorSignal(null);assert.equal(h.spectrum.dataset.state,'idle');
  assert.equal(h.spectrumSignal.value,'input');assert.equal(h.spectrumSignal.options[2].disabled,true);
  await h.setSpectrumSignal('pad');await h.click(h.spectrum);
  h.scopeController.clearPad(pad.analyser);assert.equal(h.spectrum.dataset.state,'idle');
});
