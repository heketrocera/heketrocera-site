(() => {
  "use strict";

  // Load the API only when an actual YouTube channel is selected, and share
  // one bounded loading promise rather than adding a script for each channel.
  let youtubeApi;
  function getYouTubeApi() {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (youtubeApi) return youtubeApi;

    youtubeApi = new Promise((resolve, reject) => {
      const previous = window.onYouTubeIframeAPIReady;
      let finished = false;
      const script = document.createElement("script");
      const timer = window.setTimeout(() => finish(new Error("YouTube API timed out")), 12000);

      function finish(error) {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        window.onYouTubeIframeAPIReady = previous;
        if (error) {
          script.remove();
          youtubeApi = undefined;
          reject(error);
        } else {
          resolve(window.YT);
        }
      }

      window.onYouTubeIframeAPIReady = () => {
        try { if (typeof previous === "function") previous(); }
        finally { finish(window.YT?.Player ? null : new Error("YouTube API unavailable")); }
      };
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.addEventListener("error", () => finish(new Error("YouTube API unavailable")), { once: true });
      document.head.append(script);
    });
    return youtubeApi;
  }

  function shuffle(channels) {
    const result = [...channels];
    for (let index = result.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [result[index], result[other]] = [result[other], result[index]];
    }
    return result;
  }

  function validChannel(channel) {
    if (!channel || typeof channel !== "object") return false;
    if (channel.type === "youtube") return /^[\w-]{11}$/.test(channel.id || "");
    if (channel.type !== "local" || typeof channel.src !== "string") return false;
    // Local video files are either a relative, same-origin repository
    // resource, or a blob selected explicitly by the visitor.
    try {
      const url = new URL(channel.src, document.baseURI);
      if (url.protocol === "blob:") return true;
      if (window.location.protocol === "file:") return url.protocol === "file:";
      return url.origin === window.location.origin && /^(https?:)$/.test(url.protocol);
    } catch {
      return false;
    }
  }

  class Television {
    constructor(root, channels) {
      this.root = root;
      this.mount = root.querySelector("[data-tv-player]");
      this.overlay = root.querySelector("[data-tv-overlay]");
      this.message = root.querySelector("[data-tv-message]");
      this.status = root.querySelector("[data-tv-status]");
      this.readout = root.querySelector("[data-tv-channel-number]");
      this.playButton = root.querySelector("[data-tv-play]");
      this.muteButton = root.querySelector("[data-tv-mute]");
      this.nextButton = root.querySelector("[data-tv-next]");
      this.chooseButton = root.querySelector("[data-tv-choose]");
      this.fileInput = root.querySelector("[data-tv-files]");
      this.channels = shuffle(channels.filter(validChannel));
      this.index = 0;
      this.muted = true;
      this.playing = false;
      this.wantsPlay = true;
      this.ready = false;
      this.generation = 0;
      this.failed = new Set();
      this.objectUrls = [];
      this.retryTimer = undefined;
      this.readyTimer = undefined;
      this.errorGeneration = undefined;
      this.player = undefined;
      this.mode = undefined;
      this.ytSession = undefined;
      this.ytExpectedId = undefined;
      this.ytStarted = false;
      this.ytRetry = 0;

      this.playButton.addEventListener("click", () => this.togglePlay());
      this.muteButton.addEventListener("click", () => this.toggleMute());
      this.nextButton.addEventListener("click", () => this.advance(true));
      this.chooseButton.addEventListener("click", () => this.fileInput.click());
      this.fileInput.addEventListener("change", () => this.loadChosenFiles());
      window.addEventListener("pagehide", (event) => {
        if (!event.persisted) this.dispose();
      });
      this.syncButtons();

      if (this.channels.length) this.loadChannel(0, true);
      else this.setState("empty", "No signal", "Choose local video files to try the television.");
    }

    setState(state, message = "", status = "") {
      this.root.dataset.state = state;
      this.playing = state === "playing";
      this.overlay.hidden = !message;
      this.message.textContent = message;
      this.status.textContent = status;
      this.chooseButton.hidden = state !== "empty" && state !== "error";
      this.syncButtons();
    }

    syncButtons() {
      const available = this.channels.length > 0;
      this.readout.textContent = available ? String(this.index + 1).padStart(2, "0") : "--";
      this.playButton.disabled = !available;
      this.muteButton.disabled = !available;
      this.nextButton.disabled = this.channels.length < 2;
      this.playButton.setAttribute("aria-label", this.playing ? "Pause video" : "Play video");
      this.playButton.setAttribute("aria-pressed", String(this.playing));
      this.playButton.querySelector("[data-tv-label]").textContent = this.playing ? "Pause" : "Play";
      this.playButton.querySelector('[data-tv-icon="play"]').toggleAttribute("hidden", this.playing);
      this.playButton.querySelector('[data-tv-icon="pause"]').toggleAttribute("hidden", !this.playing);
      this.muteButton.setAttribute("aria-label", this.muted ? "Unmute sound" : "Mute sound");
      this.muteButton.setAttribute("aria-pressed", String(!this.muted));
      this.muteButton.querySelector("[data-tv-label]").textContent = this.muted ? "Muted" : "Sound";
      this.muteButton.querySelector('[data-tv-icon="mute"]').toggleAttribute("hidden", !this.muted);
      this.muteButton.querySelector('[data-tv-icon="sound"]').toggleAttribute("hidden", this.muted);
    }

    clearCurrent() {
      window.clearTimeout(this.retryTimer);
      window.clearTimeout(this.readyTimer);
      // Invalidate all callbacks before destroying the old player.
      this.generation++;
      this.ytSession = undefined;
      this.ytExpectedId = undefined;
      this.ytStarted = false;
      this.ready = false;
      this.playing = false;
      if (this.mode === "youtube" && this.player) {
        try { this.player.destroy(); } catch { /* The old iframe may already be gone. */ }
      } else if (this.mode === "local" && this.player) {
        this.player.pause();
        this.player.removeAttribute("src");
        this.player.load();
      }
      this.player = undefined;
      this.mode = undefined;
      this.mount.replaceChildren();
    }

    loadChosenFiles() {
      const files = Array.from(this.fileInput.files || []).filter(file =>
        file.type.startsWith("video/") || /\.(webm|mp4|m4v|mov|ogv)$/i.test(file.name)
      );
      if (!files.length) return;
      this.clearCurrent();
      this.objectUrls.forEach(url => URL.revokeObjectURL(url));
      this.objectUrls = files.map(file => URL.createObjectURL(file));
      this.channels = shuffle(files.map((file, index) => ({
        type: "local", src: this.objectUrls[index], title: file.name
      })));
      this.failed.clear();
      this.fileInput.value = "";
      this.loadChannel(0, true);
    }

    async loadChannel(index, autoplay, retry = 0) {
      if (!this.channels.length) return;
      const nextIndex = ((index % this.channels.length) + this.channels.length) % this.channels.length;
      const channel = this.channels[nextIndex];

      // Like the original television, reuse an already-ready YouTube player.
      // Only the selected video changes; the iframe and mute state remain.
      if (channel.type === "youtube" && this.mode === "youtube" && this.ready && this.player) {
        window.clearTimeout(this.retryTimer);
        window.clearTimeout(this.readyTimer);
        this.generation++;
        this.index = nextIndex;
        this.wantsPlay = autoplay;
        this.tuneYouTube(channel, retry);
        return;
      }

      this.clearCurrent();
      const generation = this.generation;
      this.index = nextIndex;
      this.wantsPlay = autoplay;
      this.mode = channel.type;
      this.setState("loading", "Tuning…");
      const active = () => generation === this.generation;

      if (channel.type === "local") {
        const video = document.createElement("video");
        this.player = video;
        video.preload = "metadata";
        video.playsInline = true;
        video.muted = this.muted;
        video.setAttribute("aria-label", channel.title || "Television video");
        video.addEventListener("loadedmetadata", () => {
          if (!active()) return;
          this.ready = true;
          this.setState("paused");
        });
        video.addEventListener("playing", () => {
          if (!active()) return;
          this.ready = true;
          this.failed.clear();
          this.setState("playing");
        });
        video.addEventListener("pause", () => {
          if (active() && !video.ended && this.ready) this.setState("paused");
        });
        video.addEventListener("ended", () => { if (active()) this.advance(false); });
        video.addEventListener("error", () => {
          if (active()) this.channelError(generation, retry, false);
        });
        this.mount.append(video);
        video.src = channel.src;
        // play() itself initiates decoding; don't wait for metadata or the
        // local-file selection's browser gesture may expire.
        if (autoplay) this.playCurrent(generation);
        return;
      }

      try {
        const YT = await getYouTubeApi();
        if (!active()) return;
        const target = document.createElement("div");
        this.mount.append(target);
        const session = generation;
        this.ytSession = session;
        this.ytExpectedId = channel.id;
        this.ytRetry = retry;
        const currentSession = () => this.ytSession === session && this.mode === "youtube";
        const playerVars = { autoplay: 0, controls: 0, rel: 0, playsinline: 1 };
        if (/^https?:$/.test(window.location.protocol)) playerVars.origin = window.location.origin;
        this.readyTimer = window.setTimeout(() => {
          if (currentSession() && !this.ready) this.channelError(this.generation, retry, false);
        }, 12000);
        this.player = new YT.Player(target, {
          width: "100%",
          height: "100%",
          videoId: channel.id,
          playerVars,
          events: {
            onReady: event => {
              if (!currentSession()) return;
              window.clearTimeout(this.readyTimer);
              this.player = event.target;
              this.ready = true;
              this.tuneYouTube(this.channels[this.index], this.ytRetry);
            },
            onStateChange: event => {
              if (!currentSession() || !this.isYouTubeClipCurrent()) return;
              if (event.data === YT.PlayerState.PLAYING) {
                window.clearTimeout(this.readyTimer);
                this.ytStarted = true;
                this.failed.clear();
                this.setState("playing");
              } else if (event.data === YT.PlayerState.PAUSED) {
                // Ignore a late PAUSED event belonging to a departing clip.
                if (this.ytStarted || !this.wantsPlay) {
                  window.clearTimeout(this.readyTimer);
                  this.setState("paused");
                }
              } else if (event.data === YT.PlayerState.ENDED) {
                // A late ENDED event must not skip the newly tuned channel.
                if (this.ytStarted) this.advance(false);
              } else if (event.data === YT.PlayerState.BUFFERING && this.wantsPlay) {
                this.setState("loading", "Tuning…");
              } else if (event.data === YT.PlayerState.CUED && !this.wantsPlay) {
                window.clearTimeout(this.readyTimer);
                this.setState("paused");
              }
            },
            onAutoplayBlocked: () => {
              if (currentSession() && this.isYouTubeClipCurrent()) {
                window.clearTimeout(this.readyTimer);
                this.wantsPlay = false;
                this.setState("paused", "", "Press Play to start the channel.");
              }
            },
            onError: event => {
              if (currentSession() && this.isYouTubeClipCurrent()) {
                this.channelError(this.generation, this.ytRetry, event.data === 5);
              }
            }
          }
        });
      } catch {
        if (active()) {
          // An API-level failure affects every YouTube source, so skip them
          // together rather than repeating a network timeout for each ID.
          this.channels.forEach((entry, i) => {
            if (entry.type === "youtube") this.failed.add(i);
          });
          this.channelError(generation, retry, false);
        }
      }
    }

    isYouTubeClipCurrent() {
      // getVideoData() can be empty while the iframe tunes a new channel.
      // When the API does report an ID, reject events from the old clip.
      const id = this.player?.getVideoData?.()?.video_id;
      return !id || id === this.ytExpectedId;
    }

    tuneYouTube(channel, retry) {
      const generation = this.generation;
      this.ytExpectedId = channel.id;
      this.ytRetry = retry;
      this.ytStarted = false;
      this.setState("loading", "Tuning…");
      try {
        // Muting before loadVideoById matches the legacy muted autoplay.
        if (this.muted) this.player.mute(); else this.player.unMute();
        this.readyTimer = window.setTimeout(() => {
          if (generation === this.generation && this.wantsPlay && !this.ytStarted) {
            this.channelError(generation, retry, false);
          }
        }, 18000);
        if (this.wantsPlay) {
          this.player.loadVideoById(channel.id);
        } else {
          this.player.cueVideoById(channel.id);
          this.setState("paused");
        }
      } catch {
        this.channelError(generation, retry, false);
      }
    }

    async playCurrent(generation = this.generation) {
      if (this.root.dataset.state === "error" || !this.mode) {
        this.failed.clear();
        this.loadChannel(this.index, true);
        return;
      }
      this.wantsPlay = true;
      if (!this.player) {
        this.setState("loading", "Tuning…");
        return;
      }
      try {
        if (this.mode === "local") {
          this.player.muted = this.muted;
          await this.player.play();
        } else if (this.ready) {
          if (this.muted) this.player.mute(); else this.player.unMute();
          this.player.playVideo();
        }
      } catch {
        if (generation === this.generation && this.root.dataset.state !== "error") {
          this.setState("paused", "", "Press Play to start the channel.");
        }
      }
    }

    togglePlay() {
      if (!this.channels.length) return;
      if (this.playing || (this.root.dataset.state === "loading" && this.wantsPlay)) {
        this.wantsPlay = false;
        window.clearTimeout(this.readyTimer);
        if (this.mode === "local") this.player?.pause();
        else if (this.ready) this.player.pauseVideo();
        this.setState("paused");
      } else {
        this.playCurrent();
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      if (this.mode === "local" && this.player) this.player.muted = this.muted;
      else if (this.mode === "youtube" && this.ready) {
        if (this.muted) this.player.mute(); else this.player.unMute();
      }
      this.syncButtons();
    }

    advance(manual) {
      if (!this.channels.length) return;
      if (manual) this.failed.clear();
      // The catalogue is Fisher-Yates shuffled once at startup. Both the
      // Channel button and ENDED advance through that same shuffled sequence.
      // Modulo in loadChannel wraps the final channel back to the first.
      this.loadChannel(this.index + 1, true);
    }

    channelError(generation, retry, retryable) {
      if (generation !== this.generation || generation === this.errorGeneration) return;
      this.errorGeneration = generation;
      window.clearTimeout(this.readyTimer);
      if (retryable && retry < 1) {
        this.setState("loading", "Retuning…");
        this.retryTimer = window.setTimeout(() => {
          if (generation === this.generation) this.loadChannel(this.index, this.wantsPlay, retry + 1);
        }, 500);
        return;
      }

      this.failed.add(this.index);
      for (let offset = 1; offset < this.channels.length; offset++) {
        const next = (this.index + offset) % this.channels.length;
        if (!this.failed.has(next)) {
          this.loadChannel(next, true);
          return;
        }
      }

      this.clearCurrent();
      this.wantsPlay = false;
      this.setState("error", "No signal", "The channels are unavailable. Retry or choose local videos.");
    }

    dispose() {
      this.clearCurrent();
      this.objectUrls.forEach(url => URL.revokeObjectURL(url));
      this.objectUrls = [];
    }
  }

  const manifest = Array.isArray(window.HEKETROCERA_TV_CHANNELS) ? window.HEKETROCERA_TV_CHANNELS : [];
  document.querySelectorAll("[data-television]").forEach(root => new Television(root, manifest));
})();
