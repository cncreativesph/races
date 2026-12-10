
(function () {
  if (!document.documentElement.classList.contains('pixhero-app-mode')) return;
  if (!window.PIXHERO_OPENING_MEDIA.backgroundMusic) return;
  const template = document.getElementById('pixheroAppAudioTemplate');
  if (!template) return;
  document.body.appendChild(template.content.cloneNode(true));
  const audio = document.getElementById('pixheroBackgroundAudio');
  if (!audio) return;
  const events = ['touchend', 'click', 'keydown'];
  function removeFallback() {
    events.forEach(function (type) {
      document.removeEventListener(type, tryPlay, true);
    });
  }
  function tryPlay() {
    if (audio.ended || !audio.paused) { removeFallback(); return; }
    try {
      const result = audio.play();
      if (result && typeof result.then === 'function') {
  result.then(removeFallback).catch(function () {});
      }
    } catch (_) {}
  }
  events.forEach(function (type) {
    document.addEventListener(type, tryPlay, { capture: true, passive: true });
  });
  audio.addEventListener('playing', removeFallback, { once: true });
  tryPlay();
})();
