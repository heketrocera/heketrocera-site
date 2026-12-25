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

      this.spreads.forEach(spread => {
        const videos = [...spread.querySelectorAll("video")];
        videos.forEach(video => {
          video.controls = false;
          video.muted = true;
          video.playsInline = true;
          video.loop = true;
          video.preload = "none";
        });
        if (videos.length === 2) videos[0].addEventListener("timeupdate", () => {
          if (spread === this.spreads[this.index] && this.motion && this.visible) {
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

    show(index) {
      const next = Math.max(0, Math.min(this.spreads.length - 1, index));
      const previous = this.index;
      this.stage.dataset.turn = next === previous ? "" : next > previous ? "forward" : "backward";
      this.stage.dataset.layout = this.spreads[next].classList.contains("songs-spread--single") ? "single" : "spread";
      // Stop every previous spread before showing the new one, so only
      // the active spread consumes decoding and playback resources.
      ++this.playGeneration;
      this.spreads.forEach((spread, i) => {
        spread.hidden = i !== next;
        if (i !== next || next !== this.index) {
          this.videos(i).forEach(video => {
            video.pause();
            try { video.currentTime = 0; } catch { /* Not yet loaded. */ }
          });
        }
      });
      this.index = next;
      this.setStatus("");
      this.updateControls();
      // Keep keyboard focus in the stage when a boundary turner disappears.
      if ((this.previous.disabled && this.document.activeElement === this.previous) ||
          (this.next.disabled && this.document.activeElement === this.next)) {
        this.stage.focus({preventScroll: true});
      }
      this.refreshPlayback();
    }

    refreshPlayback(force = false) {
      const generation = ++this.playGeneration;
      const videos = this.videos();
      if (!this.motion || (!this.visible && !force) || this.document.hidden) {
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
        } else this.setStatus("");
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

