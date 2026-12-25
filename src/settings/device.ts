import type { DeviceInfo } from './Settings';

/** Dotykové zařízení (nebo vynucené přes `?touch=1`). */
export function isTouchDevice(search = location.search): boolean {
  const p = new URLSearchParams(search).get('touch');
  if (p === '1') return true;
  if (p === '0') return false;
  return (navigator.maxTouchPoints ?? 0) > 0 && matchMedia('(pointer: coarse)').matches;
}

/** Informace o zařízení pro výběr výchozí kvality. */
export function deviceInfo(gl: WebGLRenderingContext | WebGL2RenderingContext | null): DeviceInfo {
  let gpu = '';
  try {
    if (gl) {
      // Firefox vrací název GPU přímo přes RENDERER, ladicí rozšíření tam je zastaralé.
      const ext = /Firefox\//.test(navigator.userAgent) ? null : gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    }
  } catch { /* ignore */ }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return { gpu, touch: isTouchDevice(), cores: nav.hardwareConcurrency, memory: nav.deviceMemory };
}

/**
 * Smí hra stahovat živá data? Automatizovaný prohlížeč (testy, CI) síť nevolá a má deterministické počasí, pokud si
 * o ně výslovně neřekne přes `?weather=real`.
 */
export function liveDataAllowed(search = location.search): boolean {
  const p = new URLSearchParams(search).get('weather');
  return p === 'real' || (p !== 'climate' && !navigator.webdriver);
}

export function safeStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}
