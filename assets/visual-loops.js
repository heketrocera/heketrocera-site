/* Motion is automatic only for visible decorative loops, unless the
   system or the site's explicit tab-session preference pauses it. */
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const visibleVideos = new Set();
const videos = Array.from(document.querySelectorAll("video[data-visual-loop]"));
let pageActive = true;

function playIfMotionIsAllowed(video) {
  if (!pageActive || document.hidden || reducedMotion.matches || window.HeketroceraMotion?.paused()) {
    video.pause();
  } else {
    video.play().catch(() => {
      // Leave the poster visible when the browser blocks autoplay.
    });
  }
}
function refreshVisualLoops() {
  visibleVideos.forEach(playIfMotionIsAllowed);
}
if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(entries => {
    for (const {target: video,isIntersecting} of entries) {
      if (isIntersecting) {visibleVideos.add(video);playIfMotionIsAllowed(video);}
      else {visibleVideos.delete(video);video.pause();}
    }
  });
  videos.forEach(video => observer.observe(video));
} else {
  // Without visibility detection retain static posters rather than
  // triggering every video and consuming bandwidth.
  videos.forEach(video => video.pause());
}
reducedMotion.addEventListener("change",refreshVisualLoops);
window.HeketroceraMotion?.subscribe(refreshVisualLoops);
document.addEventListener("visibilitychange",refreshVisualLoops);
window.addEventListener("pagehide",()=>{pageActive=false;videos.forEach(video=>video.pause());});
window.addEventListener("pageshow",()=>{pageActive=true;refreshVisualLoops();});
