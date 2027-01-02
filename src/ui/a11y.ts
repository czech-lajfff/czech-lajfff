// Pořadí odpovídá vrstvám: nativní dialog je v top layer, pádová obrazovka má z-index 100,
// běžná modální menu (nastavení, vzhled, pauza) překrývají dialog, telefon a načítání.
export function keyboardPanel(): HTMLElement | null {
  const visibleOverlays = Array.from(document.querySelectorAll<HTMLElement>('.menu-overlay:not(.hidden)'));
  return document.querySelector<HTMLElement>('dialog[open]')
    ?? document.querySelector<HTMLElement>('#crash:not(.hidden)')
    ?? visibleOverlays[visibleOverlays.length - 1]
    ?? document.querySelector<HTMLElement>('#dialog:not(.hidden)')
    ?? document.querySelector<HTMLElement>('#bigmap:not(.hidden)')
    ?? document.querySelector<HTMLElement>('#fps-panel:not([hidden])')
    // Doznívající úvodní obrazovka (inert) už panelem není: klávesy patří simulaci.
    ?? document.querySelector<HTMLElement>('#phone:not(.hidden), #loading:not(.hidden):not([inert])');
}

const selector = 'button:not(:disabled), select:not(:disabled), input:not(:disabled), textarea:not(:disabled), a[href], summary, [tabindex]:not([tabindex="-1"])';

/** Všechny viditelné ovládací prvky panelu v pořadí Tab (včetně textarea, summary a focusovatelných ploch). */
export function panelControls(el: HTMLElement): HTMLElement[] {
  return Array.from(el.querySelectorAll<HTMLElement>(selector))
    .filter(b => b.tabIndex >= 0 && b.getClientRects().length > 0);
}

export function focusFirst(el: HTMLElement): void { panelControls(el)[0]?.focus(); }

/** Překreslení stejného formuláře nesmí klávesnicí vracet hráče na začátek. */
export function rememberFocus(el: HTMLElement): () => void {
  const pos = panelControls(el).indexOf(document.activeElement as HTMLElement);
  return () => { if (pos >= 0) panelControls(el)[pos]?.focus(); };
}

export function installKeyboardNavigation(): void {
  document.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || !(e.key === 'Tab' || e.key.startsWith('Arrow'))) return;
    const panel = keyboardPanel();
    // velká mapa si Tab a šipky obsluhuje sama (`onBigKey` v Maps.ts)
    if (!panel || panel.id === 'bigmap') return;
    const items = panelControls(panel);
    if (!items.length) return;
    const current = document.activeElement as HTMLElement;
    const i = items.indexOf(current);
    // Šipky v nativním formulářovém prvku mění hodnotu, nikoliv fokus.
    if (e.key !== 'Tab' && current?.matches('input, select, textarea')) return;
    const step = e.shiftKey || e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
    if (e.key === 'Tab' && i >= 0 && i + step >= 0 && i + step < items.length) return;
    e.preventDefault();
    items[i < 0 ? (step > 0 ? 0 : items.length - 1) : (i + step + items.length) % items.length].focus();
  });
}

/**
 * Velká mapa na ovladači: na plátně křížek posouvá a A vybírá cíl, LB/RB přibližují,
 * Y přejde na další tlačítko (a dokola zpět na plátno). Vrátí, jestli tlačítko obsloužila.
 */
function padMap(panel: HTMLElement, button: number, items: HTMLElement[], i: number): boolean {
  const el = items[i];
  if (button === 4 || button === 5) panel.querySelector<HTMLElement>(`[data-map="${button === 5 ? 'in' : 'out'}"]`)?.click();
  else if (button === 3) items[(i + 1) % items.length]?.focus();
  else if (button !== 1 && button !== 9 && i < 0) focusFirst(panel);
  else if (el?.id === 'bigmap-canvas' && (button === 0 || button >= 12)) {
    const key = button === 0 ? 'Enter' : ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'][button - 12]!;
    el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key, code: key }));
  } else return false;
  return true;
}

/** Nahoru/dolů vždy mění fokus; vlevo/vpravo upravují hodnotu formuláře. */
export function padNavigate(panel: HTMLElement, button: number): void {
  const items = panelControls(panel);
  const el = document.activeElement as HTMLElement;
  const i = items.indexOf(el);
  const step = button === 12 || button === 14 ? -1 : 1;
  if (panel.id === 'bigmap') { if (padMap(panel, button, items, i)) return; }
  else if (button >= 3 && button <= 5) return;
  if (button === 0) {
    if (i < 0) focusFirst(panel);
    else if (!(el instanceof HTMLSelectElement)) el.click();
  } else if (button === 1 || button === 9) {
    const back = button === 1 && panel.id === 'phone' ? panel.querySelector<HTMLElement>('[data-a="home"]') : null;
    if (back) { back.click(); return; }
    (i < 0 ? panel : el).dispatchEvent(new KeyboardEvent('keydown', { bubbles:true, key:'Escape', code:'Escape' }));
  } else if (button >= 14 && el instanceof HTMLSelectElement && i >= 0) {
    const options = Array.from(el.options).filter(o => !o.disabled);
    const option = options[options.indexOf(el.selectedOptions[0]) + step];
    if (option) { el.value = option.value; el.dispatchEvent(new Event('change')); }
  } else if (button >= 14 && el instanceof HTMLInputElement && el.type === 'range' && i >= 0) {
    if (step > 0) el.stepUp(); else el.stepDown();
    el.dispatchEvent(new Event('input'));
  } else if (items.length) {
    items[i < 0 ? 0 : (i + step + items.length) % items.length].focus();
  }
}
