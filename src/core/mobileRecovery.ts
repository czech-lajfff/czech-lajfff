import { type Quality } from '../settings/Settings';
import { START_KEY, parseStartRecord, saferLevel } from '../settings/startGuard';
import type { RunStorage } from '../settings/startRuns';

const SKIP = 'prague-life-mobile-quality-skip';

/** Před odebráním záznamů přes takeFailure. Nevyvozovat příčinu ani pád z pouhého skrytí. */
export function endedMobileRun(store: RunStorage | null, ended: ReadonlySet<string> | null, level: Quality | null, deferred = false): boolean {
  if (!store || !ended || !level) return false;
  try {
    // Také u dříve doloženého konce nejprve vyloučíme živou druhou kartu.
    let found = deferred;
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key?.startsWith(START_KEY + ':')) continue;
      if (!ended.has(key)) return false;
      const record = parseStartRecord(store.getItem(key));
      if (record?.state === 'running' && record.level === level && !record.own) found = true;
    }
    return found;
  } catch { return false; }
}

/** Po Ponechat přeskočíme právě jeden další nečekaný konec ve stejné kvalitě. */
export function recoveryChoice(store: RunStorage, level: Quality) {
  const lower = saferLevel(level, 'ultra');
  if (!lower) return null;
  try {
    if (store.getItem(SKIP) === level) {
      store.removeItem(SKIP);
      return null;
    }
  } catch { return null; }
  return { lower, keep() {
    try { store.setItem(SKIP, level); } catch { /* nedostupné úložiště */ }
  } };
}

// Přímý návrat nesmí čekat na volbu. Nabídka počká na příští úvodní obrazovku téže karty.
const DEFERRED = 'prague-life-mobile-quality-deferred';
export function deferRecovery(level: Quality, tab?: RunStorage): void {
  try { (tab ?? sessionStorage).setItem(DEFERRED, level); } catch { /* soukromé okno */ }
}
export function takeDeferred(level: Quality | null, tab?: RunStorage): boolean {
  try {
    const s = tab ?? sessionStorage;
    const value = s.getItem(DEFERRED);
    s.removeItem(DEFERRED);
    return !!level && value === level;
  } catch { return false; }
}
