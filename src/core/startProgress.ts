import { fmtNum, t } from '../i18n';

type Size = Pick<PerformanceResourceTiming, 'encodedBodySize' | 'transferSize'>;

/** Jen dokončené přenosy těla odpovědi. Mezipaměť a odpovědi 304 bez těla vynecháme. */
export function receivedBytes(entries: readonly Size[]): number {
  return entries.reduce((sum, e) => sum + (e.encodedBodySize > 0 && e.transferSize >= e.encodedBodySize
    ? e.encodedBodySize : 0), 0);
}

/** Celková velikost není známa. V úvodních fázích posouvá proužek každý přijatý MB
 * o dva procentní body, dokončení fáze určuje výhradně zavaděč. */
export function startWidth(stage: number, bytes: number): number {
  const end = stage === 0.02 ? 0.099 : stage === 0.1 ? 0.139 : stage;
  return Math.min(end, stage + bytes / 50_000_000);
}

/** Tak dlouho bez jakéhokoli postupu je na čase říct, že se nejspíš čeká na síť. */
export const START_STALL_MS = 20_000;
/** Bez připojení stačí krátká chvíle; to, co je v mezipaměti, se do té doby načte. */
export const START_OFFLINE_MS = 3_000;

/** Upozornění k nehybnému proužku. Stahování, kód a dlaždice leží pod 0,775; malování mapy a příprava
 * vykreslování už jen počítají, tam by hláška o připojení klamala. */
export function stallHint(stage: number, quietMs: number, online: boolean): 'ui.load.offline' | 'ui.load.stalled' | null {
  if (!(stage > 0 && stage < 0.775)) return null;
  if (!online) return quietMs >= START_OFFLINE_MS ? 'ui.load.offline' : null;
  return quietMs >= START_STALL_MS ? 'ui.load.stalled' : null;
}

/** Časovač běží po 500 ms; delší mezera znamená, že stálo hlavní vlákno, a to není čekání na síť. */
const BLOCK_MS = 1_500;

export function startProgress(draw: (width: number, message: () => string, announcement: () => string, working: boolean) => void, reducedMotion = () => false) {
  let width = 0, stage = 0, base = 0, bytes = 0, since = 0, moved = 0, seen = 0;
  let message = () => t('ui.loading');
  let timer: ReturnType<typeof setInterval> | undefined;
  const render = () => {
    const now = performance.now();
    if (now - seen > BLOCK_MS) moved = Math.min(now, moved + (now - seen - 500));
    seen = now;
    const mb = Math.floor(bytes / 10_000) / 100;
    const label = message;
    width = Math.max(width, startWidth(stage, bytes - base));
    const seconds = Math.floor((performance.now() - since) / 1000);
    const downloading = stage === 0.02 || stage === 0.1;
    const phase = downloading && mb > 0 && seconds >= 3
      ? () => t('ui.load.received', { phase: label(), mb: fmtNum(mb, 2) }) : label;
    const timed = timer !== undefined && seconds >= 3 && reducedMotion()
      ? () => `${phase()} · ${seconds} s` : phase;
    const hint = timer === undefined ? null
      : stallHint(stage, performance.now() - moved, typeof navigator === 'undefined' || navigator.onLine !== false);
    draw(width, hint ? () => t(hint, { phase: timed() }) : timed,
      hint ? () => t(hint, { phase: label() }) : label, timer !== undefined);
  };
  return (p: number, msg: () => string) => {
    if (p !== stage) {
      if (p === 0 || stage === 1) width = 0;
      stage = p;
      base = bytes;
      since = moved = seen = performance.now();
      if (p > 0 && p < 1) {
        timer ??= setInterval(() => {
          if (stage === 0.02 || stage === 0.1) {
            const received = receivedBytes(performance.getEntriesByType('resource') as PerformanceResourceTiming[]);
            if (received > bytes) { bytes = received; moved = performance.now(); }
          }
          render();
        }, 500);
      } else {
        clearInterval(timer);
        timer = undefined;
      }
    }
    message = msg;
    render();
  };
}
