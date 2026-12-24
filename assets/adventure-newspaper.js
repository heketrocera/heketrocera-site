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
    let drag = null;
    let spaceHeld = false;

    function stopPan(event) {
      if (!drag || (event && event.pointerId !== drag.pointerId)) return;
      const pointerId = drag.pointerId;
      drag = null;
      figure.classList.remove("is-panning");
      if (viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
    }

    function clearSpace() {
      spaceHeld = false;
    }

    // The artwork itself can be grabbed while magnified. Leave touch input
    // alone so the browser provides its normal swipe and pinch behaviour.
    viewport.addEventListener("pointerdown", event => {
      if (zoom <= minimum || event.pointerType === "touch" || event.button !== 0 ||
          !event.isPrimary || !spread.contains(event.target)) return;
      if (drag) stopPan();

      drag = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: viewport.scrollLeft,
        top: viewport.scrollTop
      };

      viewport.focus({ preventScroll: true });
      viewport.setPointerCapture(event.pointerId);
      figure.classList.add("is-panning");
      event.preventDefault();
    });

    viewport.addEventListener("pointermove", event => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (event.pointerType === "mouse" && !(event.buttons & 1)) {
        stopPan(event);
        return;
      }
      viewport.scrollLeft = drag.left - (event.clientX - drag.x);
      viewport.scrollTop = drag.top - (event.clientY - drag.y);
      event.preventDefault();
    });

    viewport.addEventListener("pointerup", stopPan);
    viewport.addEventListener("pointercancel", stopPan);
    viewport.addEventListener("lostpointercapture", stopPan);
    viewport.addEventListener("dragstart", event => {
      if (zoom > minimum && spread.contains(event.target)) event.preventDefault();
    });

    // Space behaves as a temporary hand-tool shortcut when the pointer is
    // over the viewer (or the viewer has keyboard focus). Do not intercept
    // Space in unrelated links, buttons or editable fields.
    document.addEventListener("keydown", event => {
      if (event.code !== "Space" || zoom <= minimum || event.ctrlKey ||
          event.metaKey || event.altKey || event.shiftKey) return;

      const hovered = viewport.matches(":hover");
      const focused = viewport.contains(document.activeElement);
      if (!hovered && !focused) return;
      const interactive = event.target instanceof Element &&
        event.target.closest("button, input, textarea, select, a, [contenteditable]");
      if (interactive && !(hovered && controls.contains(interactive))) return;

      spaceHeld = true;
      event.preventDefault();
    });

    document.addEventListener("keyup", event => {
      if (event.code !== "Space" || !spaceHeld) return;
      clearSpace();
      event.preventDefault();
    });

    window.addEventListener("blur", () => {
      clearSpace();
      stopPan();
    });

    function setZoom(value) {
      const next = Math.max(minimum, Math.min(maximum, value));
      const wasZoomed = zoom > minimum;

      // On subsequent zoom steps, retain the part of the newspaper the
      // reader was looking at. Opening a fitted spread starts at its top-left.
      const centerX = (viewport.scrollLeft + viewport.clientWidth / 2) /
        Math.max(1, spread.offsetWidth);
      const centerY = (viewport.scrollTop + viewport.clientHeight / 2) /
        Math.max(1, spread.offsetHeight);

      stopPan();
      if (next === minimum) clearSpace();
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
