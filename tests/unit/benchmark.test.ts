import { describe, expect, it } from 'vitest';
import { budgetMs, finished, holds, ladder, nextAdvice, recommend, settleAdvice, targetFps, worthMeasuringParts, type AdviceIn, type Measured, suggestAuto } from '../../src/benchmark/advice';
import { browserName, gpuName, issueUrl, MAX_URL, memoryStep, reportData, reportText, systemName, type Outcome } from '../../src/benchmark/report';
import { combine, drift, loadMs, refreshRate, summarize, type Summary } from '../../src/benchmark/stats';
import { demandOf, heaviest, PART_IDS, readCosts, saveCosts } from '../../src/settings/graphicsParts';
import { QUALITY_PRESETS, type GraphicsSettings } from '../../src/settings/Settings';

const many = (ms: number, n = 200) => Array.from({ length: n }, () => ms);
const summary = (fps: number, over: Partial<Summary> = {}): Summary => ({ frames: 500, fps, low1: fps * 0.7, p50: 1000 / fps, p95: 1100 / fps, p99: 1300 / fps, cpu: 5, gpu: 8, ...over });

describe('statistika benchmarku', () => {
  it('FPS, percentily a nejhorší procento', () => {
    const s = summarize({ raf: [...many(10, 198), 100, 100], cpu: many(4), gpu: many(7) });
    expect(s).toMatchObject({ frames: 200, p50: 10, p95: 10, low1: 10, cpu: 4, gpu: 7 });
    expect(s.fps).toBeCloseTo(91.7, 1);
    expect(summarize({ raf: [], cpu: [], gpu: [] })).toMatchObject({ frames: 0, fps: 0, low1: 0 });
  });
  it('trasa bere rozestupy ze všech scén a zátěž z nejhorší', () => {
    const s = combine([{ raf: many(10), cpu: many(3), gpu: many(9) }, { raf: many(30), cpu: many(8), gpu: many(5) }]);
    expect(s).toMatchObject({ frames: 400, fps: 50, cpu: 8, gpu: 9 });
    expect(loadMs(s)).toBe(9);
  });
  it('obnovu displeje pozná i s vynechanými snímky', () => {
    expect(refreshRate([...many(16.7, 60), ...many(33.4, 40)])).toBe(60);
    expect(refreshRate(many(8.3))).toBe(120);
    expect(refreshRate(many(6.9))).toBe(144);
    expect(refreshRate([])).toBe(60);
  });
  it('kolísání mezi stejnými měřeními', () => {
    expect(drift({ cpu: 5, gpu: 10 }, { cpu: 5, gpu: 13 })).toBeCloseTo(0.3);
    expect(drift({ cpu: 0, gpu: 0 }, { cpu: 5, gpu: 13 })).toBe(0);
  });
});

describe('doporučení', () => {
  const m = (ultra: number): Measured => ({
    levels: { ultra: { cpu: 8, gpu: ultra }, high: { cpu: 6, gpu: 10 }, medium: { cpu: 5, gpu: 7 }, low: { cpu: 4, gpu: 4 } },
    parts: { ao: { cpu: 0, gpu: 3 }, trees: { cpu: 0.5, gpu: 5 }, grass: { cpu: 0, gpu: 2.5 }, people: { cpu: 3, gpu: 0.05 }, grade: { cpu: 0, gpu: 0 } },
  });
  const pick = (x: Measured, budget: number) => { const steps = ladder(x, budget); return finished(steps[recommend(steps, budget)].graphics); };
  it('cíl nepřesáhne obnovu displeje', () => {
    expect(targetFps('max', 144)).toBe(144);
    expect(targetFps(60, 50)).toBe(50);
    expect(budgetMs(60, 60)).toBeCloseTo(14.17, 1);
  });
  it('výkonná karta dostane celou Ultra i s automatickým rozlišením', () => {
    expect(pick(m(10), 14)).toEqual({ ...QUALITY_PRESETS.ultra, quality: 'ultra' });
  });
  it('těsný výkon vypne jen to, co nejvíc brzdí a nejmíň je vidět', () => {
    const g = pick(m(17), 14);
    expect(g.quality).toBe('custom');
    expect(g.ultraEffects).toBe(true);
    expect(g.ultraOff.length).toBeLessThanOrEqual(2);
    expect(g.ultraOff).toContain('grass');
    // brzdí karta: procesorový prvek by nic nepřinesl
    expect(g.ultraOff).not.toContain('people');
  });
  it('když osekaná Ultra nestačí, vezme nižší předvolbu', () => {
    expect(pick(m(60), 14).quality).toBe('high');
    expect(pick({ ...m(60), levels: { ...m(60).levels, high: { cpu: 6, gpu: 20 } } }, 14).quality).toBe('medium');
  });
  it('nejslabší stroj dostane poslední krok, ne chybu', () => {
    const slow: Measured = { levels: { ultra: { cpu: 100, gpu: 300 }, low: { cpu: 50, gpu: 60 } }, parts: {} };
    const steps = ladder(slow, 14);
    expect(recommend(steps, 14)).toBe(steps.length - 1);
    expect(steps[steps.length - 1].graphics.pixelRatio).toBe(0.75);
    expect(recommend(ladder({ levels: {}, parts: {} }, 14), 14)).toBe(-1);
  });
  it('dodržení cíle', () => {
    expect(holds(summary(60), 60)).toBe(true);
    expect(holds(summary(60, { p95: 40 }), 60)).toBe(false);
    expect(holds(summary(48), 60)).toBe(false);
    expect(holds(summary(0, { frames: 0 }), 60)).toBe(false);
  });
});

/** MacBook Neo: FPS, nejhorší 1 % a 95. percentil z tabulky vlastníka. Zátěž pro žebřík bere 95. percentil. */
const neoRow = (fps: number, low1: number, p95: number): Summary =>
  summary(fps, { low1, p50: 1000 / fps, p95, p99: p95 * 1.2, cpu: p95 * 0.4, gpu: p95 });
const NEO_LEVELS = {
  ultra: neoRow(4.2, 0.3, 650.5),
  high: neoRow(47, 7, 33.5),
  medium: neoRow(54.6, 15.6, 33.3),
  low: neoRow(54.5, 5.7, 17.6),
} as const;
const NEO_STRIPPED = neoRow(18.9, 3.6, 83.4);
const loadOf = (s: Summary) => ({ cpu: s.cpu, gpu: s.gpu });
const neoMeasured = (): Measured => ({
  levels: { ultra: loadOf(NEO_LEVELS.ultra), high: loadOf(NEO_LEVELS.high), medium: loadOf(NEO_LEVELS.medium), low: loadOf(NEO_LEVELS.low) },
  parts: {
    facades: { cpu: 20, gpu: 558.9 }, antialias: { cpu: 4, gpu: 256.5 }, ao: { cpu: 2, gpu: 86.5 }, water: { cpu: 3, gpu: 73.8 },
    landmarks: { cpu: 8, gpu: 40 }, trees: { cpu: 6, gpu: 35 }, people: { cpu: 12, gpu: 20 }, cars: { cpu: 5, gpu: 18 },
  },
});
const neoVerify = (g: GraphicsSettings): Summary => {
  const f = finished(g);
  return f.quality === 'custom' && f.ultraEffects ? NEO_STRIPPED : f.quality === 'ultra' ? NEO_LEVELS.ultra
    : f.quality === 'high' ? NEO_LEVELS.high : f.quality === 'medium' ? NEO_LEVELS.medium : NEO_LEVELS.low;
};
const adviceOf = (levels: AdviceIn['levels'], measured: Measured, goal: 30 | 60, tries: number, full: AdviceIn['full'] = { ultra: true, high: true, medium: true, low: true }): AdviceIn =>
  ({ measured, levels, full, budget: budgetMs(goal, 60), target: targetFps(goal, 60), tries });

describe('doporučení z naměřených úrovní', () => {
  it('MacBook Neo, cíl 30 FPS: Vysoká cíl drží, osekaná Ultra ne', () => {
    expect(holds(NEO_LEVELS.high, 30)).toBe(true);
    expect(holds(NEO_STRIPPED, 30)).toBe(false);
    expect(worthMeasuringParts(neoMeasured().levels.ultra, budgetMs(30, 60), false)).toBe(false);
    const pick = settleAdvice(adviceOf(NEO_LEVELS, neoMeasured(), 30, 2, { ultra: true, high: true, medium: false, low: false }), neoVerify);
    expect(finished(pick.graphics).quality).toBe('high');
    expect(pick.held).toBe(true);
    expect(pick.route.fps).toBe(47);
  });
  it('MacBook Neo, cíl 60 FPS: nic cíl nedrží, doporučí nejrychlejší změřenou Střední', () => {
    expect(holds(NEO_LEVELS.high, 60)).toBe(false);
    expect(holds(NEO_LEVELS.medium, 60)).toBe(false);
    expect(holds(NEO_LEVELS.low, 60)).toBe(false);
    const pick = settleAdvice(adviceOf(NEO_LEVELS, neoMeasured(), 60, 2), neoVerify);
    expect(finished(pick.graphics).quality).toBe('medium');
    expect(pick.held).toBe(false);
    expect(pick.route.fps).toBe(54.6);
  });
  it('silný stroj dostane celou Ultra beze změny', () => {
    const levels = { ultra: summary(72), high: summary(90), medium: summary(110), low: summary(120) };
    const measured: Measured = { levels: { ultra: { cpu: 8, gpu: 10 }, high: { cpu: 6, gpu: 10 }, medium: { cpu: 5, gpu: 7 }, low: { cpu: 4, gpu: 4 } }, parts: {} };
    const pick = settleAdvice(adviceOf(levels, measured, 60, 2), (g) => levels[finished(g).quality === 'custom' ? 'low' : finished(g).quality as 'ultra' | 'high' | 'medium' | 'low']);
    expect(finished(pick.graphics)).toEqual({ ...QUALITY_PRESETS.ultra, quality: 'ultra' });
    expect(pick.held).toBe(true);
  });
  it('osekaná Ultra, která cíl drží, zůstane doporučená', () => {
    const levels = { ultra: summary(40, { p95: 28 }), high: summary(70), medium: summary(80), low: summary(90) };
    const measured: Measured = {
      levels: { ultra: { cpu: 8, gpu: 17 }, high: { cpu: 6, gpu: 10 }, medium: { cpu: 5, gpu: 7 }, low: { cpu: 4, gpu: 4 } },
      parts: { ao: { cpu: 0, gpu: 3 }, trees: { cpu: 0.5, gpu: 5 }, grass: { cpu: 0, gpu: 2.5 }, people: { cpu: 3, gpu: 0.05 }, grade: { cpu: 0, gpu: 0 } },
    };
    const stripped = summary(62);
    const pick = settleAdvice(adviceOf(levels, measured, 60, 2), (g) => finished(g).ultraEffects && finished(g).ultraOff.length ? stripped : levels[finished(g).quality === 'ultra' ? 'ultra' : 'high']);
    expect(finished(pick.graphics).quality).toBe('custom');
    expect(finished(pick.graphics).ultraEffects).toBe(true);
    expect(pick.held).toBe(true);
    expect(pick.route.fps).toBe(62);
  });
  it('když nic nedrží, doporučí nejrychlejší změřenou, ne poslední zkoušenou', () => {
    const levels = { ultra: summary(12, { p95: 90 }), high: summary(22, { p95: 50 }), medium: summary(28, { p95: 40 }), low: summary(26, { p95: 38 }) };
    const measured: Measured = {
      levels: { ultra: { cpu: 40, gpu: 80 }, high: { cpu: 20, gpu: 40 }, medium: { cpu: 16, gpu: 32 }, low: { cpu: 14, gpu: 30 } },
      parts: {},
    };
    const pick = settleAdvice(adviceOf(levels, measured, 60, 2), (g) => {
      const q = finished(g).quality;
      return q === 'custom' ? summary(18, { p95: 70 }) : levels[q];
    });
    expect(pick.held).toBe(false);
    expect(finished(pick.graphics).quality).toBe('medium');
    expect(pick.route.fps).toBe(28);
  });
  it('po neúspěchu osekané Ultra už další osekanou nezkouší', () => {
    const levels = { ultra: summary(39, { p95: 30 }), high: summary(48, { p95: 29 }), medium: summary(50, { p95: 28 }), low: summary(53, { p95: 27 }) };
    const measured: Measured = {
      levels: { ultra: { cpu: 6, gpu: 20 }, high: { cpu: 6, gpu: 17 }, medium: { cpu: 6, gpu: 16 }, low: { cpu: 6, gpu: 15 } },
      parts: { grass: { cpu: 6, gpu: 8 }, trees: { cpu: 6, gpu: 4 } },
    };
    const input = adviceOf(levels, measured, 60, 4);
    const first = nextAdvice(input, []);
    expect(first.verify?.ultraEffects && first.verify.ultraOff.length).toBeTruthy();
    const failed = { graphics: first.verify!, route: summary(40, { p95: 30 }) };
    const second = nextAdvice(input, [failed]);
    expect(second.verify).toBeTruthy();
    expect(finished(second.verify!).quality).toBe('high');
    const seen: string[] = [];
    settleAdvice(input, (g) => {
      seen.push(`${finished(g).quality}:${g.ultraOff.join(',')}`);
      return summary(40, { p95: 30 });
    });
    expect(seen.filter((x) => /^custom:.+/.test(x))).toHaveLength(1);
  });
  it('když ověření Vysoké na trase selže, nedoporučí ji s textem, že cíl drží', () => {
    const levels = { high: summary(32, { p95: 40 }), medium: summary(39, { p95: 60 }), low: summary(40, { p95: 59 }) };
    const measured: Measured = { levels: { high: { cpu: 6, gpu: 29 }, medium: { cpu: 6, gpu: 26 }, low: { cpu: 6, gpu: 23 } }, parts: {} };
    expect(holds(levels.high, 30)).toBe(true);
    expect(holds(levels.low, 30)).toBe(false);
    const route = summary(25, { p95: 65 });
    const pick = settleAdvice(adviceOf(levels, measured, 30, 2, { high: true, medium: false, low: false }), () => route);
    expect(pick.held).toBe(false);
    expect(finished(pick.graphics).quality).not.toBe('high');
    expect(pick.route.fps).toBe(40);
  });
  it('po neúspěchu Vysoké na trase doporučí Střední, která podle měření drží a ověřit se nestihla', () => {
    const levels = {
      ultra: summary(18, { p95: 70 }), high: summary(32, { p95: 40 }), medium: summary(36, { p95: 42 }), low: summary(38, { p95: 48 }),
    };
    const measured: Measured = {
      levels: { ultra: { cpu: 8, gpu: 40 }, high: { cpu: 10, gpu: 30 }, medium: { cpu: 8, gpu: 24 }, low: { cpu: 7, gpu: 22 } },
      parts: { grass: { cpu: 1, gpu: 20 }, trees: { cpu: 1, gpu: 15 } },
    };
    expect(holds(levels.high, 30)).toBe(true);
    expect(holds(levels.medium, 30)).toBe(true);
    const pick = settleAdvice(adviceOf(levels, measured, 30, 2, { ultra: true, high: true, medium: false, low: false }), (g) => {
      const f = finished(g);
      if (f.ultraEffects) return summary(16, { p95: 80 });
      if (f.quality === 'high') return summary(24, { p95: 62 });
      return levels.medium;
    });
    expect(finished(pick.graphics).quality).toBe('medium');
    expect(pick.held).toBe(true);
    expect(pick.route.fps).toBe(36);
    expect(pick.routeFull).toBe(false);
  });
  it('když ověření vyvrátí všechny úrovně, vezme nejrychlejší skutečně změřenou a u ověřené výsledek z trasy', () => {
    const levels = { high: summary(48, { p95: 40 }), medium: summary(36, { p95: 60 }), low: summary(34, { p95: 62 }) };
    const measured: Measured = { levels: { high: { cpu: 10, gpu: 30 }, medium: { cpu: 8, gpu: 24 }, low: { cpu: 7, gpu: 22 } }, parts: {} };
    expect(holds(levels.high, 30)).toBe(true);
    expect(holds(levels.medium, 30)).toBe(false);
    const highRoute = summary(22, { p95: 70 });
    const pick = settleAdvice(adviceOf(levels, measured, 30, 1, { high: true, medium: false, low: false }), (g) =>
      finished(g).quality === 'high' ? highRoute : summary(20, { p95: 72 }));
    expect(pick.held).toBe(false);
    expect(finished(pick.graphics).quality).toBe('medium');
    expect(pick.route.fps).toBe(36);
    const onlyHigh = settleAdvice(adviceOf({ high: levels.high }, { levels: { high: measured.levels.high }, parts: {} }, 30, 1), () => highRoute);
    expect(onlyHigh.held).toBe(false);
    expect(onlyHigh.route.fps).toBe(22);
    expect(onlyHigh.routeFull).toBe(true);
  });
  it('v rychlém režimu nezapíše nejnáročnější scénu jako celou trasu', () => {
    const levels = { ultra: summary(20, { p95: 55 }), high: summary(40, { p95: 28 }), medium: summary(50), low: summary(55) };
    const measured: Measured = {
      levels: { ultra: { cpu: 20, gpu: 50 }, high: { cpu: 10, gpu: 24 }, medium: { cpu: 8, gpu: 18 }, low: { cpu: 6, gpu: 14 } },
      parts: {},
    };
    const input = adviceOf(levels, measured, 30, 0, { ultra: true, high: false, medium: false, low: false });
    const pick = settleAdvice(input, () => summary(10));
    expect(finished(pick.graphics).quality).toBe('high');
    expect(pick.held).toBe(true);
    expect(pick.routeFull).toBe(false);
  });
});

describe('náročnost prvků', () => {
  it('rozhoduje horší z procesoru a karty', () => {
    expect([demandOf('grade'), demandOf('ao'), demandOf('people'), demandOf('trees')]).toEqual([1, 2, 3, 3]);
  });
  it('změřené hodnoty se uloží a poškozený obsah se zahodí', () => {
    let saved: string | null = null;
    const store = { getItem: () => saved, setItem: (_: string, v: string) => { saved = v; } };
    expect(readCosts(store)).toEqual({});
    saveCosts(store, { ao: 1.5, trees: 0 });
    saveCosts(store, {}); // přerušené měření prvků starší hodnoty nesmaže
    expect(readCosts(store)).toEqual({ ao: 1.5, trees: 0 });
    for (const bad of ['{', '[]', '{"parts":{"ao":"<b>","neznamy":1,"trees":-1}}']) { saved = bad; expect(readCosts(store)).toEqual({}); }
    expect(readCosts(null)).toEqual({});
    expect(heaviest({ ao: 1.5, trees: 3, bloom: 0.2, people: 0.5 })).toEqual(['trees', 'ao', 'people']);
    expect(heaviest({})).toEqual([]);
  });
});

describe('hlášení', () => {
  const outcome: Outcome = {
    kind: 'full', goal: 60, refresh: 60, gpuTimer: true, unsteady: true, held: true, loadSeconds: 12.4, memoryMb: 900, quality: 'custom',
    graphics: { ...QUALITY_PRESETS.ultra, ultraOff: ['grass'] }, route: summary(60), routeFull: true,
    levels: { ultra: summary(40), high: summary(60), medium: summary(60), low: summary(60) }, parts: Object.fromEntries(PART_IDS.map((id) => [id, 1.234])),
  };
  const UA = 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36';
  const machine = { gpu: 'ANGLE (NVIDIA, GeForce RTX 4070 | `x` <b>)', userAgent: UA, cores: 8, memory: 8, touch: true, screen: [1920, 1080] as [number, number], view: [1280, 720] as [number, number], pixelRatio: 1.25 };
  const d = reportData(outcome, machine, '4.0.0 abc1234');
  it('zařízení jen hrubě, bez modelu telefonu a znaků pro tabulku', () => {
    expect(browserName(UA)).toBe('Chrome 131');
    expect(systemName(UA)).toBe('Android');
    expect(browserName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('Firefox 140');
    expect(browserName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15')).toBe('Safari 18');
    expect(gpuName(machine.gpu)).toBe('ANGLE (NVIDIA, GeForce RTX 4070 x b )');
    expect(memoryStep(16)).toBe('8+ GB');
    const text = reportText(d);
    expect(text).not.toMatch(/SM-S918B|Mozilla|UP1A/);
    expect(JSON.parse(/```json\n(.*)\n```/.exec(text)![1])).toEqual(JSON.parse(JSON.stringify(d)));
    expect(d.routeFull).toBe(true);
    expect(reportData({ ...outcome, routeFull: false }, machine, '4.0.0 abc1234').routeFull).toBe(false);
    expect(reportText(reportData({ ...outcome, routeFull: false }, machine, '4.0.0 abc1234'))).toMatch(/Nejnáročnější scéna|Most demanding scene/);
  });
  it('i nejdelší hlášení se vejde do adresy, jinak se vloží ze schránky', () => {
    const { url, filled } = issueUrl('https://github.com/x/y/', d, reportText(d));
    expect(filled).toBe(true);
    expect(url.length).toBeLessThan(MAX_URL);
    expect(url).toMatch(/^https:\/\/github\.com\/x\/y\/issues\/new\?template=benchmark\.yml/);
    expect(issueUrl('https://github.com/x/y', d, 'x'.repeat(9000)).filled).toBe(false);
  });
});

describe('nabídka režimu Auto', () => {
  const of = (goal: 30 | 60 | 'max', fps: number, held = true, unsteady = false): boolean => suggestAuto({ goal, held, unsteady, route: { fps } });
  it('MacBook Neo ji nedostane: Vysoká 47 i Střední 54,6 mají nad 30 FPS rezervu', () => {
    expect(of(30, NEO_LEVELS.high.fps)).toBe(false);
    expect(of(60, NEO_LEVELS.medium.fps, false)).toBe(false);
  });
  it('slabý stroj bez rezervy ji dostane při každém cíli', () => {
    for (const goal of [30, 60, 'max'] as const) expect(of(goal, 24, false)).toBe(true);
    expect(of(30, 33)).toBe(true);
  });
  it('při cíli 30 i po nedrženém nebo kolísavém měření', () => {
    expect(of(30, 45, false)).toBe(true);
    expect(of(30, 45, true, true)).toBe(true);
    expect(of(60, 90, true, true)).toBe(false);
  });
});
