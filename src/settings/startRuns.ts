// Záznamy pojistky startu pro jednotlivé otevřené karty. Každé načtení stránky má vlastní klíč i zámek (Web Locks):
// zámek zmizí s procesem stránky, takže značka bez zámku patří běhu, který náhle skončil. Testy tests/unit/startRuns.test.ts.
import { type Falls, NO_FALLS, parseStartRecord, START_KEY, type StartRecord } from './startGuard';
import { QUALITIES, type KeyValueStore, type Quality } from './Settings';

export const FALLS_KEY = 'prague-life-falls';
export type RunStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export const newRunKey = (): string => `${START_KEY}:${Math.random().toString(36).slice(2, 12)}`;

/** úložiště pro `StartGuard`: smazaná značka po sobě nenechá prázdný klíč */
export const runStore = (s: RunStorage | null): KeyValueStore | null =>
  s && { getItem: (k) => s.getItem(k), setItem: (k, v) => { if (v) s.setItem(k, v); else s.removeItem(k); } };

const runKeys = (s: RunStorage | null): string[] =>
  Array.from({ length: s?.length ?? 0 }, (_, i) => s!.key(i)).filter((k): k is string => !!k && (k === START_KEY || k.startsWith(`${START_KEY}:`)));

/**
 * Značky, jejichž stránka už neběží; null = prohlížeč běžící stránky neprozradí. Seznam značek se bere před dotazem na zámky:
 * okno spuštěné mezitím by v odpovědi ještě nebylo a vypadalo by jako pád.
 */
export async function endedRuns(s: RunStorage | null, locks: Pick<LockManager, 'query'> | undefined = globalThis.navigator?.locks): Promise<ReadonlySet<string> | null> {
  try {
    const keys = runKeys(s), state = await Promise.race([locks?.query(), new Promise<undefined>((r) => { setTimeout(r, 1000); })]);
    if (!state) return null;
    const alive = new Set([...state.held ?? [], ...state.pending ?? []].map((l) => l.name));
    return new Set(keys.filter((k) => !alive.has(k)));
  } catch { return null; }
}

/**
 * Vybere a smaže značky běhů, které náhle skončily (`ended`); víc karet najednou (výpadek proudu) je jeden pád. Bez `ended`
 * platí jen zapsaná selhání, značky by mohly patřit jiné otevřené kartě.
 */
export function takeFailure(s: RunStorage | null, ended: ReadonlySet<string> | null): StartRecord | null {
  let worst: StartRecord | null = null;
  try {
    for (const k of runKeys(s)) {
      const r = parseStartRecord(s!.getItem(k)), written = r?.state === 'failed' || r?.state === 'lost';
      // společný klíč je z verze před zámky
      if (r && k !== START_KEY && !written && !ended?.has(k)) continue;
      s!.removeItem(k);
      if (r && (!worst || QUALITIES.indexOf(r.level) > QUALITIES.indexOf(worst.level))) worst = r;
    }
  } catch { /* úložiště není dostupné */ }
  return worst;
}

/** Zámek jen po dobu platné značky: po odchodu ze stránky ho pouští, aby nebránil návratu z mezipaměti prohlížeče. */
export function runLock(name: string, locks: Pick<LockManager, 'request'> | undefined = globalThis.navigator?.locks): (on: boolean) => void {
  let release: (() => void) | null = null;
  return (on) => {
    if (on === !!release) return;
    if (!on) { release!(); release = null; return; }
    const until = new Promise<void>((r) => { release = r; });
    try { locks?.request(name, () => until).catch(() => {}); } catch { /* bez zámků se značky jiných karet nepočítají */ }
  };
}

export function readFalls(s: Pick<Storage, 'getItem'> | null): Falls {
  try {
    const r = JSON.parse(s?.getItem(FALLS_KEY) ?? 'null') as { times?: unknown; hold?: unknown } | null;
    return {
      times: Array.isArray(r?.times) ? r.times.filter((t): t is number => typeof t === 'number' && Number.isFinite(t)) : [],
      hold: QUALITIES.includes(r?.hold as Quality) ? r!.hold as Quality : null,
    };
  } catch { return NO_FALLS; }
}
export function saveFalls(s: Pick<Storage, 'setItem' | 'removeItem'> | null, f: Falls): void {
  try { if (f.times.length || f.hold) s?.setItem(FALLS_KEY, JSON.stringify(f)); else s?.removeItem(FALLS_KEY); } catch { /* soukromé okno */ }
}
