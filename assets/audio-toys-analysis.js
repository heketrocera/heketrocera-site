/* Pure analysis helpers for the microphone instruments.
   No audio is produced, recorded, stored or sent to a server. */
(() => {
  "use strict";

  const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  const COLOURS = [
    "#fcb900", "#ffb347", "#ff6900", "#cf2e2e",
    "#9b51e0", "#6a5acd", "#0693e3", "#00d084",
    "#7bdcb5", "#ffd563", "#f78da7", "#ffffff"
  ];

  // Same numbered sectors pair a relative major with its relative minor.
  // These are pitch-class indices (C = 0) rather than artwork from a chart.
  const CAMELOT = [
    { number: 1, minor: 8, minorName: "A♭ minor", major: 11, majorName: "B major" },
    { number: 2, minor: 3, minorName: "E♭ minor", major: 6, majorName: "F♯ major" },
    { number: 3, minor: 10, minorName: "B♭ minor", major: 1, majorName: "D♭ major" },
    { number: 4, minor: 5, minorName: "F minor", major: 8, majorName: "A♭ major" },
    { number: 5, minor: 0, minorName: "C minor", major: 3, majorName: "E♭ major" },
    { number: 6, minor: 7, minorName: "G minor", major: 10, majorName: "B♭ major" },
    { number: 7, minor: 2, minorName: "D minor", major: 5, majorName: "F major" },
    { number: 8, minor: 9, minorName: "A minor", major: 0, majorName: "C major" },
    { number: 9, minor: 4, minorName: "E minor", major: 7, majorName: "G major" },
    { number: 10, minor: 11, minorName: "B minor", major: 2, majorName: "D major" },
    { number: 11, minor: 6, minorName: "F♯ minor", major: 9, majorName: "A major" },
    { number: 12, minor: 1, minorName: "C♯ minor", major: 4, majorName: "E major" }
  ];

  const mod = (number, base) => ((number % base) + base) % base;
  const clamp = (number, low, high) => Math.max(low, Math.min(number, high));

  function rms(samples) {
    if (!samples.length) return 0;
    let energy = 0;
    for (const sample of samples) energy += sample * sample;
    return Math.sqrt(energy / samples.length);
  }

  function dbfs(value) {
    return value > 0 ? 20 * Math.log10(value) : -Infinity;
  }

  function frequencyToNote(frequency) {
    if (!Number.isFinite(frequency) || frequency <= 0) return null;
    const midi = 69 + 12 * Math.log2(frequency / 440);
    const rounded = Math.round(midi);
    const pitchClass = mod(rounded, 12);
    return {
      frequency,
      midi: rounded,
      pitchClass,
      name: NOTES[pitchClass],
      octave: Math.floor(rounded / 12) - 1,
      cents: Math.round((midi - rounded) * 100)
    };
  }

  // Difference-function pitch estimator: average-downsample the most recent
  // ~170 ms, remove DC, and find the first strong period rather than simply
  // treating the loudest FFT harmonic as the fundamental.
  function estimatePitch(samples, sampleRate) {
    if (samples.length < 1024 || !(sampleRate > 0)) return null;
    const factor = Math.max(1, Math.floor(sampleRate / 12000));
    const inputRate = sampleRate / factor;
    const count = Math.min(2048, Math.floor(samples.length / factor));
    const signal = new Float32Array(count);
    const offset = samples.length - count * factor;
    let mean = 0;
    for (let i = 0; i < count; i++) {
      let value = 0;
      for (let j = 0; j < factor; j++) value += samples[offset + i * factor + j];
      signal[i] = value / factor;
      mean += signal[i];
    }
    mean /= count;
    for (let i = 0; i < count; i++) signal[i] -= mean;
    if (rms(signal) < 0.0018) return null;

    const minLag = Math.max(2, Math.floor(inputRate / 1500));
    const maxLag = Math.min(Math.ceil(inputRate / 55), Math.floor(count / 2) - 1);
    if (maxLag <= minLag + 1) return null;
    const windowSize = count - maxLag;
    const difference = new Float64Array(maxLag + 1);
    let running = 0;
    difference[0] = 1;
    for (let lag = 1; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i < windowSize; i++) {
        const delta = signal[i] - signal[i + lag];
        sum += delta * delta;
      }
      running += sum;
      difference[lag] = running > 0 ? sum * lag / running : 1;
    }

    let best = -1;
    for (let lag = minLag; lag < maxLag; lag++) {
      if (difference[lag] < 0.16) {
        while (lag + 1 < maxLag && difference[lag + 1] < difference[lag]) lag++;
        best = lag;
        break;
      }
    }
    if (best < 0) {
      for (let lag = minLag; lag < maxLag; lag++) {
        if (best < 0 || difference[lag] < difference[best]) best = lag;
      }
    }
    if (best < 1 || difference[best] > 0.28) return null;

    const left = difference[best - 1];
    const centre = difference[best];
    const right = difference[best + 1];
    const denominator = left - 2 * centre + right;
    const correction = denominator ? clamp(0.5 * (left - right) / denominator, -0.5, 0.5) : 0;
    const frequency = inputRate / (best + correction);
    const note = frequencyToNote(frequency);
    return note && { ...note, confidence: 1 - centre };
  }

  // Fold salient, interpolated spectral peaks into twelve pitch classes.
  // Avoid letting a dense collection of very weak bins dominate the result.
  function spectrumChroma(spectrum, sampleRate, fftSize) {
    if (!spectrum.length || !(sampleRate > 0) || !(fftSize > 0)) return null;
    const binHz = sampleRate / fftSize;
    const low = Math.max(1, Math.ceil(55 / binHz));
    const high = Math.min(spectrum.length - 2, Math.floor(2600 / binHz));
    if (high <= low) return null;
    let loudest = -Infinity;
    for (let i = low; i <= high; i++) loudest = Math.max(loudest, spectrum[i]);
    if (!Number.isFinite(loudest) || loudest < -82) return null;
    const peaks = [];
    for (let i = low; i <= high; i++) {
      const a = spectrum[i - 1], b = spectrum[i], c = spectrum[i + 1];
      if (!Number.isFinite(b) || b < Math.max(-90, loudest - 36) || b < a || b <= c) continue;
      const denominator = a - 2 * b + c;
      const adjustment = Number.isFinite(denominator) && denominator !== 0
        ? clamp(0.5 * (a - c) / denominator, -0.5, 0.5) : 0;
      const frequency = (i + adjustment) * binHz;
      const note = frequencyToNote(frequency);
      if (note) peaks.push({ ...note, weight: 10 ** ((b - loudest) / 20) });
    }
    if (!peaks.length) return null;
    const chroma = new Float64Array(12);
    // High-frequency harmonics usually carry less independent tonal evidence.
    peaks.sort((a, b) => a.frequency - b.frequency);
    for (const peak of peaks.slice(0, 120)) {
      const harmonic = peaks.some(other => other.frequency < peak.frequency * 0.6 &&
        other.weight > peak.weight * 0.8 &&
        Math.abs(peak.frequency / other.frequency - Math.round(peak.frequency / other.frequency)) < 0.025);
      chroma[peak.pitchClass] += peak.weight * (harmonic ? 0.38 : 1);
    }
    const total = chroma.reduce((sum, value) => sum + value, 0);
    if (!(total > 0)) return null;
    return Array.from(chroma, value => value / total);
  }

  // Heuristic tonal templates: tonic, third, dominant, and the other
  // diatonic pitch classes. Minor/major remain an estimate, not a fact.
  const MAJOR = [1, 0.06, 0.53, 0.06, 0.80, 0.59, 0.08, 0.89, 0.06, 0.52, 0.08, 0.48];
  const MINOR = [1, 0.07, 0.52, 0.83, 0.06, 0.59, 0.08, 0.89, 0.56, 0.1, 0.51, 0.18];

  function correlation(a, b) {
    const avgA = a.reduce((sum, value) => sum + value, 0) / a.length;
    const avgB = b.reduce((sum, value) => sum + value, 0) / b.length;
    let product = 0, energyA = 0, energyB = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i] - avgA, y = b[i] - avgB;
      product += x * y; energyA += x * x; energyB += y * y;
    }
    const denominator = Math.sqrt(energyA * energyB);
    return denominator ? product / denominator : 0;
  }

  function toCamelot(tonic, mode) {
    const sector = CAMELOT.find(key => key[mode] === tonic);
    if (!sector) return null;
    return {
      tonic,
      mode,
      number: sector.number,
      letter: mode === "minor" ? "A" : "B",
      code: String(sector.number) + (mode === "minor" ? "A" : "B"),
      name: sector[mode + "Name"]
    };
  }

  function estimateKey(chroma) {
    if (!chroma || chroma.length !== 12) return null;
    const total = Array.from(chroma).reduce((sum, value) => sum + Math.max(0, value), 0);
    if (!total) return null;
    const vector = Array.from(chroma, value => Math.max(0, value) / total);
    // A pure note or only two salient pitch classes is insufficient evidence.
    if (vector.filter(value => value > 0.075).length < 3) return null;
    const scores = [];
    for (let tonic = 0; tonic < 12; tonic++) {
      for (const [mode, profile] of [["major", MAJOR], ["minor", MINOR]]) {
        const rotated = vector.map((_, pitch) => profile[mod(pitch - tonic, 12)]);
        scores.push({ tonic, mode, score: correlation(vector, rotated) });
      }
    }
    scores.sort((a, b) => b.score - a.score);
    const best = scores[0], margin = best.score - scores[1].score;
    if (best.score < 0.43 || margin < 0.045) return null;
    return { ...toCamelot(best.tonic, best.mode), score: best.score, margin };
  }

  // Limit the Camelot wheel to three genuinely prominent pitch classes.
  // A small incumbent bias prevents neighbouring strengths from trading
  // places on every frame without preventing a markedly stronger note
  // from taking over. The chromatic display does not use this filter.
  function selectCamelotTones(levels, previous = []) {
    const strongest = Math.max(0, ...levels);
    const cutoff = Math.max(0.055, strongest * 0.46);
    return Array.from(levels, (level, pitchClass) => ({
      pitchClass, level, rank: level * (previous.includes(pitchClass) ? 1.12 : 1)
    })).filter(tone => tone.level >= cutoff)
      .sort((a, b) => b.rank - a.rank || a.pitchClass - b.pitchClass)
      .slice(0, 3).map(tone => tone.pitchClass);
  }

  // Find a rising crossing near the start of a requested visible time window.
  // At low level the scope stays free-running instead of jittering on noise.
  function scopeWindow(samples, sampleRate, milliseconds) {
    const count = clamp(Math.round(sampleRate * milliseconds / 1000), 2, samples.length);
    const latest = samples.length - count;
    if (latest <= 0 || rms(samples) < 0.002) return { start: Math.max(0, latest), count };
    const earliest = Math.max(1, latest - Math.floor(count * 0.65));
    for (let i = latest; i >= earliest; i--) {
      if (samples[i - 1] <= 0 && samples[i] > 0 && samples[i] - samples[i - 1] > 0.0005) {
        return { start: i, count };
      }
    }
    return { start: latest, count };
  }

  // Long time windows retain only 10 ms min/max amplitude buckets, not
  // raw audio. A fixed ring covers 1,000,000 ms without unbounded memory.
  class ScopeHistory {
    constructor(maxMs = 1000000, bucketMs = 10) {
      this.bucketMs = bucketMs;
      this.capacity = Math.ceil(maxMs / bucketMs) + 1;
      this.minimum = new Float32Array(this.capacity);
      this.maximum = new Float32Array(this.capacity);
      this.ids = new Float64Array(this.capacity);
      this.clear();
    }

    clear() {
      this.ids.fill(-1);
      this.firstMs = null;
      this.endMs = null;
    }

    push(samples, sampleRate, endMs) {
      if (!samples.length || !Number.isFinite(endMs) || !(sampleRate > 0)) return;
      if (this.endMs !== null && endMs <= this.endMs) return;
      const step = 1000 / sampleRate;
      // An analyser buffer overlaps earlier reads: process only the new
      // samples. If the browser stopped delivering frames, retain the gap.
      const newCount = this.endMs === null ? samples.length
        : Math.min(samples.length, Math.max(0, Math.round((endMs - this.endMs) / step)));
      const from = samples.length - newCount;
      const start = Math.max(0, endMs - newCount * step);
      if (newCount && this.firstMs === null) this.firstMs = start;
      for (let i = from; i < samples.length; i++) {
        const at = endMs - (samples.length - i) * step;
        if (at < 0) continue;
        const id = Math.floor(at / this.bucketMs);
        const slot = id % this.capacity;
        const sample = samples[i];
        if (this.ids[slot] !== id) {
          this.ids[slot] = id;
          this.minimum[slot] = sample;
          this.maximum[slot] = sample;
        } else {
          this.minimum[slot] = Math.min(this.minimum[slot], sample);
          this.maximum[slot] = Math.max(this.maximum[slot], sample);
        }
      }
      this.endMs = endMs;
    }

    columns(windowMs, count) {
      const minimum = new Float32Array(count).fill(Infinity);
      const maximum = new Float32Array(count).fill(-Infinity);
      if (this.endMs === null || count < 1 || windowMs <= 0) return {minimum, maximum, elapsedMs:0};
      const start = this.endMs - windowMs;
      const first = Math.max(0, Math.floor(start / this.bucketMs));
      const last = Math.floor(this.endMs / this.bucketMs);
      for (let id = Math.max(first, last - this.capacity + 1); id <= last; id++) {
        const slot = id % this.capacity;
        if (this.ids[slot] !== id) continue;
        const x = clamp(Math.floor(((id + .5) * this.bucketMs - start) / windowMs * count), 0, count - 1);
        minimum[x] = Math.min(minimum[x], this.minimum[slot]);
        maximum[x] = Math.max(maximum[x], this.maximum[slot]);
      }
      return {minimum, maximum, elapsedMs:Math.min(windowMs, Math.max(0, this.endMs - (this.firstMs ?? this.endMs)))};
    }
  }

  // Logarithmic frequency bands with the strongest FFT bin in each band.
  // Levels are spectral magnitudes in dBFS, not an equaliser gain curve.
  function spectrumBands(data, sampleRate, fftSize, count=96, low=20, high=20000) {
    count=Math.max(1,Math.min(256,Math.round(count)||96));
    const levels=new Float32Array(count).fill(-Infinity);
    const binHz=sampleRate/fftSize;
    const maxHz=Math.min(high,sampleRate/2);
    const minHz=low;
    if(!data?.length||!(binHz>0)||!(maxHz>minHz))return {levels,minHz,maxHz,peak:null};
    const first=Math.max(1,Math.ceil(minHz/binHz));
    const last=Math.min(data.length-1,Math.floor(maxHz/binHz));
    if(first>last)return {levels,minHz,maxHz,peak:null};
    const ratio=maxHz/minHz;
    let peak=null;
    for(let i=first;i<=last;i++){
      const level=data[i];
      if(Number.isFinite(level)&&(!peak||level>peak.level))peak={frequency:i*binHz,level};
    }
    for(let i=0;i<count;i++){
      const a=minHz*ratio**(i/count),b=minHz*ratio**((i+1)/count);
      let from=Math.max(first,Math.ceil(a/binHz)),to=Math.min(last,Math.ceil(b/binHz)-1);
      if(i===count-1)to=last;
      if(to<from){from=to=clamp(Math.round(Math.sqrt(a*b)/binHz),first,last);}
      for(let bin=from;bin<=to;bin++)if(Number.isFinite(data[bin]))levels[i]=Math.max(levels[i],data[bin]);
    }
    return {levels,minHz,maxHz,peak};
  }

  const api = { NOTES, COLOURS, CAMELOT, clamp, rms, dbfs, frequencyToNote, estimatePitch, spectrumChroma, toCamelot, estimateKey, selectCamelotTones, scopeWindow, ScopeHistory, spectrumBands };
  if (typeof module === "object" && module.exports) module.exports = api;
  else window.AudioToysAnalysis = Object.freeze(api);
})();
