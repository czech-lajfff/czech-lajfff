import type { Slot } from '../save/saveGuard';

// Jednorázová značka pro tuto kartu. Shoda celého slotu stejně jako v saveGuard, včetně starého kurýra.
const KEY = 'prague-life-mobile-return';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const snapshot = (slot: Slot, mode: string) => JSON.stringify([mode, slot.raw, slot.courier]);

/** Po ztrátě WebGL lze bezpečně obnovit jen úspěšně uloženou relaci. */
export function markMobileReturn(slot: Slot, mode: string, lost: boolean, store?: Store): boolean {
  try {
    const target = store ?? sessionStorage;
    target.removeItem(KEY);
    if (!slot.raw || slot.problem) return false;
    target.setItem(KEY, (lost ? 'gpu:' : 'hidden:') + snapshot(slot, mode));
    return true;
  } catch { return false; }
}

/** Nové otevření stránky ani obyčejné obnovení po skrytí nesmí samo spustit simulaci. */
export function peekMobileReturn(slot: Slot, mode: string, discarded: boolean, store?: Store): boolean {
  try {
    const target = store ?? sessionStorage;
    const mark = target.getItem(KEY);
    if (!mark || !slot.raw || slot.problem) return false;
    const data = snapshot(slot, mode);
    return mark === 'gpu:' + data || (discarded && mark === 'hidden:' + data);
  } catch { return false; }
}

export function takeMobileReturn(slot: Slot, mode: string, discarded: boolean, store?: Store): boolean {
  const restore = peekMobileReturn(slot, mode, discarded, store);
  try { (store ?? sessionStorage).removeItem(KEY); } catch { return false; }
  return restore;
}

export function clearMobileReturn(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* nedostupné úložiště */ }
}
