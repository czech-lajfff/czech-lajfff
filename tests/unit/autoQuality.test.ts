import { describe, expect, it } from 'vitest';
import { AUTO_STEPS, AutoQuality, autoGraphics, nextStep } from '../../src/core/autoQuality';
import { defaultSettings, migrateSettings, QUALITY_PRESETS } from '../../src/settings/Settings';

const ultra = QUALITY_PRESETS.ultra;
/** `seconds` sekund stejných snímků; vrací počet změn */
function run(q: AutoQuality, ms: number, seconds: number, cpu = 10, base = ultra): number {
  let changes = 0;
  for (let t = 0; t < seconds * 1000; t += ms) if (q.add(ms, cpu, base)) changes++;
  return changes;
}

describe('žebřík režimu Auto', () => {
  it('nic nemění na uloženém nastavení a jde až na dno', () => {
    const all: number[] = [];
    for (let i = nextStep(ultra, all, 'gpu'); i !== null; i = nextStep(ultra, all, 'gpu')) all.push(i);
    expect(all.length).toBeGreaterThan(8);
    expect(autoGraphics(ultra, all)).toMatchObject({ pixelRatio: 0.5, shadowMapSize: 2048, drawDistance: 1400, pedDensity: 0.5, trafficCars: 24 });
    expect(autoGraphics(ultra, [])).toEqual(ultra);
    expect(ultra.ultraOff).toEqual([]);
  });

  it('vynechá stupně, které nic nezmění', () => {
    // obyčejný monitor: strop 1,25 ani 1,0 nic nedělá; bez Ultra není co vypínat
    const taken: number[] = [];
    const step = nextStep(QUALITY_PRESETS.high, taken, 'gpu', 1)!;
    expect(AUTO_STEPS[step].cut(autoGraphics(QUALITY_PRESETS.high, [], 1))).toMatchObject({ shadowRange: 60 });
  });
});

describe('slabý stroj se základem Nízká', () => {
  const low = QUALITY_PRESETS.low;

  it('každý stupeň, který se použije, něco opravdu ubere', () => {
    const taken: number[] = [];
    for (let i = nextStep(low, taken, 'gpu', 1); i !== null; i = nextStep(low, taken, 'gpu', 1)) {
      expect(autoGraphics(low, [...taken, i], 1)).not.toEqual(autoGraphics(low, taken, 1));
      taken.push(i);
    }
    // na Nízké zbývá jen rozlišení (0,8, 0,6 a 0,5) a úsporné domy
    expect(taken.length).toBe(4);
    expect(autoGraphics(low, taken, 1)).toEqual({ ...low, pixelRatio: 0.5, houseEconomy: true });
  });

  it('rozlišení ubírá jen tehdy, když snímek čeká na kartu', () => {
    const run = (ms: number, cpu: number) => {
      const q = new AutoQuality();
      for (let t = 0; t < 120_000; t += ms) q.add(ms, cpu, low, 1);
      return autoGraphics(low, q.taken, 1).pixelRatio;
    };
    // jen procesor: snímek je jen o zaokrouhlení na obnovu monitoru delší než jeho práce
    expect(run(50, 40)).toBe(1);
    // jen karta
    expect(run(70, 10)).toBe(0.5);
    // obojí pomalé
    expect(run(120, 45)).toBe(0.5);
  });

  it('jeden zásek mezi snímky po 33 ms rozlišení neubere', () => {
    const q = new AutoQuality();
    const run = (ms: number, length: number) => { for (let t = 0; t < length; t += ms) q.add(ms, 24, low, 1); };
    run(33.4, 10_000);
    run(66, 1000);
    run(33.4, 10_000);
    expect(q.level).toBe(0);
    // trvalé zpomalení na kartě ubere dál
    run(66, 4000);
    expect(q.level).toBeGreaterThan(0);
  });

  it('na trvale pomalém stroji se rozlišení ubírá ve svém pořadí i se základem Vysoká a Ultra', () => {
    for (const [base, first, second] of [[QUALITY_PRESETS.high, [2, 3], [2, 3, 6, 10]], [QUALITY_PRESETS.ultra, [0, 1], [0, 1, 2, 3]]] as const) {
      const q = new AutoQuality(), seen: number[][] = [];
      for (let t = 0; t < 30_000 && seen.length < 2; t += 66) if (q.add(66, 10, base)) seen.push([...q.taken]);
      expect(seen).toEqual([first, second]);
    }
  });

  it('čím pomalejší okno, tím víc stupňů naráz', () => {
    for (const [ms, steps] of [[40, 1], [70, 2], [160, 3]]) {
      const q = new AutoQuality();
      for (let t = 0; t < 20_000 && !q.level; t += ms) q.add(ms, 10, low, 1);
      expect(q.level).toBe(steps);
    }
  });
});

describe('řízení režimu Auto', () => {
  it('při pomalých snímcích ubírá, při rychlých s čekáním vrací až na uložené nastavení', () => {
    const q = new AutoQuality();
    run(q, 40, 30);
    const low = q.level;
    expect(low).toBeGreaterThan(3);
    run(q, 16.7, 9);
    expect(q.level).toBe(low);
    run(q, 16.7, 600);
    expect(q.level).toBe(0);
  });

  it('po přechodu na nižší předvolbu nevrací naprázdno stupně, které nic nedělají', () => {
    const low = QUALITY_PRESETS.low;
    const q = new AutoQuality();
    // zbytek z Ultry: odrazy a okluze Nízká nemá, rozlišení ano
    q.restore([0, 1, 10, 11]);
    expect(autoGraphics(low, q.taken).pixelRatio).toBe(0.6);
    run(q, 16.7, 15, 10, low);
    expect(q.taken).toEqual([0, 1, 10]);
    run(q, 16.7, 15, 10, low);
    expect(q.taken).toEqual([]);
    expect(autoGraphics(low, q.taken).pixelRatio).toBe(1);
  });

  it('po návratu z pozadí pár vteřin neměří a staré pomalé okno nepočítá', () => {
    const q = new AutoQuality();
    run(q, 16, 5);
    run(q, 45, 1.1);
    expect(q.level).toBe(0);
    q.wake();
    // nahrávání po probuzení: dlouhé i pomalé snímky
    run(q, 3000, 3);
    run(q, 400, 1.2);
    run(q, 45, 6);
    expect(q.level).toBe(0);
    run(q, 45, 6);
    expect(q.level).toBeGreaterThan(0);
  });

  it('ustálené je až po řadě oken beze změny', () => {
    const q = new AutoQuality();
    run(q, 16, 5);
    run(q, 50, 8);
    expect(q.level).toBeGreaterThan(0);
    expect(q.settled).toBe(false);
    run(q, 33.4, 30);
    expect(q.settled).toBe(true);
  });

  it('30 FPS drží a kolem nich nekmitá', () => {
    const q = new AutoQuality();
    expect(run(q, 33.4, 120)).toBe(0);
    run(q, 45, 10);
    const low = q.level;
    expect(run(q, 30, 300)).toBe(0);
    expect(q.level).toBe(low);
  });

  it('příznak pomalého snímku: jen když dlouho brzdí procesor, zhasne až po klidu', () => {
    const q = new AutoQuality();
    run(q, 16, 20);
    run(q, 50, 1.1, 45);
    expect(q.strained).toBe(false);
    run(q, 50, 6, 45);
    expect(q.strained).toBe(true);
    // střídání výpočtů procesoru uleví, ale ne na bezpečnou rezervu
    run(q, 30, 60, 25);
    expect(q.strained).toBe(true);
    run(q, 16, 25, 10);
    expect(q.strained).toBe(false);
    run(q, 50, 20, 10);
    expect(q.strained).toBe(false);
    run(q, 50, 8, 45);
    expect(q.strained).toBe(true);
    q.reset();
    expect(q.strained).toBe(false);
  });
  it('na displeji s 30 Hz se ubrané stupně po chvíli zkusí vrátit', () => {
    const q = new AutoQuality();
    run(q, 16, 5);
    run(q, 50, 8, 10);
    const taken = q.level;
    expect(taken).toBeGreaterThan(0);
    run(q, 33.4, 100, 8);
    expect(q.level).toBe(taken);
    run(q, 33.4, 60 + 140 * taken, 8);
    expect(q.level).toBe(0);
  });

  it('brzdí-li kolem 30 FPS karta, pokusy o návrat řídnou', () => {
    const q = new AutoQuality();
    run(q, 16, 5);
    run(q, 50, 8, 10);
    const base = q.level, raised: number[] = [];
    // vrácený stupeň vždy shodí snímek pod 30 FPS
    for (let t = 0, last = base; t < 1200; t += q.level < base ? 0.05 : 0.0334) {
      const ms = q.level < base ? 50 : 33.4;
      q.add(ms, 8, ultra);
      if (q.level < last) raised.push(t);
      last = q.level;
    }
    const gaps = raised.slice(1).map((t, i) => t - raised[i]);
    expect(raised.length).toBeGreaterThan(1);
    expect(raised.length).toBeLessThanOrEqual(4);
    gaps.slice(1).forEach((g, i) => expect(g).toBeGreaterThan(gaps[i] * 1.5));
  });

  it('úsporné domy jsou poslední stupeň karty, jen když na ni snímek čeká, a vracejí se s trojnásobnou trpělivostí', () => {
    const houses = AUTO_STEPS.findIndex((s) => s.sticky), low = QUALITY_PRESETS.low;
    const busy = new AutoQuality();
    run(busy, 16, 5, 10, low);
    run(busy, 90, 120, 80, low);
    expect(busy.taken).not.toContain(houses);
    const q = new AutoQuality();
    run(q, 16, 5, 10, low);
    run(q, 90, 60, 10, low);
    expect(q.taken[q.taken.length - 1]).toBe(houses);
    const level = q.level;
    run(q, 16, 25, 10, low);
    expect(q.level).toBe(level);
    run(q, 16, 15, 10, low);
    expect(q.level).toBeLessThan(level);
    expect(q.taken).not.toContain(houses);
  });

  it('po zapnutí první okna neměří', () => {
    const q = new AutoQuality();
    q.reset();
    expect(run(q, 40, 3)).toBe(0);
    expect(run(q, 40, 3)).toBeGreaterThan(0);
  });

  it('pravidelné propady pod 30 FPS kvalitu sníží', () => {
    const q = new AutoQuality();
    for (let i = 0; i < 600; i++) q.add(i % 5 === 4 ? 66.7 : 33.3, 10, ultra);
    expect(q.level).toBeGreaterThan(0);
  });

  it('jednotlivé záseky kvalitu nesnižují', () => {
    const q = new AutoQuality();
    for (let i = 0; i < 2000; i++) expect(q.add(i % 20 === 0 ? 250 : 20, 10, ultra)).toBe(false);
  });

  it('podle času procesoru vybere nejdřív správnou stranu', () => {
    const gpu = new AutoQuality(), cpu = new AutoQuality();
    run(gpu, 40, 3, 10);
    run(cpu, 40, 3, 35);
    expect(AUTO_STEPS[gpu.taken[0]].side).toBe('gpu');
    expect(AUTO_STEPS[cpu.taken[0]].side).toBe('cpu');
  });

  it('po marném pokusu o návrat čeká déle', () => {
    const q = new AutoQuality();
    run(q, 40, 4);
    const low = q.level;
    run(q, 24, 40);
    expect(q.level).toBeLessThan(low);
    run(q, 40, 8);
    const again = q.level;
    run(q, 24, 40);
    expect(q.level).toBe(again);
    run(q, 24, 40);
    expect(q.level).toBeLessThan(again);
  });

  it('při velké rezervě vrací po zhruba 10 s, po marném pokusu po dvojnásobku', () => {
    const q = new AutoQuality();
    run(q, 40, 10);
    const low = q.level;
    run(q, 16.7, 9);
    expect(q.level).toBe(low);
    run(q, 16.7, 6);
    expect(q.level).toBe(low - 1);
    run(q, 40, 8);
    const again = q.level;
    run(q, 16.7, 18);
    expect(q.level).toBe(again);
    run(q, 16.7, 10);
    expect(q.level).toBe(again - 1);
  });
});

describe('uložení režimu Auto', () => {
  it('přežije načtení a výchozí je vypnuté', () => {
    expect(defaultSettings('ultra').autoQuality).toBe(false);
    const on = { ...defaultSettings('ultra'), autoQuality: true };
    expect(migrateSettings(JSON.parse(JSON.stringify(on)))).toMatchObject({ autoQuality: true, quality: 'ultra', pixelRatio: 1.5 });
  });
});

it('stíny se vypnou, až nezbyde žádný jiný stupeň', () => {
  for (const side of ['cpu', 'gpu'] as const) {
    const taken: number[] = [];
    for (let i = nextStep(QUALITY_PRESETS.high, taken, side, 2, true); i !== null; i = nextStep(QUALITY_PRESETS.high, taken, side, 2, true)) taken.push(i);
    expect(taken.length).toBeGreaterThan(5);
    expect(taken.at(-1)).toBe(AUTO_STEPS.findIndex((s) => s.last));
  }
});

it('poslední stupeň vypne stíny, a to jen jednou', () => {
  const last = AUTO_STEPS.findIndex((s) => s.last);
  const off = AUTO_STEPS[last].cut(QUALITY_PRESETS.high);
  expect(off.shadows).toBe(false);
  expect(AUTO_STEPS[last].cut(off)).toBe(off);
});

describe('měření kolem 30 FPS', () => {
  function windows(q: AutoQuality, pattern: number[], count: number): number {
    let changes = 0, i = 0;
    for (let n = 0; n < count; n++) {
      let total = 0;
      while (total < 1000) {
        const ms = pattern[i++ % pattern.length];
        if (q.add(ms, 8, ultra)) changes++;
        total += ms;
      }
    }
    return changes;
  }

  it('za 200 oken při zaokrouhlení nebo střídání period neubere a vrátí starý škrt', () => {
    for (const pattern of [[33, 33, 34], [27.78, 34.72]]) {
      const q = new AutoQuality();
      expect(windows(q, pattern, 200)).toBe(0);
      q.restore([0]);
      expect(windows(q, pattern, 200)).toBe(1);
      expect(q.level).toBe(0);
    }
  });

  it('ubírá při 28–29 FPS i při pravidelném vynechání snímku', () => {
    for (const pattern of [[34.5], [35.7], [34, 35], [34, 35, 36], [33.3, 33.3, 33.3, 33.3, 33.3, 66.7]]) {
      expect(windows(new AutoQuality(), pattern, 200), pattern.join('/')).toBeGreaterThan(0);
    }
  });

  it('40 ms ubere po dvou oknech, pauza, skrytí a dlouhá mezera sérii rozdělí', () => {
    for (const pause of ['interrupt', 'wake', 'gap'] as const) {
      const q = new AutoQuality();
      expect(windows(q, [40], 1)).toBe(0);
      if (pause === 'gap') q.add(5001, 8, ultra);
      else q[pause]();
      expect(windows(q, [40], pause === 'interrupt' ? 1 : 9)).toBe(0);
      expect(windows(q, [40], 1)).toBe(1);
    }
  });

  it('při 40 ms ubere i s přestávkou měření každé dvě sekundy', () => {
    const q = new AutoQuality();
    q.reset();
    // Z 50 snímků v každém dvousekundovém úseku jeden vynechá dostavba.
    for (let cycle = 0; cycle < 4; cycle++) {
      expect(run(q, 40, 1.96, 8)).toBe(0);
      q.hold();
    }
    expect(run(q, 40, 1.96, 8)).toBe(1);
  });

  it('při 60 ms ubere i se zásekem 1,2 s každých pět sekund', () => {
    const q = new AutoQuality();
    q.reset();
    for (let cycle = 0; cycle < 3; cycle++) {
      run(q, 60, 3.8, 8);
      expect(q.add(1200, 8, ultra)).toBe(false);
    }
    expect(q.level).toBeGreaterThan(0);
  });

  it.each([[1000 / 30, 60], [25, 25]])('vrátí detail při %f ms i s pauzou každých %i s', (ms, seconds) => {
    const q = new AutoQuality();
    q.restore([0]);
    for (let cycle = 0; cycle < 3; cycle++) {
      run(q, ms, seconds, 8);
      q.interrupt();
    }
    expect(q.level).toBe(0);
  });

  it('ubere při 28 FPS, i když průměr bez nejdelšího snímku vychází pod mezí', () => {
    const pattern = [...Array<number>(20).fill(33.33), ...Array<number>(7).fill(35), 80];
    expect(windows(new AutoQuality(), pattern, 20)).toBeGreaterThan(0);
  });
});
