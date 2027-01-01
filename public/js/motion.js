/* ==========================================================================
   WebDE - Material Design 3 Motion & Ink Ripple Engine
   ========================================================================== */

const RIPPLE_SELECTOR = [
  '.m3-ripple',
  '.m3-btn',
  '.m3-seg-btn',
  '.tool-btn',
  '.icon-btn',
  '.row-btn',
  '.win-btn',
  '.start-btn',
  '.quick-btn',
  '.task-item',
  '.tray-stats',
  '.tray-clock',
  '.tray-user',
  '.desk-icon',
  '.start-app',
  '.start-power button',
  '.tray-menu-list button',
  '.context-menu button',
  '.fm-shortcut',
  '.fm-crumb',
  '.term-chip',
  '.term-action',
  '.term-overlay-btn',
  '.wp-swatch',
  '.login-submit',
  '.login-eye',
  '.boot-retry',
].join(',');

let initialized = false;

export function spawnRipple(target, event) {
  if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const rect = target.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const isPointer = event && typeof event.clientX === 'number' && (event.clientX !== 0 || event.clientY !== 0);
  const x = isPointer ? event.clientX - rect.left : rect.width / 2;
  const y = isPointer ? event.clientY - rect.top : rect.height / 2;

  const dx = Math.max(x, rect.width - x);
  const dy = Math.max(y, rect.height - y);
  const radius = Math.hypot(dx, dy);
  const size = Math.max(radius * 2, 24);

  const wave = document.createElement('span');
  wave.className = 'm3-ripple-wave';
  wave.style.width = `${size}px`;
  wave.style.height = `${size}px`;
  wave.style.left = `${x - size / 2}px`;
  wave.style.top = `${y - size / 2}px`;

  target.appendChild(wave);

  const startTime = performance.now();
  let released = false;

  const release = () => {
    if (released) return;
    released = true;
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
    target.removeEventListener('pointerleave', release);

    const elapsed = performance.now() - startTime;
    const delay = Math.max(0, 180 - elapsed);
    setTimeout(() => {
      wave.classList.add('is-fading');
      setTimeout(() => wave.remove(), 340);
    }, delay);
  };

  window.addEventListener('pointerup', release, { once: true });
  window.addEventListener('pointercancel', release, { once: true });
  target.addEventListener('pointerleave', release, { once: true });
  // Safety cleanup in case pointer events are interrupted
  setTimeout(release, 1200);
}

export function initRipple() {
  if (initialized) return;
  initialized = true;
  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    const target = event.target.closest(RIPPLE_SELECTOR);
    if (!target || target.classList.contains('no-ripple')) return;
    spawnRipple(target, event);
  }, { passive: true });
}

/**
 * Helper to create a Google Material 3 circular indeterminate progress spinner SVG.
 */
export function createSpinnerSvg(className = 'm3-spinner') {
  return `<svg class="${className}" viewBox="0 0 48 48" aria-hidden="true"><circle class="m3-spinner-track" cx="24" cy="24" r="18" fill="none" stroke-width="4"/><circle class="m3-spinner-arc" cx="24" cy="24" r="18" fill="none" stroke-width="4" stroke-linecap="round"/></svg>`;
}
