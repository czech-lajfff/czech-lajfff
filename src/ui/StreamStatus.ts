import { t, onLanguageChange } from '../i18n';

/** Stav mimo notifikace HUD: zůstane čitelný i během delšího výpadku. */
export function streamStatus() {
  const el = document.createElement('div');
  el.id = 'stream-status';
  el.setAttribute('role', 'status');
  el.hidden = true;
  document.body.append(el);
  let state: 'slow' | 'empty' | null = null;
  const render = () => {
    el.hidden = !state;
    el.textContent = state ? t(state === 'slow' ? 'ui.slowTiles' : 'ui.emptyTiles') : '';
  };
  onLanguageChange.push(render);
  return (next: typeof state) => { if (state !== next) { state = next; render(); } };
}
