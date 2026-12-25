(() => {
  "use strict";

  const glyphs = {
    "A": ["01110","10001","10001","11111","10001","10001","10001"],
    "C": ["01111","10000","10000","10000","10000","10000","01111"],
    "D": ["11110","10001","10001","10001","10001","10001","11110"],
    "E": ["11111","10000","10000","11110","10000","10000","11111"],
    "F": ["11111","10000","10000","11110","10000","10000","10000"],
    "G": ["01110","10001","10000","10111","10001","10001","01110"],
    "H": ["10001","10001","10001","11111","10001","10001","10001"],
    "I": ["111","010","010","010","010","010","111"],
    "J": ["00111","00010","00010","00010","00010","10010","01100"],
    "K": ["10001","10010","10100","11000","10100","10010","10001"],
    "L": ["10000","10000","10000","10000","10000","10000","11111"],
    "M": ["10001","11011","10101","10101","10001","10001","10001"],
    "N": ["10001","11001","10101","10011","10001","10001","10001"],
    "O": ["01110","10001","10001","10001","10001","10001","01110"],
    "P": ["11110","10001","10001","11110","10000","10000","10000"],
    "R": ["11110","10001","10001","11110","10100","10010","10001"],
    "S": ["01111","10000","10000","01110","00001","00001","11110"],
    "T": ["11111","00100","00100","00100","00100","00100","00100"],
    "U": ["10001","10001","10001","10001","10001","10001","01110"],
    "W": ["10001","10001","10001","10101","10101","11011","10001"],
    " ": ["000","000","000","000","000","000","000"],
    "’": ["11","01","10","00","00","00","00"],
    "'": ["11","01","10","00","00","00","00"],
    ".": ["0","0","0","0","0","1","1"],
    "-": ["000","000","000","111","000","000","000"],
    "?": ["01110","10001","00010","00100","00100","00000","00100"]
  };

  function buildLabel(text, columns, rows, centerRow = rows * .84) {
    const chars = [...text.toUpperCase()].map(char => glyphs[char] || glyphs["?"]);
    const length = chars.reduce((sum, glyph) => sum + glyph[0].length + 1, -1);
    const scaleX = 1;
    const scaleY = 2;
    const startColumn = Math.max(0, Math.floor((columns - length * scaleX) / 2));
    const startRow = Math.round(centerRow - 7 * scaleY / 2);
    const lit = new Set();
    let offset = startColumn;
    for (const glyph of chars) {
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < glyph[gy].length; gx++) {
          if (glyph[gy][gx] !== "1") continue;
          for (let sy = 0; sy < scaleY; sy++) {
            for (let sx = 0; sx < scaleX; sx++) {
              const row = startRow + gy * scaleY + sy;
              const col = offset + gx * scaleX + sx;
              if (row >= 0 && row < rows && col < columns) lit.add(row * columns + col);
            }
          }
        }
      }
      offset += (glyph[0].length + 1) * scaleX;
    }
    return lit;
  }

  // Paint a real matrix of rectangular light segments. The SVG and live label
  // are rendered together as cells; neither is painted as a solid silhouette on screen.
  function renderPanel(display, image, label, canvas, lights, flickerLights) {
    const width = display.clientWidth;
    const height = display.clientHeight;
    if (width < 24 || height < 24) return false;

    // Preserve fine details on small screens, but keep the segments visible.
    const labelOnly = !image;
    const columns = labelOnly ? 128 : Math.max(78, Math.min(104, Math.round(width / 3.65)));
    const rows = labelOnly ? 34 : Math.max(1, Math.round(columns * height / width * 1.22));
    const samples = 4;
    const pitchX = width / columns;
    const pitchY = height / rows;

    // Rasterise the content into a temporary transparent sampling buffer.
    let mask, pixels;
    if (!labelOnly) {
      mask = document.createElement("canvas");
      mask.width = columns * samples;
      mask.height = rows * samples;
      const sample = mask.getContext("2d", { willReadFrequently: true });
      if (!sample) return false;
      sample.setTransform(mask.width / width, 0, 0, mask.height / height, 0, 0);
      sample.imageSmoothingEnabled = true;
      sample.imageSmoothingQuality = "high";

      const inset = width * .075;
      const emblemTop = height * .075;
      const emblemBottom = height * .72;
      const emblemWidth = width - inset * 2;
      const emblemHeight = emblemBottom - emblemTop;
      const sourceWidth = Number(image.getAttribute("width")) || image.naturalWidth;
      const sourceHeight = Number(image.getAttribute("height")) || image.naturalHeight;
      const fit = Math.min(emblemWidth / sourceWidth, emblemHeight / sourceHeight);
      const drawWidth = sourceWidth * fit;
      const drawHeight = sourceHeight * fit;

      sample.drawImage(
        image,
        (width - drawWidth) / 2,
        emblemTop + (emblemHeight - drawHeight) / 2,
        drawWidth,
        drawHeight
      );
      pixels = sample.getImageData(0, 0, mask.width, mask.height).data;
    }

    // The protocol link uses the same 5×7 alphabet, but has two centred
    // lines and no empty display cells or casing behind the letters.
    const text = label.textContent.trim();
    const labelCells = labelOnly
      ? new Set([
        ...buildLabel(text.split(/\s+/)[0], columns, rows, 8.5),
        ...buildLabel(text.split(/\s+/).slice(1).join(" "), columns, rows, 25.5)
      ])
      : buildLabel(text, columns, rows);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);

    // Separate the static unlit grid from the illuminated segments so neither
    // the bloom nor the flicker can lighten the inactive cells or screen frame.
    function prepareCanvas(layer) {
      layer.width = Math.max(1, Math.round(width * ratio));
      layer.height = Math.max(1, Math.round(height * ratio));
      const context = layer.getContext("2d");
      if (!context) return null;
      context.setTransform(layer.width / width, 0, 0, layer.height / height, 0, 0);
      return context;
    }

    const background = prepareCanvas(canvas);
    const steady = prepareCanvas(lights);
    const flicker = prepareCanvas(flickerLights);
    if (!background || !steady || !flicker) return false;
    if (!labelOnly) {
      background.fillStyle = "#080604";
      background.fillRect(0, 0, width, height);
    }

    // The gaps are deliberately much wider than in a drawn grid overlay.
    // Faint outer edges make the lit cells luminous without filling the gaps.
    const segmentWidth = pitchX * .70;
    const segmentHeight = pitchY * .68;
    const gapX = (pitchX - segmentWidth) / 2;
    const gapY = (pitchY - segmentHeight) / 2;
    const pixelCount = samples * samples;

    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        let alpha = 0;
        if (pixels) {
          for (let sy = 0; sy < samples; sy++) {
            for (let sx = 0; sx < samples; sx++) {
              const x = column * samples + sx;
              const y = row * samples + sy;
              alpha += pixels[(y * mask.width + x) * 4 + 3];
            }
          }
        }

        const coverage = labelCells.has(row * columns + column) ? 1 : alpha / (255 * pixelCount);
        const x = column * pitchX + gapX;
        const y = row * pitchY + gapY;

        // All cells have the same dark housing, including the ones that
        // temporarily dim beneath the independently animated light layers.
        if (!labelOnly) {
          background.fillStyle = "#221509";
          background.fillRect(x, y, segmentWidth, segmentHeight);
        }
        if (coverage < .10) continue;

        // A deterministic scatter of roughly one cell in eight has its own
        // flicker timing. The selection is repeatable for a given grid.
        const hash = (Math.imul(row + 1, 73856093) ^ Math.imul(column + 1, 19349663)) >>> 0;
        const ctx = hash % 23 < 3 ? flicker : steady;

        // The active layers stay transparent between cells. A restrained
        // amber halo is drawn close to each individual luminous rectangle.
        const strength = Math.min(1, coverage * 1.35);
        const halo = .14 + .20 * strength;
        ctx.fillStyle = "rgba(255, 135, 8, " + halo + ")";
        ctx.fillRect(x - pitchX * .07, y - pitchY * .07,
          segmentWidth + pitchX * .14, segmentHeight + pitchY * .14);

        const red = Math.round(165 + 90 * strength);
        const green = Math.round(68 + 111 * strength);
        const blue = Math.round(6 + 32 * strength);
        ctx.fillStyle = "rgb(" + red + ", " + green + ", " + blue + ")";
        ctx.fillRect(x, y, segmentWidth, segmentHeight);

        // A restrained bright edge gives larger segments a physical surface.
        if (pitchY >= 3) {
          ctx.fillStyle = "rgba(255, 222, 136, " + (.12 + .18 * strength) + ")";
          ctx.fillRect(x, y, segmentWidth, Math.min(.6, segmentHeight * .18));
        }
      }
    }

    return true;
  }

  function loadImage(image) {
    if (image.complete) {
      return image.naturalWidth ? Promise.resolve() : Promise.reject(new Error("Image unavailable"));
    }
    return new Promise((resolve, reject) => {
      image.addEventListener("load", resolve, { once: true });
      image.addEventListener("error", reject, { once: true });
    });
  }

  async function initialise(display) {
    const image = display.querySelector(".adventure-choice-emblem");
    const label = display.querySelector(".adventure-choice-label");
    if (!label || (!image && !display.classList.contains("adventure-restart-display"))) return;

    try {
      if (image) await loadImage(image);
    } catch {
      return; // Leave the original image and live text in place.
    }

    function createLayer(className) {
      const layer = document.createElement("canvas");
      layer.className = className;
      layer.setAttribute("aria-hidden", "true");
      return layer;
    }

    const canvas = createLayer("adventure-choice-panel");
    const lights = createLayer("adventure-choice-lights");
    const flickerLights = createLayer("adventure-choice-flicker-lights");
    let frame = 0;

    function update() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        try {
          if (!renderPanel(display, image, label, canvas, lights, flickerLights)) return;
          if (!canvas.isConnected) display.append(canvas, lights, flickerLights);
          display.classList.add("is-segmented");
        } catch {
          // If the browser cannot sample the image (for example, an offline
          // file-origin restriction), retain the normal clickable fallback.
          canvas.remove();
          lights.remove();
          flickerLights.remove();
          display.classList.remove("is-segmented");
        }
      });
    }

    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(update);
      observer.observe(display);
    } else {
      window.addEventListener("resize", update);
    }

    update();
  }

  document.querySelectorAll(".adventure-choice-display").forEach(initialise);
})();

