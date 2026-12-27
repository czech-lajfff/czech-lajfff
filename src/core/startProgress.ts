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

export function startProgress(draw: (width: number, message: () => string) => void, reducedMotion = () => false) {
  let width = 0, stage = 0, base = 0, bytes = 0, since = 0;
  let message = () => t('ui.loading');
  let timer: ReturnType<typeof setInterval> | undefined;
  const render = () => {
    const mb = Math.floor(bytes / 10_000) / 100;
    const label = message;
    width = Math.max(width, startWidth(stage, bytes - base));
    const seconds = Math.floor((performance.now() - since) / 1000);
    const downloading = stage === 0.02 || stage === 0.1;
    const phase = downloading && mb > 0 && seconds >= 3
      ? () => t('ui.load.received', { phase: label(), mb: fmtNum(mb, 2) }) : label;
    draw(width, timer !== undefined && seconds >= 3 && reducedMotion()
      ? () => `${phase()} · ${seconds} s` : phase);
  };
  return (p: number, msg: () => string) => {
    if (p !== stage) {
      if (p === 0 || stage === 1) width = 0;
      stage = p;
      base = bytes;
      since = performance.now();
      if (p > 0 && p < 1) {
        timer ??= setInterval(() => {
          if (stage === 0.02 || stage === 0.1) {
            bytes = Math.max(bytes, receivedBytes(performance.getEntriesByType('resource') as PerformanceResourceTiming[]));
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
