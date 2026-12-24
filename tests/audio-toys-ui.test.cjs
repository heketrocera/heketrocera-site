const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const analysis = require('../assets/audio-toys-analysis.js');
const script = fs.readFileSync(require.resolve('../assets/audio-toys.js'), 'utf8');

function harness({ denied = false } = {}) {
  const element = (dataset = {}, value = '') => ({
    dataset, value, textContent: '', disabled: false, attributes: {}, events: {},
    addEventListener(name, fn) { this.events[name] = fn; },
    setAttribute(name, value) { this.attributes[name] = value; }
  });
  const ctx = new Proxy({}, { get: (target, name) => target[name] ||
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
  const key = instrument({'[data-key-value]':element(), '[data-key-detail]':element(), '[data-key-note]':element()});
  const scope = instrument({'[data-scope-time]':element({},'25'), '[data-scope-gain]':element({},'1'),
    '[data-scope-peak]':element(), '[data-scope-rate]':element()});
  let requests = 0, stopped = 0, closed = 0, next = 0;
  const callbacks = new Map(), events = {};
  const track = { stop() { stopped++; }, addEventListener() {} };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const analyser = { fftSize:8192, frequencyBinCount:4096,
    getFloatTimeDomainData: dst => dst.fill(0), getFloatFrequencyData: dst => dst.fill(-Infinity) };
  class AudioContext {
    state = 'running';
    sampleRate = 48000;
    createMediaStreamSource() { return { connect(dest) { assert.equal(dest, analyser); }, disconnect() {} }; }
    createAnalyser() { return analyser; }
    async close() { this.state = 'closed'; closed++; }
  }
  const window = { AudioToysAnalysis:analysis, AudioContext, isSecureContext:true, addEventListener:(n,f)=>{events[n]=f;} };
  const navigator = { mediaDevices:{ async getUserMedia() { requests++;
    if (denied) throw Object.assign(new Error('denied'), {name:'NotAllowedError'});
    return stream;
  } } };
  vm.runInNewContext(script, {window,navigator,document:{querySelector:s=>s==='[data-key-instrument]'?key:scope},
    requestAnimationFrame:fn=>{callbacks.set(++next,fn);return next;},
    cancelAnimationFrame:id=>callbacks.delete(id)});
  const click = root => root.els['[data-listen]'].events.click();
  const frame = time => { const pending = [...callbacks.values()];callbacks.clear();pending.forEach(fn=>fn(time)); };
  return { key, scope, click, frame, events, counts:()=>({requests,stopped,closed}) };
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
