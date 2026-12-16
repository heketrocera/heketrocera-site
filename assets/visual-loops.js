const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const visibleVideos = new Set();
const observer = new IntersectionObserver((entries) => {
  for (const { target: video, isIntersecting } of entries) {
    if (isIntersecting) {
      visibleVideos.add(video);
      playIfMotionIsAllowed(video);
    } else {
      visibleVideos.delete(video);
      video.pause();
    }
  }
});

function playIfMotionIsAllowed(video) {
  if (reducedMotion.matches) {
    video.pause();
  } else {
    video.play().catch(() => {
      // Leave the poster visible when the browser blocks autoplay.
    });
  }
}

reducedMotion.addEventListener("change", () => {
  visibleVideos.forEach(playIfMotionIsAllowed);
});

document.querySelectorAll("video[data-visual-loop]").forEach((video) => {
  observer.observe(video);
});
