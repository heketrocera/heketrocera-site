const test = require('node:test');
const assert = require('node:assert/strict');
const { frequencyToNote, estimatePitch, spectrumChroma, estimateKey, toCamelot, scopeWindow, rms, dbfs } = require('../assets/audio-toys-analysis.js');

const rate = 48000;
const samples = frequency => Float32Array.from({ length: 8192 }, (_, i) =>
  0.2 * Math.sin(2 * Math.PI * frequency * i / rate));

test('equal-tempered pitch name, octave and cents', () => {
  assert.equal(frequencyToNote(440).name, 'A');
  assert.equal(frequencyToNote(440).octave, 4);
  assert.equal(frequencyToNote(261.625565).name, 'C');
  assert.equal(frequencyToNote(261.625565).octave, 4);
  assert.equal(frequencyToNote(440 * 2 ** (20/1200)).cents, 20);
  assert.equal(frequencyToNote(0), null);
});

test('pitch detection on isolated test frequencies', () => {
  for (const f of [110, 220, 261.625565, 440, 880, 1046.5]) {
    const result = estimatePitch(samples(f), rate);
    assert.ok(result);
    assert.ok(Math.abs(result.frequency - f)/f < 0.005);
    assert.equal(result.midi, frequencyToNote(f).midi);
  }
  assert.equal(estimatePitch(new Float32Array(8192), rate), null);
});

test('all 24 Camelot codes occur exactly once', () => {
  const keys = Array.from({ length: 12 }, (_, tonic) =>
    ['major','minor'].map(mode => toCamelot(tonic, mode).code)).flat();
  assert.equal(new Set(keys).size, 24);
  assert.equal(toCamelot(0, 'major').code, '8B');
  assert.equal(toCamelot(9, 'minor').code, '8A');
  assert.equal(toCamelot(7, 'major').code, '9B');
  assert.equal(toCamelot(8, 'minor').code, '1A');
});

test('key templates identify tonal evidence and reject single pitch or uniform noise', () => {
  assert.equal(estimateKey([1,.06,.53,.06,.8,.59,.08,.89,.06,.52,.08,.48]).code, '8B');
  const m = [1,.07,.52,.83,.06,.59,.08,.89,.56,.1,.51,.18];
  assert.equal(estimateKey(Array.from({ length: 12 }, (_, i) => m[(i + 3) % 12])).code, '8A');
  assert.equal(estimateKey([1,...Array(11).fill(0)]), null);
  assert.equal(estimateKey(Array(12).fill(1)), null);
});

test('spectral chroma maps a peak to the correct pitch class', () => {
  const spectrum = new Float32Array(4096).fill(-120);
  const bin = Math.round(440 * 8192 / rate);
  spectrum[bin-1] = -30; spectrum[bin] = -15; spectrum[bin+1] = -30;
  assert.equal(spectrumChroma(spectrum, rate, 8192).indexOf(1), 9);
  assert.equal(spectrumChroma(new Float32Array(4096).fill(-Infinity), rate, 8192), null);
});

test('scope zero crossing and time-window extent', () => {
  const s = samples(440);
  for (const milliseconds of [5,10,25,50,100]) {
    const {start, count} = scopeWindow(s, rate, milliseconds);
    assert.equal(count, rate * milliseconds / 1000);
    assert.ok(start >= 0 && start + count <= s.length);
    assert.ok(s[start-1] <= 0 && s[start] > 0);
  }
  assert.ok(Math.abs(rms(s) - 0.2/Math.sqrt(2)) < .001);
  assert.equal(dbfs(1), 0);
  assert.equal(dbfs(0), -Infinity);
});

test('Camelot selects at most three salient tones and does not chase tiny fluctuations', () => {
  const { selectCamelotTones } = require('../assets/audio-toys-analysis.js');
  assert.deepEqual(selectCamelotTones([.95,.8,.7,.65,.55,.4,.3,.2,.1,.05,0,0]), [0,1,2]);
  assert.deepEqual(selectCamelotTones([.9,.35,.2,0,0,0,0,0,0,0,0,0]), [0]);
  assert.deepEqual(selectCamelotTones(Array(12).fill(.02)), []);
  assert.deepEqual(selectCamelotTones([.9,.75,.57,.60,0,0,0,0,0,0,0,0], [0,1,2]), [0,1,2]);
  assert.deepEqual(selectCamelotTones([.9,.75,.57,.80,0,0,0,0,0,0,0,0], [0,1,2]), [0,1,3]);
});

test('scope history stores bounded min/max buckets, does not duplicate overlapping reads and leaves gaps',()=>{
  const {ScopeHistory}=require('../assets/audio-toys-analysis.js');
  const h=new ScopeHistory(100,10);
  h.push(Float32Array.from([-.5,.75,0,0,0,0,0,0,0,0]),1000,10);
  h.push(Float32Array.from([-.5,.75,0,0,0,0,0,0,0,0]),1000,10); // overlap is ignored
  h.push(Float32Array.from([-1,1,0,0,0,0,0,0,0,0]),1000,50);
  const {minimum,maximum,elapsedMs}=h.columns(50,5);
  assert.equal(minimum[0],-.5);assert.equal(maximum[0],.75);
  assert.equal(minimum[1],Infinity);assert.equal(maximum[2],-Infinity);
  assert.equal(minimum[4],-1);assert.equal(maximum[4],1);assert.equal(elapsedMs,50);
  h.push(Float32Array.of(.3),1000,180);const recent=h.columns(100,10);assert.equal(recent.minimum[0],Infinity);
  h.clear();assert.equal(h.columns(100,10).elapsedMs,0);
});
test('maximum oscilloscope history supports 1,000,000 milliseconds without raw audio storage',()=>{
  const {ScopeHistory}=require('../assets/audio-toys-analysis.js');
  const h=new ScopeHistory();
  assert.equal(h.capacity,100001);
  h.push(Float32Array.of(-.25,.25),1000,2);
  h.push(Float32Array.of(-.5,.5),1000,1000000);
  const c=h.columns(1000000,1000);
  assert.equal(c.minimum[0],-.25);assert.equal(c.maximum[999],.5);
  assert.equal(c.elapsedMs,1000000);
  assert.equal(c.minimum[500],Infinity);
});

test('log spectrum spans 20 Hz to 20 kHz, excludes DC and reports a peak bin',()=>{
  const {spectrumBands}=require('../assets/audio-toys-analysis.js');
  const data=new Float32Array(4096).fill(-Infinity),rate=48000,size=8192;
  data[0]=0;
  const bass=Math.round(80*size/rate),mid=Math.round(1000*size/rate),treble=Math.round(12000*size/rate);
  data[bass]=-23;data[mid]=-9;data[treble]=-30;
  const result=spectrumBands(data,rate,size,96);
  assert.equal(result.levels.length,96);assert.equal(result.minHz,20);assert.equal(result.maxHz,20000);
  assert.ok(Math.abs(result.peak.frequency-1000)<rate/size);assert.equal(result.peak.level,-9);
  assert.ok(result.levels.some(v=>v===-23));assert.ok(result.levels.some(v=>v===-30));
  assert.ok(result.levels.indexOf(-23)<result.levels.indexOf(-9));
  assert.ok(result.levels.indexOf(-9)<result.levels.indexOf(-30));
  assert.equal(spectrumBands(new Float32Array(4096).fill(-Infinity),rate,size).peak,null);
  assert.equal(spectrumBands(data,32000,size).maxHz,16000);
});
