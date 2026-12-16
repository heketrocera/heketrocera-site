for (const player of document.querySelectorAll("[data-adventure-audio]")) {
  const audio = player.querySelector("audio");
  const panel = player.querySelector(".adventure-audio-panel");
  const button = panel.querySelector("button");
  const position = panel.querySelector("input");
  const time = panel.querySelector(".adventure-audio-time");
  const error = panel.querySelector(".adventure-audio-error");
  const canvas = panel.querySelector("canvas");
  const drawing = canvas.getContext("2d");
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let context;
  let analyser;
  let samples;
  let animation;

  function draw() {
    if (!drawing) return;

    const { width, height } = canvas;
    drawing.clearRect(0, 0, width, height);
    drawing.beginPath();
    drawing.strokeStyle = "#ffd563";
    drawing.lineWidth = 2;

    if (analyser && !audio.paused && !motion.matches) {
      analyser.getByteTimeDomainData(samples);
      for (let i = 0; i < samples.length; i++) {
        drawing.lineTo(i * width / (samples.length - 1), samples[i] * height / 256);
      }
      animation = window.requestAnimationFrame(draw);
    } else {
      drawing.moveTo(0, height / 2);
      drawing.lineTo(width, height / 2);
    }
    drawing.stroke();
  }

  function updatePlayback() {
    const playing = !audio.paused && !audio.ended;
    button.textContent = playing ? "Pause" : "Play";
    button.setAttribute("aria-label", playing ? "Pause scene audio" : "Play scene audio");
    window.cancelAnimationFrame(animation);
    draw();
  }

  function updatePosition() {
    const seconds = Math.floor(audio.currentTime);
    const minutes = Math.floor(seconds / 60);
    time.textContent = `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      position.max = audio.duration;
      position.value = audio.currentTime;
      position.disabled = false;
      position.setAttribute("aria-valuetext", time.textContent);
    }
  }

  async function play() {
    error.textContent = "";
    const playback = audio.play();

    if (!context && drawing && window.AudioContext) {
      try {
        context = new AudioContext();
        analyser = context.createAnalyser();
        analyser.fftSize = 512;
        samples = new Uint8Array(analyser.fftSize);
        context.createMediaElementSource(audio).connect(analyser).connect(context.destination);
      } catch {
        analyser = undefined;
      }
    }

    try {
      await Promise.all([playback, context?.resume()]);
    } catch {
      error.textContent = "The scene audio could not be played.";
    }
  }

  button.addEventListener("click", () => {
    if (audio.paused) {
      play();
    } else {
      audio.pause();
    }
  });
  position.addEventListener("input", () => {
    audio.currentTime = Number(position.value);
  });
  audio.addEventListener("playing", updatePlayback);
  audio.addEventListener("pause", updatePlayback);
  audio.addEventListener("ended", updatePlayback);
  audio.addEventListener("timeupdate", updatePosition);
  audio.addEventListener("loadedmetadata", updatePosition);
  audio.addEventListener("error", () => {
    error.textContent = "The scene audio is unavailable.";
    updatePlayback();
  });
  motion.addEventListener("change", updatePlayback);

  audio.removeAttribute("controls");
  audio.hidden = true;
  panel.hidden = false;
  updatePlayback();
}
