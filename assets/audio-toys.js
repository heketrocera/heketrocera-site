(() => {
  "use strict";

  const A = window.AudioToysAnalysis;
  if (!A) return;
  const { NOTES, COLOURS, CAMELOT, clamp, rms, dbfs, estimatePitch,
    spectrumChroma, estimateKey, selectCamelotTones, scopeWindow, ScopeHistory, spectrumBands } = A;

  // Both visualisers and the opt-in live monitor share one explicitly
  // selected audio input. Nothing is played unless the monitor is enabled;
  // no video frames are read.
  class AudioInput {
    constructor(select, help) {
      this.clients = new Set();
      this.session = null;
      this.pending = null;
      this.select = select;
      this.help = help;
      this.mode = select.value === "tab" ? "tab" : "microphone";
      select.addEventListener("change", () => {
        if (this.clients.size || this.pending) {
          select.value = this.mode;
          return;
        }
        this.mode = select.value === "tab" ? "tab" : "microphone";
        this.refreshControls();
      });
      this.refreshControls();
    }

    get label() {
      return this.mode === "tab" ? "Tab audio" : "Microphone";
    }

    refreshControls() {
      this.select.disabled = Boolean(this.clients.size || this.pending);
      this.help.textContent = this.select.disabled
        ? "Stop listening, monitoring and microphone FX before changing audio source."
        : this.mode === "tab"
          ? "Start a visualiser or monitor, select a browser tab and enable sharing of its audio."
          : "Start a visualiser or monitor to allow microphone access.";
    }

    async acquire(client) {
      this.clients.add(client);
      this.refreshControls();
      try {
        if (this.session) {
          if (this.session.context.state === "suspended") await this.session.context.resume();
          return this.session;
        }
        if (!this.pending) {
          this.pending = this.open().finally(() => {
            this.pending = null;
            this.refreshControls();
          });
        }
        return await this.pending;
      } catch (error) {
        this.clients.delete(client);
        this.refreshControls();
        throw error;
      }
    }

    async open() {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!window.isSecureContext || !Context) {
        throw new Error("Audio input requires a supported browser on HTTPS or localhost.");
      }
      const tab = this.mode === "tab";
      if (tab && !navigator.mediaDevices?.getDisplayMedia) {
        throw new Error("Tab sharing is unavailable in this browser. Try desktop Chrome or Edge.");
      }
      if (!tab && !navigator.mediaDevices?.getUserMedia) {
        throw new Error("Microphone input is unavailable. Try Browser tab instead.");
      }
      // Create the audio context during the click that initiated the request.
      const context = new Context();
      let stream;
      try {
        stream = tab
          ? await navigator.mediaDevices.getDisplayMedia({
            video: { displaySurface: "browser" },
            audio: true,
            selfBrowserSurface: "exclude",
            systemAudio: "exclude",
            surfaceSwitching: "exclude",
            monitorTypeSurfaces: "exclude",
            windowAudio: "exclude"
          })
          : await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
            video: false
          });
        if (!this.clients.size) throw new Error("Audio input request was cancelled.");
        if (tab) {
          const surface = stream.getVideoTracks()[0]?.getSettings?.().displaySurface;
          if (surface && surface !== "browser") {
            throw new Error("Please select a browser tab, not a window or entire screen.");
          }
          if (!stream.getAudioTracks().length) {
            throw new Error("No tab audio was shared. Try again and enable Share tab audio.");
          }
        }
        const source = context.createMediaStreamSource(stream);
        const analyser = context.createAnalyser();
        // Preserve the full 100 ms scope window on higher-rate devices too.
        analyser.fftSize = Math.min(32768, Math.max(8192,
          2 ** Math.ceil(Math.log2(context.sampleRate * 0.15))));
        analyser.smoothingTimeConstant = 0.25;
        source.connect(analyser);
        if (context.state === "suspended") await context.resume();
        if (!this.clients.size) throw new Error("Audio input request was cancelled.");
        const session = { context, stream, source, analyser, mode: tab ? "tab" : "microphone" };
        this.session = session;
        // Ending the browser's share (video or audio) stops both instruments.
        stream.getTracks().forEach(track => track.addEventListener("ended", () => {
          if (this.session !== session) return;
          const clients = [...this.clients];
          this.closeSession();
          this.clients.clear();
          this.refreshControls();
          clients.forEach(client => client.inputEnded());
        }, { once: true }));
        return session;
      } catch (error) {
        stream?.getTracks().forEach(track => track.stop());
        if (context.state !== "closed") await context.close().catch(() => {});
        throw error;
      }
    }

    release(client) {
      this.clients.delete(client);
      if (!this.clients.size) this.closeSession();
      this.refreshControls();
    }

    closeSession() {
      const session = this.session;
      this.session = null;
      if (!session) return;
      session.stream.getTracks().forEach(track => track.stop());
      try { session.source.disconnect(); } catch { /* Already disconnected. */ }
      if (session.context.state !== "closed") session.context.close().catch(() => {});
    }

    dispose() {
      const clients = [...this.clients];
      this.clients.clear();
      this.closeSession();
      this.refreshControls();
      clients.forEach(client => client.inputEnded());
    }
  }

  function errorMessage(error, mode) {
    const tab = mode === "tab";
    if (error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError")
      return tab ? "Tab sharing was cancelled or denied. Try again."
        : "Microphone permission was denied. Allow access or select Browser tab.";
    if (error?.name === "NotFoundError") return tab ? "No shareable tab was found." : "No microphone was found. Select Browser tab instead.";
    if (error?.name === "NotReadableError") return "The selected audio source is unavailable or in use.";
    return error?.message || "Audio input failed.";
  }

  class Instrument {
    constructor(root, input) {
      this.root = root;
      this.input = input;
      this.button = root.querySelector("[data-listen]");
      this.stateElement = root.querySelector("[data-instrument-status]");
      this.canvas = root.querySelector("canvas");
      this.ctx = this.canvas.getContext("2d");
      this.session = null;
      this.running = false;
      this.pending = false;
      this.animation = 0;
      this.width = 1;
      this.height = 1;
      this.button.addEventListener("click", () => this.running ? this.stop() : this.start());
    }

    initialize() {
      if (!this.ctx) {
        this.button.disabled = true;
        this.setStatus("error", "Canvas is unavailable in this browser.");
        return;
      }
      if (window.ResizeObserver) {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.canvas);
      } else {
        window.addEventListener("resize", () => this.resize());
      }
      this.resize();
      if (document.fonts?.load) {
        Promise.allSettled([
          document.fonts.load('300 16px "Copperplate Light"'),
          document.fonts.load('400 16px "WF Fafner"')
        ]).then(() => { if (!this.running) this.render(); });
      }
    }

    resize() {
      if (!this.ctx) return;
      const bounds = this.canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = bounds.width;
      this.height = bounds.height;
      const pixelWidth = Math.max(1, Math.round(bounds.width * dpr));
      const pixelHeight = Math.max(1, Math.round(bounds.height * dpr));
      if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
      if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!this.running) this.render();
    }

    setStatus(state, message) {
      this.root.dataset.state = state;
      this.stateElement.textContent = message;
    }

    async start() {
      if (this.running || this.pending || !this.ctx) return;
      this.pending = true;
      this.button.disabled = true;
      this.button.textContent = "Connecting…";
      this.setStatus("pending", this.input.mode === "tab"
        ? "Waiting for tab selection and audio sharing." : "Waiting for microphone permission.");
      try {
        const session = await this.input.acquire(this);
        if (!this.pending) {
          this.input.release(this);
          return;
        }
        this.session = session;
        this.timeData = new Float32Array(session.analyser.fftSize);
        this.frequencyData = new Float32Array(session.analyser.frequencyBinCount);
        this.reset();
        this.running = true;
        this.button.textContent = "Stop Listening";
        this.button.setAttribute("aria-pressed", "true");
        this.setStatus("listening", this.input.label + " on");
        this.animation = requestAnimationFrame(time => this.tick(time));
      } catch (error) {
        this.input.release(this);
        this.setStatus("error", errorMessage(error, this.input.mode));
        this.button.textContent = "Begin Listening";
      } finally {
        this.pending = false;
        this.button.disabled = false;
      }
    }

    tick(time) {
      if (!this.running || !this.session) return;
      this.analyse(time);
      this.render();
      this.animation = requestAnimationFrame(next => this.tick(next));
    }

    stop() {
      this.finish("idle", "Input off");
      this.input.release(this);
    }

    inputEnded() {
      this.finish("idle", "Input off");
    }

    finish(state, message) {
      this.running = false;
      this.pending = false;
      cancelAnimationFrame(this.animation);
      this.session = null;
      this.button.disabled = false;
      this.button.textContent = "Begin Listening";
      this.button.setAttribute("aria-pressed", "false");
      this.setStatus(state, message);
      this.reset();
      if (this.ctx) this.render();
    }
  }

  function text(ctx, textValue, x, y, size, colour = "#ffd563", weight = "300", family = '"Copperplate Light", Copperplate, Georgia, serif') {
    ctx.save();
    ctx.fillStyle = colour;
    ctx.font = `${weight} ${size}px ${family}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(textValue, x, y);
    ctx.restore();
  }

  function glowStroke(ctx, colour, width, glow) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.shadowColor = colour;
    ctx.shadowBlur = glow;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  class SelectableInstrument extends Instrument {
    constructor(root, input, selector) {
      super(root, input);
      this.signal = root.querySelector(selector);
      this.externalSources = {};
      this.signal?.addEventListener("change", () => this.selectSignal());
    }

    // Local analyser selection does not request capture or create audio routes.
    sourceLabel(name) { return name === "pad" ? "Stridulator output" : "Live monitor output"; }

    setExternalSource(name, session) {
      if (!["pad", "monitor"].includes(name)) return;
      const old = this.externalSources[name];
      if (old?.analyser === session?.analyser) return;
      if (this.externalName === name) this.finish("idle", this.sourceLabel(name) + " off");
      if (session) this.externalSources[name] = session;
      else delete this.externalSources[name];
      if (this.signal) {
        const option = this.signal.options[name === "pad" ? 1 : 2];
        if (option) option.disabled = !session;
        if (!session && this.signal.value === name) {
          this.signal.value = "input";
          this.setStatus("idle", this.sourceLabel(name) + " off. Shared input available.");
        }
      }
    }

    async start() {
      const name = this.signal?.value || "input";
      if (name === "input") {
        if (this.signal) this.signal.disabled = true;
        try { await super.start(); }
        finally { if (this.signal) this.signal.disabled = false; }
        return;
      }
      if (this.running || this.pending || !this.ctx) return;
      const session = this.externalSources[name];
      if (!session || session.context.state === "closed") {
        this.setStatus("idle", "Enable " + this.sourceLabel(name).toLowerCase() + " first.");
        return;
      }
      this.session = session;
      this.externalName = name;
      this.timeData = new Float32Array(session.analyser.fftSize);
      this.frequencyData = new Float32Array(session.analyser.frequencyBinCount);
      this.reset();
      this.running = true;
      this.button.textContent = "Stop Listening";
      this.button.setAttribute("aria-pressed", "true");
      this.setStatus("listening", this.sourceLabel(name));
      this.animation = requestAnimationFrame(time => this.tick(time));
    }

    selectSignal() {
      if (this.pending) return;
      const wasRunning = this.running;
      if (wasRunning) this.stop();
      if (wasRunning) return this.start();
      this.setStatus("idle", (this.signal.value === "input" ? "Shared input" : this.sourceLabel(this.signal.value)) + " selected. Begin listening.");
    }

    stop() {
      if (this.externalName) this.finish("idle", this.sourceLabel(this.externalName) + " display off");
      else super.stop();
    }
    finish(state, message) {
      this.externalName = null;
      super.finish(state, message);
    }

  }

  class KeyInstrument extends SelectableInstrument {
    constructor(root, input) {
      super(root, input, "[data-key-source]");
      this.mode = "chromatic";
      this.modeButtons = [...root.querySelectorAll("[data-key-mode]")];
      this.value = root.querySelector("[data-key-value]");
      this.detail = root.querySelector("[data-key-detail]");
      this.modeNote = root.querySelector("[data-key-note]");
      this.modeButtons.forEach(button => button.addEventListener("click", () => this.selectMode(button.dataset.keyMode)));
      this.reset();
      this.selectMode("chromatic");
      this.initialize();
    }

    reset() {
      this.pitch = null;
      this.key = null;
      this.history = [];
      this.candidate = null;
      this.candidateCount = 0;
      this.lastSignal = 0;
      this.lastKey = 0;
      this.lastAnalysis = -Infinity;
      this.lastKeyAnalysis = -Infinity;
      this.liveTarget = new Float32Array(12);
      this.liveGlow = new Float32Array(12);
      this.camelotTones = [];
      this.updateReadout();
    }

    selectMode(mode) {
      if (mode !== "chromatic" && mode !== "camelot") return;
      this.mode = mode;
      this.root.dataset.mode = mode;
      this.modeButtons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.keyMode === mode)));
      this.canvas.setAttribute("aria-label", mode === "chromatic"
        ? "Chromatic pitch rings" : "Camelot major and minor key wheel");
      this.modeNote.textContent = mode === "chromatic"
        ? "All detected pitch classes illuminate together; the strongest tone appears in the centre and readout."
        : "The strongest few pitches illuminate their corresponding major and minor tonic segments. A bright outline marks the estimated key; its relative key has a softer outline.";
      this.updateReadout();
      if (this.ctx) this.render();
    }

    analyse(time) {
      // Pitch activity responds quickly; key estimation deliberately uses
      // a longer history and a separate update interval.
      if (time - this.lastAnalysis < 55) return;
      this.lastAnalysis = time;
      const { analyser, context } = this.session;
      analyser.getFloatTimeDomainData(this.timeData);
      analyser.getFloatFrequencyData(this.frequencyData);

      this.liveTarget.fill(0);
      const level = rms(this.timeData);
      if (level >= 0.0015) {
        this.pitch = estimatePitch(this.timeData, context.sampleRate);
        const chroma = spectrumChroma(this.frequencyData, context.sampleRate, analyser.fftSize);
        if (chroma) {
          const strongest = Math.max(...chroma);
          // A normalized but nearly flat spectrum should not falsely
          // illuminate every segment at maximum brightness.
          const contrast = clamp((strongest - 1 / 12) / 0.16, 0, 1);
          const strength = clamp(Math.sqrt(level / 0.035), 0.18, 1);
          if (strongest > 0) {
            chroma.forEach((value, i) => {
              this.liveTarget[i] = Math.pow(Math.max(0, (value / strongest - 0.065) / 0.935), 0.65)
                * contrast * strength;
            });
          }
          this.lastSignal = time;
          if (time - this.lastKeyAnalysis >= 160) {
            this.lastKeyAnalysis = time;
            this.history.push({ time, chroma });
            this.history = this.history.filter(entry => time - entry.time <= 10000);
            if (this.history.length >= 12 && time - this.history[0].time >= 1800) {
              const aggregate = new Float64Array(12);
              for (const entry of this.history) {
                const weight = 0.6 + 0.4 * (1 - (time - entry.time) / 10000);
                entry.chroma.forEach((value, i) => { aggregate[i] += value * weight; });
              }
              const result = estimateKey(aggregate);
              if (result) {
                if (this.candidate === result.code) this.candidateCount++;
                else { this.candidate = result.code; this.candidateCount = 1; }
                if (this.candidateCount >= 3) {
                  this.key = result;
                  this.lastKey = time;
                }
              } else {
                this.candidate = null;
                this.candidateCount = 0;
                if (time - this.lastKey > 1600) this.key = null;
              }
            }
          }
        }
        // A clear isolated pitch should also light the two corresponding
        // tonic segments, even if it cannot establish a musical key.
        if (this.pitch) {
          const p = this.pitch.pitchClass;
          const competingPitches = chroma?.filter(value => value > 0.16).length || 0;
          if (competingPitches <= 1 || chroma[p] >= 0.10) {
            this.liveTarget[p] = Math.max(this.liveTarget[p], clamp(Math.sqrt(level / 0.035), 0.25, 1));
          }
        }
      } else {
        this.pitch = null;
      }

      if (time - this.lastSignal > 1600) {
        this.history = [];
        this.key = null;
        this.candidate = null;
        this.candidateCount = 0;
      }
      this.updateReadout();
    }

    prominentTone() {
      const strength = Math.max(...this.liveTarget);
      if (strength < 0.04) return null;
      let pitchClass = this.liveTarget.indexOf(strength);
      // Prefer an actual fundamental in the event of a near tie, but do not
      // let a spurious chord subharmonic override stronger spectral evidence.
      if (this.pitch && this.liveTarget[this.pitch.pitchClass] >= strength - 0.015)
        pitchClass = this.pitch.pitchClass;
      const precise = this.pitch?.pitchClass === pitchClass ? this.pitch : null;
      return { pitchClass, name: NOTES[pitchClass], label: precise ? precise.name + precise.octave : NOTES[pitchClass], precise };
    }

    updateReadout() {
      const tone = this.prominentTone();
      if (this.mode === "camelot") {
        this.value.textContent = this.key?.code || tone?.label || "—";
        this.detail.textContent = this.key
          ? this.key.name + (tone ? " · prominent tone: " + tone.label : "")
          : this.running && tone ? "Prominent tone · estimating key…"
          : this.running ? "Listening for tonal context…" : "Estimated key";
      } else {
        this.value.textContent = tone?.label || "—";
        this.detail.textContent = tone?.precise
          ? `${tone.precise.frequency.toFixed(1)} Hz · ${tone.precise.cents > 0 ? "+" : ""}${tone.precise.cents} cents`
          : tone ? "Dominant spectral pitch class"
          : this.running ? "Waiting for a clear pitch…" : "Detected pitch";
      }
    }

    render() {
      const { ctx, width: w, height: h } = this;
      if (!w || !h) return;
      const size = Math.min(w, h);
      // Shared fast attack and phosphor-like decay for both displays.
      this.liveGlow.forEach((value, i) => {
        const target = this.liveTarget[i];
        this.liveGlow[i] = value + (target - value) * (target > value ? 0.48 : 0.11);
      });
      const x = w / 2, y = h / 2;
      ctx.clearRect(0, 0, w, h);
      const background = ctx.createRadialGradient(x, y, 0, x, y, size / 2);
      background.addColorStop(0, "#1a160d");
      background.addColorStop(0.68, "#090805");
      background.addColorStop(1, "#030302");
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, w, h);
      if (this.mode === "camelot") this.drawCamelot(x, y, size);
      else this.drawChromatic(x, y, size);
    }

    drawChromatic(x, y, size) {
      const ctx = this.ctx;
      const tone = this.prominentTone();
      const active = tone?.pitchClass;
      // Preserve the original twelve concentric rings and note colours.
      // Every salient pitch gets its own ring, with the prominent one brightest.
      for (let index = 0; index < NOTES.length; index++) {
        const radius = size * (0.07 + index * 0.0335);
        const intensity = clamp(this.liveGlow[index], 0, 1);
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        glowStroke(ctx, "rgba(255,213,99,0.13)", 1, 0);
        if (intensity > 0.012 || index === active) {
          const dominant = active === index;
          ctx.save();
          ctx.globalAlpha = dominant ? Math.max(0.6, intensity) : Math.min(0.85, intensity);
          glowStroke(ctx, COLOURS[index], dominant ? Math.max(2.4, size * 0.007)
            : Math.max(1.3, size * (0.002 + intensity * 0.004)), size * intensity * 0.05);
          ctx.restore();
        }
      }
      const colour = active === undefined ? "#8d7343" : COLOURS[active];
      ctx.shadowColor = colour;
      ctx.shadowBlur = active === undefined ? 0 : size * 0.025;
      text(ctx, tone?.label || "—", x, y, Math.max(16, size * 0.063), colour);
      ctx.shadowBlur = 0;
      if (tone?.precise) text(ctx, tone.precise.frequency.toFixed(1) + " Hz", x, y + size * 0.066,
        Math.max(9, size * 0.024), "#e0bc73");
    }

    segment(cx, cy, inner, outer, from, to) {
      const ctx = this.ctx;
      ctx.beginPath();
      ctx.arc(cx, cy, outer, from, to);
      ctx.arc(cx, cy, inner, to, from, true);
      ctx.closePath();
    }

    drawCamelot(x, y, size) {
      const ctx = this.ctx;
      const active = this.key;
      const tone = this.prominentTone();
      this.camelotTones = selectCamelotTones(this.liveGlow, this.camelotTones);
      const step = Math.PI * 2 / 12;
      const rings = [
        { letter: "A", property: "minor", inner: size * 0.19, outer: size * 0.315 },
        { letter: "B", property: "major", inner: size * 0.322, outer: size * 0.46 }
      ];
      for (const ring of rings) {
        for (const sector of CAMELOT) {
          const angle = -Math.PI / 2 + sector.number * step;
          const gap = 0.018;
          const code = sector.number + ring.letter;
          const selected = active?.code === code;
          const relative = active?.number === sector.number && active?.letter !== ring.letter;
          const tonic = sector[ring.property];
          const colour = COLOURS[tonic];
          const intensity = this.camelotTones.includes(tonic) ? clamp(this.liveGlow[tonic], 0, 1) : 0;
          this.segment(x, y, ring.inner, ring.outer, angle - step / 2 + gap, angle + step / 2 - gap);
          ctx.fillStyle = "#14110d";
          ctx.fill();
          const alpha = Math.max(selected ? 0.40 : relative ? 0.12 : 0, intensity * 0.65);
          if (alpha > 0.015) {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = colour;
            ctx.shadowColor = colour;
            ctx.shadowBlur = intensity * size * 0.028;
            ctx.fill();
            ctx.restore();
          }
          // The bright gold border identifies the key estimate independently
          // of live pitch activity; the paired key receives a subtler border.
          glowStroke(ctx, selected ? "#ffe5a0" : relative ? "#bca16c" : "#604d2a",
            selected ? 2.8 : relative ? 1.5 : 0.8, selected ? size * 0.015 : 0);
          const at = (ring.inner + ring.outer) / 2;
          text(ctx, code, x + Math.cos(angle) * at, y + Math.sin(angle) * at,
            Math.max(9, size * 0.033), selected || intensity > 0.30 ? "#fff1bf" : "#d6b46c");
        }
      }
      const centre = active?.code || tone?.label || "—";
      text(ctx, centre, x, y - size * 0.015, Math.max(20, size * 0.084),
        active ? "#ffe3a0" : tone ? COLOURS[tone.pitchClass] : "#8d7343",
        "400", '"WF Fafner", Georgia, serif');
      text(ctx, active?.name || (tone ? "PROMINENT TONE" : "KEY ESTIMATE"), x, y + size * 0.069,
        Math.max(8, size * 0.026), "#c8aa6a");
    }
  }

  class SpectrumInstrument extends SelectableInstrument {
    constructor(root,input) {
      super(root,input,"[data-spectrum-source]");
      this.range=root.querySelector("[data-spectrum-range]");
      this.hold=root.querySelector("[data-spectrum-hold]");
      this.clear=root.querySelector("[data-spectrum-clear]");
      this.frequency=root.querySelector("[data-spectrum-frequency]");
      this.level=root.querySelector("[data-spectrum-level]");
      this.holding=false;
      this.range.addEventListener("change",()=>this.render());
      this.hold.addEventListener("click",()=>this.setPeakHold(!this.holding));
      this.clear.addEventListener("click",()=>{this.held.fill(-Infinity);this.render();});
      this.clear.disabled=true;
      this.reset();this.initialize();
    }

    setPeakHold(holding) {
      this.holding=Boolean(holding);
      this.hold.setAttribute("aria-pressed",String(this.holding));
      this.hold.textContent=this.holding?"Peak hold on":"Peak hold off";
      this.clear.disabled=!this.holding;
      this.held.fill(-Infinity);this.render();
    }

    reset() {
      this.bands=new Float32Array(96).fill(-Infinity);
      this.held=new Float32Array(96).fill(-Infinity);
      this.minHz=20;this.maxHz=20000;
      this.lastAnalysis=-Infinity;this.lastReadout=-Infinity;
      this.frequency.textContent="—";this.level.textContent="—";
    }

    analyse(time) {
      if(time-this.lastAnalysis<40)return;
      this.lastAnalysis=time;
      const {analyser,context}=this.session;
      analyser.getFloatFrequencyData(this.frequencyData);
      const frame=spectrumBands(this.frequencyData,context.sampleRate,analyser.fftSize,this.bands.length);
      this.bands=frame.levels;this.minHz=frame.minHz;this.maxHz=frame.maxHz;
      if(this.holding)for(let i=0;i<this.held.length;i++)this.held[i]=Math.max(this.held[i],this.bands[i]);
      if(time-this.lastReadout>=180){
        this.lastReadout=time;
        const peak=frame.peak;
        this.frequency.textContent=peak&&peak.level>-120?this.formatHz(peak.frequency,true):"—";
        this.level.textContent=peak&&peak.level>-120?Math.min(0,peak.level).toFixed(1)+" dBFS":"—";
      }
    }

    formatHz(frequency,withUnit=false){
      if(frequency>=1000)return Number((frequency/1000).toFixed(withUnit?2:1))+(withUnit?" kHz":"k");
      return Math.round(frequency)+(withUnit?" Hz":"");
    }

    render() {
      const {ctx,width:w,height:h}=this;
      if(!ctx||w<60||h<50)return;
      const left=w<300?34:46,right=12,top=15,bottom=26;
      const width=w-left-right,height=h-top-bottom;
      if(width<30||height<20)return;
      const floor=-(Number(this.range.value)||100);
      const maxHz=Math.max(this.minHz*1.01,this.maxHz);
      const x=hz=>left+Math.log(hz/this.minHz)/Math.log(maxHz/this.minHz)*width;
      const y=db=>top+clamp(-db/-floor,0,1)*height;
      ctx.clearRect(0,0,w,h);
      const background=ctx.createRadialGradient(w/2,h/2,0,w/2,h/2,w/2);
      background.addColorStop(0,"#1d160a");background.addColorStop(1,"#030302");
      ctx.fillStyle=background;ctx.fillRect(0,0,w,h);
      ctx.lineWidth=1;ctx.font="10px Copperplate, Georgia, serif";ctx.textBaseline="middle";
      const step=floor===-60?15:20;
      for(let db=0;db>=floor;db-=step){
        const at=y(db);
        ctx.beginPath();ctx.moveTo(left,at);ctx.lineTo(left+width,at);
        glowStroke(ctx,db===0?"#876a39":"#352b19",1,0);
        ctx.textAlign="right";ctx.fillStyle="#bea56e";ctx.fillText(String(db),left-5,at);
      }
      const ticks=[20,50,100,200,500,1000,2000,5000,10000,20000].filter(hz=>hz>=this.minHz&&hz<=maxHz);
      const labelled=w<310?[20,200,2000,20000]:w<540?[20,100,1000,10000,20000]:ticks;
      for(const hz of ticks){
        const at=x(hz);
        ctx.beginPath();ctx.moveTo(at,top);ctx.lineTo(at,top+height);
        glowStroke(ctx,hz===1000?"#68522a":"#302716",1,0);
        if(labelled.includes(hz)){
          ctx.textAlign=hz===this.minHz?"left":hz===maxHz?"right":"center";
          ctx.fillStyle="#bd9c60";ctx.fillText(this.formatHz(hz),at,top+height+12);
        }
      }
      ctx.save();ctx.beginPath();ctx.rect(left,top,width,height);ctx.clip();
      const barWidth=width/this.bands.length;
      ctx.fillStyle="#e9ad40";ctx.shadowColor="#ffb33d";ctx.shadowBlur=6;
      for(let i=0;i<this.bands.length;i++){
        const db=this.bands[i];if(!Number.isFinite(db)||db<=floor)continue;
        const at=y(db);
        const barHeight=top+height-at;
        ctx.globalAlpha=.45+.5*clamp((db-floor)/-floor,0,1);
        ctx.fillRect(left+i*barWidth,at,Math.max(.8,barWidth-1),barHeight);
      }
      ctx.shadowBlur=0;ctx.globalAlpha=1;
      if(this.holding){
        ctx.fillStyle="#ffdf9b";
        for(let i=0;i<this.held.length;i++){
          const db=this.held[i];if(!Number.isFinite(db)||db<=floor)continue;
          ctx.fillRect(left+i*barWidth,y(db),Math.max(.8,barWidth-1),2);
        }
      }
      ctx.restore();
      ctx.strokeStyle="#6b542d";ctx.lineWidth=1;ctx.strokeRect(left,top,width,height);
      ctx.fillStyle="#bea56e";ctx.textAlign="left";ctx.font="9px Copperplate, Georgia, serif";
      ctx.fillText("dBFS",3,7);
    }
  }

  class ScopeInstrument extends Instrument {
    showPad(session) {
      if (!this.ctx) return;
      const isNew = this.padSession?.analyser !== session.analyser;
      this.padSession = session;
      if (this.signal?.options[1]) this.signal.options[1].disabled = false;
      // Follow a newly enabled pad by default. A retry of its audio output
      // must not override the user's choice to view the shared input.
      if (!isNew || this.pending) return;
      if (this.signal) this.signal.value = "pad";
      this.startPad();
    }

    startPad() {
      const session = this.padSession;
      if (!session || session.context.state === "closed") {
        this.setStatus("idle", "Enable the pad to view its output.");
        return;
      }
      if (this.running && this.padAnalyser === session.analyser) return;
      if (this.running) this.stop();
      this.session = session;
      this.padAnalyser = session.analyser;
      this.timeData = new Float32Array(session.analyser.fftSize);
      this.reset();
      this.running = true;
      this.button.textContent = "Stop Listening";
      this.button.setAttribute("aria-pressed", "true");
      this.setStatus("listening", "Stridulator output");
      this.animation = requestAnimationFrame(time => this.tick(time));
    }

    async start() {
      if (this.signal?.value === "pad") {
        this.startPad();
        return;
      }
      if (this.signal) this.signal.disabled = true;
      try { await super.start(); }
      finally { if (this.signal) this.signal.disabled = false; }
    }

    stop() {
      if (this.padAnalyser) this.finish("idle", "Stridulator display off");
      else super.stop();
    }

    selectSignal() {
      if (this.pending) return;
      const wasRunning = this.running;
      if (wasRunning) this.stop();
      if (this.signal.value === "pad") {
        if (wasRunning) this.startPad();
        else this.setStatus("idle", "Stridulator output selected. Begin listening to view it.");
      } else if (wasRunning) return this.start();
      else this.setStatus("idle", "Shared input selected. Begin listening to view it.");
    }

    clearPad(analyser) {
      if (this.padSession?.analyser !== analyser) return;
      this.padSession = null;
      if (this.padAnalyser === analyser) this.finish("idle", "Stridulator off. Shared input available.");
      if (this.signal) {
        if (this.signal.options[1]) this.signal.options[1].disabled = true;
        if (this.signal.value === "pad") this.signal.value = "input";
      }
    }

    finish(state, message) {
      this.padAnalyser = null;
      super.finish(state, message);
    }

    constructor(root, input) {
      super(root, input);
      this.signal = root.querySelector("[data-scope-source]");
      this.padSession = null;
      this.signal?.addEventListener("change", () => this.selectSignal());
      this.time = root.querySelector("[data-scope-time]");
      this.gain = root.querySelector("[data-scope-gain]");
      this.peak = root.querySelector("[data-scope-peak]");
      this.rate = root.querySelector("[data-scope-rate]");
      this.historyInfo = root.querySelector("[data-scope-history-info]");
      this.history = new ScopeHistory();
      [this.time, this.gain].forEach(control => control.addEventListener("change", () => {
        this.historyCache = null;
        this.updateHistoryInfo();
        if (!this.running) this.render();
      }));
      this.reset();
      this.initialize();
    }

    reset() {
      this.samples = null;
      this.sampleRate = 0;
      this.lastReadout = -Infinity;
      this.history?.clear();
      this.historyCache = null;
      this.peak.textContent = "—";
      this.rate.textContent = "—";
      this.updateHistoryInfo();
    }

    updateHistoryInfo() {
      if (!this.historyInfo) return;
      const ms = Number(this.time.value) || 25;
      this.historyInfo.hidden = ms <= 100;
      if (ms <= 100) return;
      const elapsed = this.history?.endMs === null || this.history?.firstMs === null
        ? 0 : Math.min(ms, this.history.endMs - this.history.firstMs);
      const format = value => value < 1000 ? Math.round(value) + " ms"
        : (value / 1000).toLocaleString("en-GB", { maximumFractionDigits: 1 }) + " s";
      this.historyInfo.textContent = "Amplitude history · " + format(elapsed) + " / " + format(ms);
    }

    analyse(time) {
      const { analyser, context } = this.session;
      analyser.getFloatTimeDomainData(this.timeData);
      this.samples = this.timeData;
      this.sampleRate = context.sampleRate;
      const endMs = Number.isFinite(context.currentTime) ? context.currentTime * 1000 : time;
      this.history.push(this.samples, this.sampleRate, endMs);
      if (time - this.lastReadout >= 250) {
        this.lastReadout = time;
        let peak = 0;
        for (const sample of this.samples) peak = Math.max(peak, Math.abs(sample));
        const level = dbfs(peak);
        this.peak.textContent = Number.isFinite(level) ? `${Math.max(-96, level).toFixed(1)} dBFS` : "−∞ dBFS";
        this.rate.textContent = (this.sampleRate / 1000).toFixed(1) + " kHz";
        this.updateHistoryInfo();
      }
    }

    render() {
      const { ctx, width: w, height: h } = this;
      if (!w || !h) return;
      ctx.clearRect(0, 0, w, h);
      const gradient = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      gradient.addColorStop(0, "#171309");
      gradient.addColorStop(1, "#030302");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);

      const padX = Math.max(13, w * 0.035);
      const padY = Math.max(12, h * 0.08);
      const width = w - padX * 2;
      const height = h - padY * 2;
      const centre = padY + height / 2;
      for (let i = 0; i <= 10; i++) {
        const x = padX + width * i / 10;
        ctx.beginPath();
        ctx.moveTo(x, padY); ctx.lineTo(x, padY + height);
        glowStroke(ctx, i === 5 ? "#655029" : "#33291a", 1, 0);
      }
      for (let i = 0; i <= 6; i++) {
        const y = padY + height * i / 6;
        ctx.beginPath();
        ctx.moveTo(padX, y); ctx.lineTo(padX + width, y);
        glowStroke(ctx, i === 3 ? "#6c5228" : "#33291a", 1, 0);
      }

      ctx.save();
      ctx.beginPath();
      ctx.rect(padX, padY, width, height);
      ctx.clip();
      ctx.beginPath();
      const gain = Number(this.gain.value) || 1;
      const ms = Number(this.time.value) || 25;
      if (ms > 100) {
        // Show peak envelopes in timestamp order, leaving unobserved periods
        // blank rather than stretching a short waveform across a long window.
        const count = Math.max(1, Math.min(Math.floor(width), Math.ceil(ms / this.history.bucketMs)));
        const end = this.history.endMs ?? 0;
        const refreshMs = ms >= 10000 ? 150 : 25;
        if (!this.historyCache || this.historyCache.window !== ms || this.historyCache.count !== count ||
            end - this.historyCache.end >= refreshMs) {
          this.historyCache = {window:ms,count,end,...this.history.columns(ms,count)};
        }
        const {minimum, maximum} = this.historyCache;
        for (let i = 0; i < count; i++) {
          if (!Number.isFinite(minimum[i])) continue;
          const x = padX + width * (i + .5) / count;
          ctx.moveTo(x, centre - clamp(maximum[i] * gain, -1.4, 1.4) * height * .45);
          ctx.lineTo(x, centre - clamp(minimum[i] * gain, -1.4, 1.4) * height * .45);
        }
      } else if (!this.samples || !this.sampleRate) {
        ctx.moveTo(padX, centre);
        ctx.lineTo(padX + width, centre);
      } else {
        const { start, count } = scopeWindow(this.samples, this.sampleRate, ms);
        for (let i = 0; i < count; i++) {
          const x = padX + width * i / Math.max(1, count - 1);
          const sample = clamp(this.samples[start + i] * gain, -1.4, 1.4);
          const y = centre - sample * height * 0.45;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      }
      glowStroke(ctx, this.running ? "#ffd563" : "#896b31", this.running ? 1.9 : 1.1, this.running ? 10 : 0);
      ctx.restore();
      ctx.strokeStyle = "#6b542d";
      ctx.lineWidth = 1;
      ctx.strokeRect(padX, padY, width, height);
    }
  }

  const input = new AudioInput(document.querySelector("[data-audio-input]"),
    document.querySelector("[data-audio-input-help]"));
  const keyRoot = document.querySelector("[data-key-instrument]");
  const scopeRoot = document.querySelector("[data-scope-instrument]");
  const spectrumRoot = document.querySelector("[data-spectrum-instrument]");
  const key = keyRoot ? new KeyInstrument(keyRoot, input) : null;
  const scope = scopeRoot ? new ScopeInstrument(scopeRoot, input) : null;
  const spectrum = spectrumRoot ? new SpectrumInstrument(spectrumRoot,input) : null;
  const outputVisualisers = [key,spectrum].filter(Boolean);
  const monitorRoot = document.querySelector("[data-audio-monitor]");
  const monitor = monitorRoot && window.AudioToysMonitor
    ? new window.AudioToysMonitor.LiveMonitor(monitorRoot, input, window) : null;
  const padRoot = document.querySelector("[data-kaoss-pad]");
  monitor?.subscribeSignal?.(session => outputVisualisers.forEach(visualiser => visualiser.setExternalSource("monitor",session)));
  const padSignals = {
    showPad(session) { scope?.showPad(session); outputVisualisers.forEach(visualiser => visualiser.setExternalSource("pad",session)); },
    clearPad(analyser) {
      scope?.clearPad(analyser);
      for(const visualiser of outputVisualisers)if(visualiser.externalSources.pad?.analyser===analyser)visualiser.setExternalSource("pad",null);
    }
  };
  const pad = padRoot && window.AudioToysPad ? new window.AudioToysPad.Pad(padRoot, input, window, monitor, padSignals) : null;
  if(pad&&window.AudioToysProject)new window.AudioToysProject.ProjectController({root:document,env:window,pad,input,monitor,key,scope,spectrum});
  window.addEventListener("pagehide", () => {
    for(const visualiser of outputVisualisers)if(visualiser.externalName)visualiser.stop();
    input.dispose();
  });
})();
