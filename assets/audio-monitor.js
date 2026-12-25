/* An opt-in live monitor for the signal already authorised by AudioInput.
   No recorded audio, external media fetches or stored device identifiers. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AudioToysMonitor = api;
})(typeof window === "object" ? window : globalThis, function () {
  "use strict";

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  // Branch from the analyser, not the original capture, so future processing
  // feeding that analyser is heard as well as displayed by the visualisers.
  class MonitorGraph {
    constructor(session) {
      this.session = session;
      const { context, analyser } = session;
      this.gain = context.createGain();
      this.gain.gain.value = 0;
      this.destination = context.createMediaStreamDestination();
      this.limiter = typeof context.createDynamicsCompressor === "function"
        ? context.createDynamicsCompressor() : null;
      if (this.limiter) {
        this.limiter.threshold.value = -12;
        this.limiter.knee.value = 6;
        this.limiter.ratio.value = 12;
        this.limiter.attack.value = .003;
        this.limiter.release.value = .16;
      }
      analyser.connect(this.gain);
      // Analyse the monitor's own post-volume, post-limiter signal, not
      // operating-system audio. This node passes the signal through unchanged.
      this.analyser = typeof context.createAnalyser === "function" ? context.createAnalyser() : null;
      if (this.analyser) {
        this.analyser.fftSize = analyser.fftSize || 8192;
        this.analyser.smoothingTimeConstant = .25;
      }
      if (this.limiter) this.gain.connect(this.limiter);
      const output = this.limiter || this.gain;
      if (this.analyser) { output.connect(this.analyser); this.analyser.connect(this.destination); }
      else output.connect(this.destination);
    }

    level(value, instant = false) {
      const { context } = this.session;
      const param = this.gain.gain;
      const target = clamp(Number(value) || 0, 0, 1);
      if (context.state === "closed") return;
      param.cancelScheduledValues(context.currentTime);
      if (instant) param.setValueAtTime(target, context.currentTime);
      else param.setTargetAtTime(target, context.currentTime, .025);
    }

    dispose() {
      this.level(0, true);
      // Disconnect only our branch, not anyone's input or visualiser.
      try { this.session.analyser.disconnect(this.gain); } catch {}
      for (const node of [this.gain, this.limiter, this.analyser, this.destination]) {
        try { node?.disconnect(); } catch {}
      }
      this.destination.stream.getTracks().forEach(track => track.stop());
    }
  }

  class LiveMonitor {
    constructor(root, input, env) {
      this.root = root;
      this.input = input;
      this.env = env;
      this.document = root.ownerDocument || env.document;
      this.devices = env.navigator?.mediaDevices;
      const get = selector => root.querySelector(selector);
      this.audio = get("[data-monitor-audio]");
      this.output = get("[data-audio-output]");
      this.outputHelp = get("[data-output-help]");
      this.choose = get("[data-output-choose]");
      this.startButton = get("[data-monitor-start]");
      this.stopButton = get("[data-monitor-stop]");
      this.volume = get("[data-monitor-volume]");
      this.volumeValue = get("[data-monitor-volume-value]");
      this.status = get("[data-monitor-status]");
      this.graph = null;
      this.session = null;
      this.generation = 0;
      this.deviceGeneration = 0;
      this.phase = "idle";
      this.sink = "";
      this.outputListeners = new Set();
      this.signalListeners = new Set();
      this.switching = false;
      this.canSelect = env.isSecureContext !== false && typeof this.audio.setSinkId === "function";
      this.canChoose = this.canSelect && typeof this.devices?.selectAudioOutput === "function";
      this.output.disabled = !this.canSelect;
      this.choose.hidden = !this.canChoose;
      this.audio.muted = true;
      this.audio.volume = 1;
      this.startButton.addEventListener("click", () => this.start());
      this.stopButton.addEventListener("click", () => this.stop());
      this.volume.addEventListener("input", () => this.updateVolume());
      this.output.addEventListener("change", () => this.switchOutput(this.output.value));
      this.choose.addEventListener("click", () => this.chooseOutput());
      this.devices?.addEventListener?.("devicechange", () => this.refreshDevices(true));
      this.audio.addEventListener("error", () => {
        if (this.phase === "playing") this.stop("Playback failed. Choose an output and try again.", "error");
      });
      this.updateVolume();
      this.setState("idle", "Monitor off");
      this.refreshDevices();
    }

    setState(phase, message) {
      this.phase = phase;
      this.root.dataset.monitorState = phase;
      this.status.textContent = message;
      this.startButton.disabled = phase === "pending" || phase === "playing" || this.switching;
      this.startButton.textContent = phase === "ready" ? "Enable sound" : "Start monitor";
      this.startButton.setAttribute("aria-pressed", String(phase === "playing"));
      this.stopButton.disabled = !["pending", "ready", "playing"].includes(phase);
      const signal = phase === "playing" && this.graph?.analyser
        ? { context: this.session.context, analyser: this.graph.analyser } : null;
      for (const listener of this.signalListeners) listener(signal);
    }

    updateVolume() {
      const amount = clamp(Number(this.volume.value) || 0, 0, 100);
      this.volumeValue.value = amount + "%";
      if (this.phase === "playing") this.graph?.level(amount / 100);
    }

    option(id, label) {
      const option = this.document.createElement("option");
      option.value = id;
      option.textContent = label;
      return option;
    }

    async refreshDevices(onChange = false, selectedDevice = null) {
      if (!this.canSelect) {
        this.outputHelp.textContent = "This browser uses the system default output. Choose headphones or speakers in your system sound settings.";
        return;
      }
      if (typeof this.devices?.enumerateDevices !== "function") {
        this.outputHelp.textContent = "Only the system default output is available.";
        return;
      }
      const generation = ++this.deviceGeneration;
      let devices;
      try { devices = await this.devices.enumerateDevices(); }
      catch {
        if (generation === this.deviceGeneration) this.outputHelp.textContent = "Audio devices could not be listed. The system default remains available.";
        return;
      }
      if (generation !== this.deviceGeneration) return;
      const outputs = devices.filter(d => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "default");
      if (selectedDevice?.deviceId && !outputs.some(d => d.deviceId === selectedDevice.deviceId)) outputs.push(selectedDevice);
      const present = !this.sink || outputs.some(d => d.deviceId === this.sink);
      if (!present && onChange && (this.phase === "playing" || this.phase === "ready" || this.phase === "pending")) {
        this.stop("Selected output disconnected. Monitor stopped.", "error");
      }
      if (!present && onChange) for (const listener of this.outputListeners) listener(null);
      // Preserve a previously chosen output during permission/device-list
      // changes, and never silently reroute a playing microphone.
      if (!present && this.sink) {
        outputs.push({ deviceId: this.sink, label:"Previously selected output (unavailable)" });
      }
      this.output.replaceChildren(this.option("", "System default"),
        ...outputs.map((d, i) => this.option(d.deviceId, d.label || "Audio output " + (i + 1))));
      this.output.value = this.sink;
      this.outputHelp.textContent = outputs.length
        ? "Choose the speakers or headphones for the live monitor."
        : "Only the system default is listed. Allow audio-access permission or use system sound settings.";
    }

    subscribeSignal(listener) {
      this.signalListeners.add(listener);
      if (this.phase === "playing" && this.graph?.analyser)
        listener({ context: this.session.context, analyser: this.graph.analyser });
      return () => this.signalListeners.delete(listener);
    }

    subscribeOutput(listener) {
      this.outputListeners.add(listener);
      return () => this.outputListeners.delete(listener);
    }

    async chooseOutput() {
      if (!this.canChoose || this.switching) return;
      let chosen;
      try { chosen = await this.devices.selectAudioOutput(); }
      catch { this.outputHelp.textContent = "Output selection was cancelled or denied."; return; }
      await this.refreshDevices(false, chosen);
      await this.switchOutput(chosen.deviceId);
    }

    async switchOutput(id) {
      if (!this.canSelect || this.switching) { this.output.value = this.sink; return false; }
      const selected = id || "";
      const previous = this.sink;
      const wasPlaying = this.phase === "playing";
      this.switching = true;
      this.output.disabled = true;
      this.choose.disabled = true;
      this.startButton.disabled = true;
      if (wasPlaying) this.audio.muted = true;
      try {
        await this.audio.setSinkId(selected);
        this.sink = selected;
        for (const listener of this.outputListeners) listener(selected);
        this.output.value = selected;
        this.outputHelp.textContent = "Monitor output: " + (this.output.selectedOptions?.[0]?.textContent || "System default");
        return true;
      } catch {
        this.output.value = previous;
        this.outputHelp.textContent = "That output could not be selected. The previous output is unchanged.";
        return false;
      } finally {
        this.switching = false;
        this.output.disabled = !this.canSelect;
        this.choose.disabled = false;
        this.startButton.disabled = this.phase === "playing" || this.phase === "pending";
        if (wasPlaying && this.phase === "playing") this.audio.muted = false;
      }
    }

    async start() {
      if (this.switching || this.phase === "pending" || this.phase === "playing") return;
      if (this.phase === "ready" && this.graph) return this.play(this.generation);
      const token = ++this.generation;
      this.setState("pending", "Requesting the shared audio input…");
      this.audio.muted = true;
      try {
        const session = await this.input.acquire(this);
        if (token !== this.generation) return;
        this.session = session;
        this.graph = new MonitorGraph(session);
        this.audio.srcObject = this.graph.destination.stream;
        // Device labels often become available after input permission.
        this.refreshDevices();
        await this.play(token);
      } catch (error) {
        if (token !== this.generation) return;
        this.stop(error?.message || "Audio monitoring could not start.", "error");
      }
    }

    async play(token) {
      if (!this.graph || token !== this.generation) return;
      this.setState("pending", "Starting live output…");
      this.graph.level(0, true);
      this.audio.muted = true;
      try {
        if (this.canSelect && this.audio.sinkId !== this.sink) await this.audio.setSinkId(this.sink);
        if (token !== this.generation) return;
        // Unmute while the graph is still at zero gain so actual sound is
        // gated by the browser's autoplay permission, not by a muted dummy.
        this.audio.muted = false;
        await this.audio.play();
        if (token !== this.generation) return;
        this.setState("playing", "Monitoring " + this.input.label + " live");
        this.updateVolume();
      } catch (error) {
        if (token !== this.generation) return;
        this.audio.muted = true;
        if (error?.name === "NotAllowedError") {
          this.setState("ready", "Input ready. Press Enable sound to authorise audible playback.");
        } else this.stop(error?.message || "Live output could not start.", "error");
      }
    }

    stop(message = "Monitor off", phase = "idle", release = true) {
      ++this.generation;
      this.audio.muted = true;
      this.audio.pause();
      this.audio.srcObject = null;
      this.graph?.dispose();
      this.graph = null;
      this.session = null;
      if (release) this.input.release(this);
      this.setState(phase, message);
    }

    inputEnded() {
      this.stop("Audio source ended. Monitor off.", "idle", false);
    }
  }

  return { LiveMonitor, MonitorGraph };
});
