/* One spread at a time, with two synchronised videos for split pages.
   This enhancement is shared by the homepage and standalone portfolio. */
(() => {
  "use strict";

  class SongsBook {
    constructor(root, env = window) {
      this.root = root;
      this.env = env;
      this.document = env.document;
      const get = selector => root.querySelector(selector);
      this.stage = get("[data-book-stage]");
      this.spreads = [...root.querySelectorAll("[data-book-spread]")];
      this.controls = get("[data-book-controls]");
      this.turners = get("[data-book-turners]");
      this.previous = get("[data-book-prev]");
      this.next = get("[data-book-next]");
      this.label = get("[data-book-label]");
      this.count = get("[data-book-count]");
      this.motionButton = get("[data-book-motion]");
      this.fullscreenButton = get("[data-book-fullscreen]");
      this.status = get("[data-book-status]");
      if (!this.spreads.length) return;
      this.index = 0;
      this.visible = !env.IntersectionObserver;
      this.preference = env.matchMedia("(prefers-reduced-motion: reduce)");
      this.motion = !this.preference.matches;
      this.playGeneration = 0;
      this.swipe = null;
      this.initialised = false;
      this.turning = false;
      this.media = new Map();
      this.canAnimate = typeof this.document.createElement === "function" &&
        typeof this.stage.append === "function" && typeof env.setTimeout === "function";

      this.spreads.forEach(spread => {
        const videos = [...spread.querySelectorAll("video")];
        videos.forEach(video => {
          video.controls = false;
          video.muted = true;
          video.playsInline = true;
          video.loop = true;
          video.preload = "none";
          if (this.canAnimate) this.prepareMedia(video);
        });
        if (videos.length === 2) videos[0].addEventListener("timeupdate", () => {
          if (spread === this.spreads[this.index] && !this.turning && this.motion && this.visible) {
            const [left, right] = videos;
            if (!right.seeking && right.readyState >= 2 &&
                Number.isFinite(left.currentTime) &&
                Math.abs(left.currentTime - right.currentTime) > .16) {
              right.currentTime = left.currentTime;
            }
          }
        });
      });

      this.bind();
      this.controls.hidden = false;
      this.turners.hidden = false;
      this.root.classList.add("is-book-enhanced");
      this.show(0);
      if (env.IntersectionObserver) {
        this.observer = new env.IntersectionObserver(entries => {
          const entry = entries.find(e => e.target === this.stage);
          if (!entry) return;
          this.visible = entry.isIntersecting;
          this.refreshPlayback();
        }, { rootMargin:"0px", threshold:.05 });
        this.observer.observe(this.stage);
      }
    }

    videos(index = this.index) {
      return [...this.spreads[index].querySelectorAll("video")];
    }

    setStatus(message) {
      this.status.hidden = !message;
      this.status.textContent = message || "";
    }

    updateControls() {
      this.previous.disabled = this.index === 0;
      this.next.disabled = this.index === this.spreads.length - 1;
      this.label.textContent = this.spreads[this.index].dataset.label || "Portfolio spread";
      this.count.textContent = (this.index + 1) + " / " + this.spreads.length;
      const motionLabel = this.motion ? "Pause motion" : "Play motion";
      this.motionButton.setAttribute("aria-label", motionLabel);
      this.motionButton.setAttribute("title", motionLabel);
      this.motionButton.setAttribute("aria-pressed", String(this.motion));
    }

    // Keep a real poster on top until the active video has presented a frame.
    // Native video poster/seek transitions can flash when layers are composited.
    prepareMedia(video) {
      const wrapper = this.document.createElement("div");
      wrapper.className = "songs-page-media";
      const poster = this.document.createElement("img");
      poster.className = "songs-page-poster";
      poster.alt = "";
      poster.setAttribute("aria-hidden", "true");
      poster.src = video.poster;
      poster.decoding = "async";
      video.parentNode.insertBefore(wrapper, video);
      wrapper.append(video, poster);
      this.media.set(video, {wrapper, poster, ready: false});
    }

    hasFrame(video) {
      const media = this.media.get(video);
      return (!media || media.ready) && video.readyState >= 2 &&
        !video.seeking && video.videoWidth > 0 && video.videoHeight > 0;
    }

    presentFrame(video, generation) {
      const media = this.media.get(video);
      if (!media || media.ready) return;
      const show = () => {
        if (generation !== this.playGeneration || this.turning ||
            !this.videos().includes(video) || video.paused ||
            video.readyState < 2 || video.seeking) return;
        media.ready = true;
        media.wrapper.dataset.ready = "true";
      };
      // The callback fires when a decoded frame reaches the compositor.
      // A bounded fallback also supports browsers without frame callbacks.
      if (typeof video.requestVideoFrameCallback === "function") {
        video.requestVideoFrameCallback(show);
        this.env.setTimeout(show, 250);
      } else if (typeof this.env.requestAnimationFrame === "function") {
        this.env.requestAnimationFrame(() => this.env.requestAnimationFrame(show));
      } else show();
    }

    // Build one opaque paper page. Capture a visited video at its paused
    // frame; otherwise use its static poster, never a moving video layer.
    snapshotPage(index, side) {
      const videos = this.videos(index);
      const split = videos.length === 2;
      const single = this.spreads[index].classList.contains("songs-spread--single");
      const video = videos[split && side === "right" ? 1 : 0];
      const crop = !single && !split;
      const page = this.document.createElement("div");
      page.className = "songs-turn-page songs-turn-page--" + side;
      if (this.spreads[index].dataset.gutter === "dark") page.dataset.gutter = "dark";
      if (this.hasFrame(video)) {
        try {
          const canvas = this.document.createElement("canvas");
          const width = video.videoWidth / (crop ? 2 : 1);
          const x = crop && side === "right" ? width : 0;
          canvas.width = Math.min(960, Math.round(width));
          canvas.height = Math.round(canvas.width * video.videoHeight / width);
          const context = canvas.getContext("2d");
          if (context) {
            context.drawImage(video, x, 0, width, video.videoHeight,
              0, 0, canvas.width, canvas.height);
            page.append(canvas);
            return page;
          }
        } catch { /* An undecodable frame falls back to the poster. */ }
      }
      const poster = this.document.createElement("img");
      poster.alt = "";
      poster.src = video.poster;
      if (crop) poster.className = "songs-turn-crop songs-turn-crop--" + side;
      page.append(poster);
      return page;
    }

    snapshotFrame(index) {
      const frame = this.document.createElement("div");
      const single = this.spreads[index].classList.contains("songs-spread--single");
      frame.className = "songs-turn-frame" + (single ? " songs-turn-frame--single" : "");
      if (this.spreads[index].dataset.gutter === "dark") frame.dataset.gutter = "dark";
      if (single) frame.append(this.snapshotPage(index, "cover"));
      else frame.append(this.snapshotPage(index, "left"), this.snapshotPage(index, "right"));
      return frame;
    }

    async animateTurn(from, to) {
      const overlay = this.document.createElement("div");
      overlay.className = "songs-turn-overlay";
      overlay.setAttribute("aria-hidden", "true");
      // During mixed light/dark turns avoid a pale hinge over either inked
      // surface. Cover dissolves keep the treatment on each individual frame.
      const single = i => this.spreads[i].classList.contains("songs-spread--single");
      if (!single(from) && !single(to) &&
          [from, to].some(i => this.spreads[i].dataset.gutter === "dark")) {
        overlay.dataset.gutter = "dark";
      }
      const forward = to > from;
      let animated;

      // A centred single cover does not share the spread's central hinge.
      // Keep its footprint unchanged and dissolve gently instead.
      if (single(from) || single(to)) {
        overlay.classList.add("songs-turn-overlay--cover");
        const oldFrame = this.snapshotFrame(from);
        oldFrame.classList.add("songs-turn-frame--out");
        const newFrame = this.snapshotFrame(to);
        newFrame.classList.add("songs-turn-frame--in");
        overlay.append(oldFrame, newFrame);
        animated = newFrame;
      } else {
        const left = this.snapshotPage(forward ? from : to, "left");
        left.classList.add("songs-turn-static", "songs-turn-static--left");
        const right = this.snapshotPage(forward ? to : from, "right");
        right.classList.add("songs-turn-static", "songs-turn-static--right");
        const leaf = this.document.createElement("div");
        leaf.className = "songs-turn-leaf songs-turn-leaf--" + (forward ? "forward" : "backward");
        const front = this.snapshotPage(from, forward ? "right" : "left");
        front.classList.add("songs-turn-face", "songs-turn-face--front");
        const back = this.snapshotPage(to, forward ? "left" : "right");
        back.classList.add("songs-turn-face", "songs-turn-face--back");
        leaf.append(front, back);
        overlay.append(left, right, leaf);
        animated = leaf;
      }

      // Decode all static images before hiding the current page. If the
      // browser cannot load them promptly, skip the animation entirely.
      const images = [...overlay.querySelectorAll("img")];
      if (images.length) {
        let timer;
        const ready = await Promise.race([
          Promise.all(images.map(img => typeof img.decode === "function" ? img.decode() :
            img.complete && img.naturalWidth ? Promise.resolve() : Promise.reject()))
            .then(() => true, () => false),
          new Promise(resolve => { timer = this.env.setTimeout(() => resolve(false), 650); })
        ]);
        this.env.clearTimeout(timer);
        if (!ready || this.preference.matches || this.document.hidden) return;
      }

      this.transition = overlay;
      this.stage.append(overlay);
      this.spreads[from].hidden = true;
      // Start CSS only after the overlay is present; the live spreads never
      // rotate, cross-fade or appear amongst the animated paper layers.
      await new Promise(resolve => {
        let timer;
        const finish = event => {
          if (event && event.target !== animated) return;
          this.env.clearTimeout(timer);
          animated.removeEventListener("animationend", finish);
          resolve();
        };
        animated.addEventListener("animationend", finish);
        timer = this.env.setTimeout(finish, 1050);
        overlay.classList.add("is-turning");
      });
    }

    commitSpread(next) {
      this.spreads.forEach((spread, i) => {
        spread.hidden = i !== next;
        if (i !== next) this.videos(i).forEach(video => video.pause());
      });
      // Resume a visited page from its last displayed frame instead of
      // seeking every hidden video to zero on each page turn.
      this.videos(next).forEach(video => {
        const media = this.media.get(video);
        if (media && !this.hasFrame(video)) {
          media.ready = false;
          media.wrapper.dataset.ready = "false";
        }
      });
      this.index = next;
      this.stage.dataset.layout = this.spreads[next].classList.contains("songs-spread--single") ? "single" : "spread";
      this.setStatus("");
      this.updateControls();
      if ((this.previous.disabled && this.document.activeElement === this.previous) ||
          (this.next.disabled && this.document.activeElement === this.next)) {
        this.stage.focus({preventScroll: true});
      }
    }

    show(index) {
      if (this.turning) return this.turnPromise;
      const next = Math.max(0, Math.min(this.spreads.length - 1, index));
      const previous = this.index;
      if (this.initialised && next === previous) return;
      this.stage.dataset.turn = next === previous ? "" : next > previous ? "forward" : "backward";
      ++this.playGeneration;
      const animate = this.initialised && this.canAnimate && !this.preference.matches &&
        Math.abs(next - previous) === 1 && this.visible && !this.document.hidden;
      this.initialised = true;
      if (!animate) {
        this.commitSpread(next);
        this.refreshPlayback();
        return;
      }

      this.turning = true;
      this.stage.dataset.turning = "true";
      this.videos(previous).forEach(video => video.pause());
      this.turnPromise = Promise.resolve().then(() => this.animateTurn(previous, next))
        .catch(() => { /* If the leaf fails, safely show the target page. */ })
        .then(() => {
          this.commitSpread(next);
          this.transition?.remove();
          this.transition = null;
          this.turning = false;
          delete this.stage.dataset.turning;
          this.refreshPlayback();
        });
      return this.turnPromise;
    }

    refreshPlayback(force = false) {
      const generation = ++this.playGeneration;
      const videos = this.videos();
      if (this.turning || !this.motion || (!this.visible && !force) || this.document.hidden) {
        videos.forEach(video => video.pause());
        return;
      }
      videos.forEach(video => { video.muted = true; });
      Promise.allSettled(videos.map(video => {
        try { return Promise.resolve(video.play()); }
        catch (error) { return Promise.reject(error); }
      })).then(results => {
        if (generation !== this.playGeneration) return;
        if (results.some(result => result.status === "rejected")) {
          // A browser can reject muted autoplay. Leave the posters
          // available and offer an explicit play action.
          videos.forEach(video => video.pause());
          this.motion = false;
          this.updateControls();
          this.setStatus("Playback paused. Use the play icon to start the spread.");
        } else {
          this.setStatus("");
          videos.forEach(video => this.presentFrame(video, generation));
        }
      });
    }

    toggleMotion() {
      this.motion = !this.motion;
      this.updateControls();
      this.refreshPlayback(true);
    }

    bind() {
      this.previous.addEventListener("click", () => this.show(this.index - 1));
      this.next.addEventListener("click", () => this.show(this.index + 1));
      this.motionButton.addEventListener("click", () => this.toggleMotion());
      this.stage.addEventListener("keydown", event => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          this.show(this.index + (event.key === "ArrowLeft" ? -1 : 1));
        } else if (event.key === "Home" || event.key === "End") {
          event.preventDefault();
          this.show(event.key === "Home" ? 0 : this.spreads.length - 1);
        }
      });
      this.stage.addEventListener("pointerdown", event => {
        if (event.pointerType !== "touch" || event.target?.closest?.("button")) return;
        this.swipe = { id:event.pointerId, x:event.clientX, y:event.clientY };
      });
      this.stage.addEventListener("pointerup", event => {
        const swipe = this.swipe;
        this.swipe = null;
        if (!swipe || event.pointerId !== swipe.id) return;
        const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          this.show(this.index + (dx < 0 ? 1 : -1));
        }
      });
      this.stage.addEventListener("pointercancel", () => { this.swipe = null; });
      this.preference.addEventListener?.("change", event => {
        if (event.matches) { this.motion = false; this.updateControls(); this.refreshPlayback(); }
      });
      this.document.addEventListener("visibilitychange", () => this.refreshPlayback());
      this.env.addEventListener("pagehide", () => {
        ++this.playGeneration;
        this.spreads.forEach((_, i) => this.videos(i).forEach(video => video.pause()));
      });
      this.env.addEventListener("pageshow", () => this.refreshPlayback());

      if (this.root.requestFullscreen && this.document.exitFullscreen) {
        this.fullscreenButton.addEventListener("click", async () => {
          try {
            if (this.document.fullscreenElement === this.root) await this.document.exitFullscreen();
            else await this.root.requestFullscreen();
          } catch { this.setStatus("Full screen is unavailable in this browser."); }
        });
        this.document.addEventListener("fullscreenchange", () => {
          const label = this.document.fullscreenElement === this.root ? "Exit full screen" : "Full screen";
          this.fullscreenButton.setAttribute("aria-label", label);
          this.fullscreenButton.setAttribute("title", label);
        });
      } else this.fullscreenButton.hidden = true;
    }
  }

  if (typeof module === "object" && module.exports) module.exports = { SongsBook };
  else document.querySelectorAll("[data-songs-book]").forEach(root => new SongsBook(root));
})();



