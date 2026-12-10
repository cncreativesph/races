
(function () {
  const bar = document.getElementById('stickyFooterBar');
  if (!bar) return;
  const root = document.documentElement;
  const handle = document.getElementById('paginationDragHandle');
  const inner = document.getElementById('stickyFooterBarInner');
  const header = document.getElementById('pixhero-sticky-top');
  const mobile = window.matchMedia('(max-width: 768px), (pointer: coarse)');
  const compact = root.classList.contains('mobile-compact');
  const documentScale = 1;
  const footerScale = documentScale;
  const storageKey = (compact ? 'pixhero.results.pagination.clearance.v6' : 'pixhero.results.pagination.clearance.v5') + (root.classList.contains('pixhero-app-mode') ? '' : '.browser');
  const browserNav = !root.classList.contains('pixhero-app-mode');
  const minimumOffset = () => browserNav ? Math.ceil(108 * documentScale) : (root.dataset.pixheroDevice === 'android' ? 10 : (compact ? 25 : (mobile.matches ? 10 : 12)));
  const defaultOffset = minimumOffset;
  let preferred = defaultOffset();
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved !== null && Number.isFinite(Number(saved))) preferred = Number(saved);
  } catch (_) { /* WebView storage may be disabled. */ }
  let applied = defaultOffset();
  let drag = null;
  function bounds() {
    const rect = bar.getBoundingClientRect();
    const viewport = window.innerHeight;
    const local = parseFloat(bar.style.getPropertyValue('--footer-local-clearance') || getComputedStyle(bar).getPropertyValue('--footer-local-clearance') || getComputedStyle(root).getPropertyValue('--native-nav-clearance')) || 0;
    const safe = Math.max(0, viewport - rect.bottom - local * footerScale);
    const headerBottom = header ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
    const min = minimumOffset(); // Keep clear of the native bottom navigation.
    const max = Math.max(min, Math.floor(viewport - headerBottom - rect.height - safe - 16));
    return { min, max };
  }
  function apply(value, limits = bounds(), moving = false) {
    const { min, max } = limits;
    applied = Math.round(Math.min(max, Math.max(min, value)));
    bar.style.setProperty('--footer-local-clearance', (applied / footerScale) + 'px');
    if (moving) return; // Commit page padding only after the gesture ends.
    root.style.setProperty('--native-nav-clearance', (applied / documentScale) + 'px');
    handle.setAttribute('aria-valuemin', min);
    handle.setAttribute('aria-valuemax', max);
    handle.setAttribute('aria-valuenow', applied);
    handle.setAttribute('aria-valuetext', applied + ' pixels from bottom');
    root.style.setProperty('--pagination-height', Math.ceil(bar.getBoundingClientRect().height / documentScale) + 'px');
  }
  function save() {
    try { localStorage.setItem(storageKey, String(preferred)); } catch (_) {}
  }
  function reset() { preferred = defaultOffset(); apply(preferred); save(); }
  // A small vertical movement starts a drag, including in empty flex space.
  // Preserve ordinary taps and allow intentional horizontal swipes if needed.
  let suppressClick = false;
  bar.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    suppressClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
      start: applied, limits: bounds(), mode: null,
      scrollStart: inner.scrollLeft, canScroll: inner.scrollWidth > inner.clientWidth + 1 };
    // Capture on the original element so a normal tap still reaches its button.
    try { event.target.setPointerCapture(event.pointerId); } catch (_) {}
  }, true);
  window.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (!drag.mode) {
      if (drag.canScroll && ax >= 10 && ax > ay * 2) drag.mode = 'horizontal';
      else if (ay >= 3) drag.mode = 'vertical';
      else return;
      suppressClick = true;
      if (drag.mode === 'vertical') bar.classList.add('is-dragging');
      bar.classList.remove('is-scroll-hidden');
      try { bar.setPointerCapture(event.pointerId); } catch (_) {}
    }
    if (event.cancelable) event.preventDefault();
    if (drag.mode === 'horizontal') inner.scrollLeft = drag.scrollStart - dx;
    else apply(drag.start - dy, drag.limits, true);
  }, { passive: false });
  // Extra WebKit protection against native scrolling during a touch drag.
  bar.addEventListener('touchmove', event => {
    if (drag && event.touches.length === 1 && event.cancelable) {
      const touch = event.touches[0];
      if (drag.mode || Math.abs(touch.clientY - drag.y) >= 3 ||
  Math.abs(touch.clientX - drag.x) >= 10) event.preventDefault();
    }
  }, { passive: false });
  bar.addEventListener('contextmenu', event => event.preventDefault());
  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const mode = drag.mode;
    drag = null;
    bar.classList.remove('is-dragging');
    if (mode === 'vertical') { apply(applied); preferred = applied; save(); }
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  bar.addEventListener('lostpointercapture', event => {
    if (event.target === bar) endDrag(event);
  });
  window.addEventListener('blur', () => { if (drag) endDrag({pointerId: drag.id}); });
  // Stop the synthesized click after dragging from a Refresh/page button.
  // The next real pointerdown resets the flag; keyboard clicks still work.
  bar.addEventListener('click', event => {
    if (!suppressClick || event.detail === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick = false;
  }, true);
  handle.addEventListener('dblclick', reset);
  handle.addEventListener('keydown', event => {
    if (event.key === 'Home') { event.preventDefault(); reset(); return; }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown' && event.key !== 'End') return;
    event.preventDefault();
    apply(event.key === 'End' ? bounds().max : applied + (event.key === 'ArrowUp' ? 10 : -10));
    preferred = applied; save();
  });
  const measure = () => { if (!drag) apply(preferred); };
  measure();
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    if (header) observer.observe(header);
  }
  window.addEventListener('resize', measure);

  // Use document scroll direction (not finger direction). Ignore elastic
  // overscroll and tiny movements, and never hide while the bar is dragged.
  function scrollPosition() {
    const scrolling = document.scrollingElement || root;
    const max = Math.max(0, scrolling.scrollHeight - scrolling.clientHeight);
    return Math.min(max, Math.max(0, window.scrollY || scrolling.scrollTop || 0));
  }
  let lastScroll = scrollPosition();
  let scrollFrame = 0;
  let accumulated = 0;
  const scrollThreshold = 10;
  // A refresh replaces the list with short loading placeholders. Keep the
  // footer visible during the resulting scroll clamp and layout changes.
  let pageGraceUntil = 0;
  let reappearTimer = 0;
  let refreshCount = 0;
  let refreshGraceUntil = 0;
  function keepPaginationVisible() {
    clearTimeout(reappearTimer);
    reappearTimer = 0;
    lastScroll = scrollPosition();
    accumulated = 0;
    bar.classList.remove('is-scroll-hidden');
  }
  document.addEventListener('pixhero:page-navigation', () => {
    pageGraceUntil = performance.now() + 2000;
    keepPaginationVisible();
  });
  // A real user gesture cancels the programmatic scroll protection.
  for (const event of ['touchstart', 'wheel']) {
    window.addEventListener(event, (e) => {
      if (!bar.contains(e.target)) pageGraceUntil = 0;
    }, { passive: true });
  }
  document.addEventListener('pixhero:refresh-start', () => {
    refreshCount++;
    keepPaginationVisible();
  });
  document.addEventListener('pixhero:refresh-end', () => {
    refreshCount = Math.max(0, refreshCount - 1);
    // Allow the browser to finish applying the new list layout.
    refreshGraceUntil = performance.now() + 350;
    keepPaginationVisible();
  });
  function updateVisibility() {
    scrollFrame = 0;
    const current = scrollPosition();
    const delta = current - lastScroll;
    lastScroll = current;
    if (drag || refreshCount > 0 || performance.now() < Math.max(refreshGraceUntil, pageGraceUntil)) {
      keepPaginationVisible();
      return;
    }
    if (!delta) return;
    if (Math.sign(delta) !== Math.sign(accumulated)) accumulated = 0;
    accumulated += delta;
    if (Math.abs(accumulated) < scrollThreshold) return;
    // Up toward older scroll positions: hide. Down the page: show.
    if (accumulated < 0) {
      if (!bar.classList.contains('is-scroll-hidden')) {
        bar.classList.add('is-scroll-hidden');
        clearTimeout(reappearTimer);
        reappearTimer = setTimeout(() => {
          keepPaginationVisible();
        }, 3000);
      }
    } else {
      keepPaginationVisible();
    }
    accumulated = 0;
  }
  window.addEventListener('scroll', () => {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(updateVisibility);
  }, { passive: true });
  window.addEventListener('resize', () => { lastScroll = scrollPosition(); accumulated = 0; });
  bar.addEventListener('focusin', keepPaginationVisible);
})();
