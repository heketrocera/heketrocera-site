(() => {
  "use strict";

  const minimum = 100;
  const maximum = 300;
  const step = 25;

  function initialise(figure) {
    const controls = figure.querySelector("[data-newspaper-controls]");
    const viewport = figure.querySelector("[data-newspaper-viewport]");
    const spread = figure.querySelector("[data-newspaper-spread]");
    const zoomOut = figure.querySelector("[data-newspaper-zoom-out]");
    const zoomIn = figure.querySelector("[data-newspaper-zoom-in]");
    const fit = figure.querySelector("[data-newspaper-zoom-fit]");
    const readout = figure.querySelector("[data-newspaper-zoom-value]");
    if (!controls || !viewport || !spread || !zoomOut || !zoomIn || !fit || !readout) return;

    let zoom = minimum;

    function setZoom(value) {
      const next = Math.max(minimum, Math.min(maximum, value));
      const wasZoomed = zoom > minimum;

      // On subsequent zoom steps, retain the part of the newspaper the
      // reader was looking at. Opening a fitted spread starts at its top-left.
      const centerX = (viewport.scrollLeft + viewport.clientWidth / 2) /
        Math.max(1, spread.offsetWidth);
      const centerY = (viewport.scrollTop + viewport.clientHeight / 2) /
        Math.max(1, spread.offsetHeight);

      zoom = next;
      figure.style.setProperty("--newspaper-zoom", zoom + "%");
      figure.classList.toggle("is-zoomed", zoom > minimum);
      readout.value = zoom + "%";
      zoomOut.disabled = zoom <= minimum;
      zoomIn.disabled = zoom >= maximum;
      fit.disabled = zoom === minimum;

      if (zoom === minimum || !wasZoomed) {
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
      } else {
        viewport.scrollLeft = Math.max(0, centerX * spread.offsetWidth - viewport.clientWidth / 2);
        viewport.scrollTop = Math.max(0, centerY * spread.offsetHeight - viewport.clientHeight / 2);
      }
    }

    zoomOut.addEventListener("click", () => setZoom(zoom - step));
    zoomIn.addEventListener("click", () => setZoom(zoom + step));
    fit.addEventListener("click", () => setZoom(minimum));

    setZoom(minimum);
    controls.hidden = false;
  }

  // Each newspaper has independent zoom controls. Browser zoom and native
  // responsive reflow continue to work without trying to infer device zoom.
  document.querySelectorAll("[data-newspaper-viewer]").forEach(initialise);
})();
