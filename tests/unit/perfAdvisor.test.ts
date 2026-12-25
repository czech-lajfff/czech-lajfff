import { describe, expect, it } from 'vitest';
import {
  ADVISOR_LONG_FRAME_FRAC, ADVISOR_MIN_SAMPLES, ADVISOR_P95_LIMIT_MS, ADVISOR_SLOW_WINDOWS,
  ADVISOR_WARMUP_MS, ADVISOR_WINDOW_MS, PerfAdvisor, assessFrameWindow, nextLowerQuality,
  type PerfContext, type QualityOffer,
} from '../../src/core/perfAdvisor';
import { LONG_FRAME_MS } from '../../src/core/Telemetry';

const series = (n: number, ms: number) => Array.from({ length: n }, () => ms);
const context = (quality: PerfContext['quality'] = 'high', over: Partial<PerfContext> = {}): PerfContext => ({ quality, ...over });

/** Prožene aktivní běh přes zahřívací dobu (100ms snímky přesně na hranici 15 s). */
function warm(advisor: PerfAdvisor, quality: PerfContext['quality'] = 'high'): void {
  for (let i = 0; i < ADVISOR_WARMUP_MS / 100; i++) expect(advisor.observe(100, context(quality))).toBeNull();
}
/** Pustí jedno celé okno (výchozí 100 snímků po 50 ms = 5 s, všechny dlouhé). */
function window(advisor: PerfAdvisor, quality: PerfContext['quality'] = 'high', frames = 100, ms = 50): QualityOffer | null {
  let offer: QualityOffer | null = null;
  for (let i = 0; i < frames; i++) {
    const result = advisor.observe(ms, context(quality));
    if (result) offer = result;
  }
  return offer;
}

describe('nabídka nižší kvality: mapování a hranice okna', () => {
  it('nižší předvolba: ultra → high, high → medium, medium i custom → low, low už nic', () => {
    expect(nextLowerQuality('ultra')).toBe('high');
    expect(nextLowerQuality('high')).toBe('medium');
    expect(nextLowerQuality('medium')).toBe('low');
    expect(nextLowerQuality('custom')).toBe('low');
    expect(nextLowerQuality('low')).toBeNull();
  });

  it('hranice p95 25 ms, dlouhých snímků nad 33,4 ms a minimálního počtu vzorků', () => {
    expect(ADVISOR_P95_LIMIT_MS).toBe(25);
    expect(LONG_FRAME_MS).toBe(33.4);
    expect(ADVISOR_LONG_FRAME_FRAC).toBe(0.25);
    expect(ADVISOR_MIN_SAMPLES).toBe(10);
    expect(assessFrameWindow([])).toEqual({ frames: 0, p95Ms: 0, longFrac: 0, slow: false });
    expect(assessFrameWindow([Number.NaN, 0, -5, Number.POSITIVE_INFINITY])).toEqual({ frames: 0, p95Ms: 0, longFrac: 0, slow: false });

    // p95 přesně 25 ms není nad mezí; 26 ms bez dlouhých snímků také ne (podíl dlouhých je 0).
    expect(assessFrameWindow(series(200, 25))).toEqual({ frames: 200, p95Ms: 25, longFrac: 0, slow: false });
    expect(assessFrameWindow(series(200, 26))).toEqual({ frames: 200, p95Ms: 26, longFrac: 0, slow: false });
    // Sdílená hranice telemetrie: 33,4 ms přesně se mezi dlouhé nepočítá, 33,41 ms ano.
    expect(assessFrameWindow(series(100, LONG_FRAME_MS))).toEqual({ frames: 100, p95Ms: 33.4, longFrac: 0, slow: false });
    expect(assessFrameWindow(series(100, 33.41))).toEqual({ frames: 100, p95Ms: 33.41, longFrac: 1, slow: true });
    // Minimum vzorků v okně: 9 dlouhých snímků nestačí, 10 už ano.
    expect(assessFrameWindow(series(9, 100))).toEqual({ frames: 9, p95Ms: 100, longFrac: 1, slow: false });
    expect(assessFrameWindow(series(10, 100))).toEqual({ frames: 10, p95Ms: 100, longFrac: 1, slow: true });
  });

  it('podíl dlouhých snímků musí být ostře nad 25 %, ne přesně 25 %', () => {
    const exactlyQuarter = assessFrameWindow([...series(150, 20), ...series(50, 40)]);
    expect(exactlyQuarter.frames).toBe(200);
    expect(exactlyQuarter.p95Ms).toBe(40);
    expect(exactlyQuarter.longFrac).toBe(0.25);
    expect(exactlyQuarter.slow).toBe(false);

    const overQuarter = assessFrameWindow([...series(149, 20), ...series(51, 40)]);
    expect(overQuarter.frames).toBe(200);
    expect(overQuarter.p95Ms).toBe(40);
    expect(overQuarter.longFrac).toBe(0.255);
    expect(overQuarter.slow).toBe(true);
  });

  it('neplatné vzorky se nezapočítají ani nezředí podíl dlouhých snímků', () => {
    const mixed = assessFrameWindow([...series(149, 20), ...series(51, 40), 0, -1, Number.NaN, Number.POSITIVE_INFINITY]);
    expect(mixed.frames).toBe(200);
    expect(mixed.longFrac).toBe(0.255);
    expect(mixed.slow).toBe(true);
  });
});

describe('nabídka nižší kvality: stavový automat', () => {
  it('nabídne až po 15 s aktivního běhu a dvou po sobě jdoucích pomalých 5s oknech', () => {
    const advisor = new PerfAdvisor();
    expect(ADVISOR_WARMUP_MS).toBe(15_000);
    expect(ADVISOR_WINDOW_MS).toBe(5_000);
    expect(ADVISOR_SLOW_WINDOWS).toBe(2);
    expect(advisor.offered).toBe(false);
    warm(advisor);
    expect(advisor.offered).toBe(false);
    expect(window(advisor)).toBeNull(); // první pomalé okno
    expect(advisor.offered).toBe(false);
    const offer = window(advisor);
    expect(offer).toMatchObject({ from: 'high', to: 'medium', p95Ms: 50, longFrac: 1, frames: 100 });
    expect(advisor.offered).toBe(true);
  });

  it('dva ojedinělé intervaly po 5,1 s okna s jedním vzorkem nespustí; dostatek vzorků ano', () => {
    const isolated = new PerfAdvisor();
    warm(isolated);
    // Regresní: každý 5100ms snímek sám uzavře 5s okno s jedním vzorkem, i když je dlouhý.
    for (let i = 0; i < 20; i++) expect(isolated.observe(5100, context('high'))).toBeNull();
    expect(isolated.offered).toBe(false);

    const enough = new PerfAdvisor();
    warm(enough);
    // 10 vzorků po 500 ms = přesně 5 s; každé okno má dost vzorků a dvě po sobě jdoucí nabídnou.
    expect(window(enough, 'high', 10, 500)).toBeNull();
    expect(enough.offered).toBe(false);
    expect(window(enough, 'high', 10, 500)).toMatchObject({ from: 'high', to: 'medium', frames: 10 });
    expect(enough.offered).toBe(true);
  });

  it('samotná doba zahřívání ani pomalý snímek při načítání se nepočítají', () => {
    const advisor = new PerfAdvisor();
    // 100 snímků během načítání by bez příznaku loading stihlo 10 s; nesmí posunout zahřívání.
    for (let i = 0; i < 100; i++) expect(advisor.observe(100, context('high', { loading: true }))).toBeNull();
    warm(advisor);
    expect(window(advisor)).toBeNull();
    expect(advisor.offered).toBe(false);
    expect(window(advisor)).toMatchObject({ to: 'medium' });
    expect(advisor.offered).toBe(true);
  });

  it('pauza, načítání i skrytá karta přeruší sérii, i když jsou před i po nich pomalá okna', () => {
    for (const flag of ['loading', 'paused', 'hidden'] as const) {
      const advisor = new PerfAdvisor();
      warm(advisor);
      expect(window(advisor)).toBeNull(); // první pomalé okno
      expect(advisor.observe(50, context('high', { [flag]: true }))).toBeNull();
      // Po přerušení je potřeba znovu dvou po sobě jdoucích oken, ne jen jednoho.
      expect(window(advisor)).toBeNull();
      expect(advisor.offered).toBe(false);
      expect(window(advisor)).toMatchObject({ to: 'medium' });
      expect(advisor.offered).toBe(true);
    }
  });

  it('rychlostné okno mezi dvěma pomalými sérii vynuluje počítadlo', () => {
    const advisor = new PerfAdvisor();
    warm(advisor);
    expect(window(advisor)).toBeNull();
    // 300 snímků po 16,67 ms ≈ 5 s rychlého běhu → jedno rychlé okno.
    expect(window(advisor, 'high', 300, 16.67)).toBeNull();
    expect(window(advisor)).toBeNull();
    expect(advisor.offered).toBe(false);
    expect(window(advisor)).toMatchObject({ to: 'medium' });
  });

  it('nabídka přijde nejvýš jednou za relaci, i když zpomalení pokračuje', () => {
    const advisor = new PerfAdvisor();
    warm(advisor);
    window(advisor);
    const offer = window(advisor);
    expect(offer?.to).toBe('medium');
    expect(advisor.offered).toBe(true);
    for (let i = 0; i < 300; i++) expect(advisor.observe(50, context('high'))).toBeNull();
    expect(advisor.offered).toBe(true);
    expect(advisor.observe(50, context('medium'))).toBeNull();
    expect(advisor.observe(50, context('high', { paused: true }))).toBeNull();
    expect(advisor.observe(100, context('high'))).toBeNull();
  });

  it('kvalitu jen doporučí, sama ji nezmění (ani objekt předaný v kontextu)', () => {
    const advisor = new PerfAdvisor();
    const frozen = Object.freeze({ quality: 'high' as const });
    for (let i = 0; i < ADVISOR_WARMUP_MS / 100; i++) advisor.observe(100, frozen);
    window(advisor);
    const offer = window(advisor);
    expect(offer).toMatchObject({ from: 'high', to: 'medium' });
    expect(frozen.quality).toBe('high');
  });

  it('medium a custom nabídnou low, low nikdy nenabídne nic', () => {
    for (const [quality, target] of [['medium', 'low'], ['custom', 'low']] as const) {
      const advisor = new PerfAdvisor();
      warm(advisor, quality);
      expect(window(advisor, quality)).toBeNull();
      expect(window(advisor, quality)).toMatchObject({ from: quality, to: target });
    }
    const low = new PerfAdvisor();
    warm(low, 'low');
    for (let i = 0; i < 200; i++) expect(low.observe(50, context('low'))).toBeNull();
    expect(low.offered).toBe(false);
    // Po ručním zvýšení kvality se měří znovu od začátku, ne ze starých oken.
    expect(window(low, 'medium')).toBeNull();
    expect(low.offered).toBe(false);
    expect(window(low, 'medium')).toMatchObject({ from: 'medium', to: 'low' });
  });

  it('změna kvality uprostřed série přeruší počítadlo a návrh použije novou kvalitu', () => {
    const advisor = new PerfAdvisor();
    warm(advisor, 'high');
    expect(window(advisor, 'high')).toBeNull();
    expect(window(advisor, 'medium')).toBeNull(); // změna quality na začátku okna sérii vynulovala
    expect(advisor.offered).toBe(false);
    expect(window(advisor, 'medium')).toMatchObject({ from: 'medium', to: 'low' });
  });

  it('neplatné doby snímku se ignorují a nespustí návrh', () => {
    const advisor = new PerfAdvisor();
    warm(advisor);
    for (const bad of [Number.NaN, 0, -50, Number.POSITIVE_INFINITY]) expect(advisor.observe(bad, context('high'))).toBeNull();
    expect(advisor.offered).toBe(false);
    expect(window(advisor)).toBeNull();
    expect(window(advisor)).toMatchObject({ to: 'medium' });
  });
});
