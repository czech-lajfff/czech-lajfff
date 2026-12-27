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
    expect(autoGraphics(ultra, all)).toMatchObject({ pixelRatio: 0.6, shadowMapSize: 2048, drawDistance: 1400, pedDensity: 0.5, trafficCars: 24 });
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

  it('30 FPS drží a kolem nich nekmitá', () => {
    const q = new AutoQuality();
    expect(run(q, 33.4, 120)).toBe(0);
    run(q, 45, 10);
    const low = q.level;
    expect(run(q, 30, 300)).toBe(0);
    expect(q.level).toBe(low);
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
