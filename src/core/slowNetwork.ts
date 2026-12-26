// Rychlost připojení podle toho, co se při startu opravdu stáhlo. Čistá logika, testy tests/unit/slowNetwork.test.ts.

/** pod touto rychlostí (Mb/s) se data Ultra stáhnou až po základu; 14 MB by start zdržely o víc než 11 s */
export const SLOW_MBPS = 10;
/** menší vzorek nic neříká */
const MIN_BYTES = 500_000;

type Entry = Pick<PerformanceResourceTiming, 'responseStart' | 'responseEnd' | 'encodedBodySize' | 'transferSize'>;

/** Mb/s z dob, kdy se něco stahovalo (souběžné soubory se počítají jednou); null = málo dat nebo vše z mezipaměti */
export function measuredMbps(entries: readonly Entry[]): number | null {
  // transferSize 0 = mezipaměť; odpověď 304 má jen hlavičky
  const files = entries.filter((e) => e.transferSize > 0 && e.transferSize >= e.encodedBodySize && e.responseEnd > e.responseStart && e.responseStart > 0)
    .sort((a, b) => a.responseStart - b.responseStart);
  let bytes = 0, ms = 0, end = 0;
  for (const f of files) {
    bytes += f.encodedBodySize;
    ms += Math.max(0, f.responseEnd - Math.max(f.responseStart, end));
    end = Math.max(end, f.responseEnd);
  }
  return bytes >= MIN_BYTES && ms > 0 ? (bytes * 8) / 1000 / ms : null;
}

interface Connection { type?: string; saveData?: boolean; effectiveType?: string }
const connection = (): Connection => (navigator as Navigator & { connection?: Connection }).connection ?? {};

/** Rychlost ani spořič dat nerozliší mobilní síť od pomalé Wi-Fi. */
export const cellularData = (net: Connection = connection()): boolean => net.type === 'cellular';

/** spořič dat v prohlížeči (hlásí ho jen Chromium) */
export const saveData = (): boolean => connection().saveData === true;

/** `?defer=1` a `?defer=0` rozhodnutí přebijí (testy a měření) */
export function deferUltra(search: string, entries: readonly Entry[], net: Connection = connection()): boolean {
  const forced = new URLSearchParams(search).get('defer');
  if (forced === '1' || forced === '0') return forced === '1';
  const mbps = measuredMbps(entries);
  // změřená rychlost má přednost před odhadem prohlížeče; z mezipaměti není co odkládat, ani se spořičem dat
  return mbps !== null && (net.saveData === true || mbps < SLOW_MBPS);
}
