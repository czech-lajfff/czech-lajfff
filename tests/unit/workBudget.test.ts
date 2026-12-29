import { describe, expect, it } from 'vitest';
import { buildBudget, CPU_TARGET, heavyStepOk, nextBaseCpu, nextPeriod, runBudgetedSteps, streamBudget, workLeft } from '../../src/core/workBudget';

describe('workBudget', () => {
  it('rychlý prohlížeč má plný rozpočet streamingu, pomalý menší, nejméně 1 ms', () => {
    expect(streamBudget(6, 16.7)).toBe(4);
    expect(streamBudget(11, 99)).toBeCloseTo(CPU_TARGET - 11);
    expect(streamBudget(16, 99.9)).toBe(1);
  });
  it('při pomalých snímcích dá streamingu desetinu periody', () => {
    expect(streamBudget(16, 100)).toBe(10);
    expect(streamBudget(9, 1500)).toBe(150);
  });
  it('nedělitelný krok jen s rezervou', () => {
    expect(heavyStepOk(6, 4)).toBe(true);
    expect(heavyStepOk(10.5, 2)).toBe(false);
    expect(heavyStepOk(10, 0)).toBe(true);
    // po dlouhém čekání i bez rezervy (pomalý stroj: každý snímek)
    expect(heavyStepOk(40, 4, 200)).toBe(true);
    expect(heavyStepOk(10.5, 2, 50)).toBe(false);
  });
  it('dělitelná práce dostane zbytek snímku, nejméně 0,5 ms', () => {
    expect(workLeft(6, 2, 3)).toBe(3);
    expect(workLeft(11, 1, 3)).toBeCloseTo(1.5);
    expect(workLeft(13, 2, 3)).toBe(0.5);
  });
  it('softwarové WebGL (základ nad 25 ms) má plné rozpočty, okolí se nezdržuje', () => {
    expect(streamBudget(150, 99)).toBe(4);
    expect(heavyStepOk(150, 4, 0)).toBe(true);
    expect(workLeft(150, 4, 3)).toBe(3);
    expect(workLeft(24, 0, 3)).toBe(0.5);
  });
  it('stavba okolí: při pomalých snímcích (SwiftShader, nízké CPU) desetina periody, jinak zbytek snímku', () => {
    expect(buildBudget(9, 0, 3, 16.7)).toBe(3);
    expect(buildBudget(13, 2, 3, 16.7)).toBe(0.5);
    expect(buildBudget(9, 0, 3, 99)).toBe(3);
    expect(buildBudget(9, 0, 3, 1500)).toBe(150);
    expect(buildBudget(9, 0, 3, 120)).toBe(12);
  });
  it('perioda snímku: jedna dlouhá pauza (skrytá karta) nepřepne na pomalé snímky', () => {
    let p = 16.7;
    p = nextPeriod(p, 60_000);
    expect(p).toBeLessThan(100);
    for (let i = 0; i < 60; i++) p = nextPeriod(p, 1500);
    expect(p).toBeGreaterThan(400);
  });
  it('základ snímku je klouzavý průměr bez streamingu', () => {
    let b = 6;
    for (let i = 0; i < 100; i++) b = nextBaseCpu(b, 14, 4);
    expect(b).toBeCloseTo(10, 1);
    expect(nextBaseCpu(10, 2, 5)).toBeCloseTo(9);
  });
});

describe('workBudget: extrémní doby snímku', () => {
  it('nextPeriod: nulová a záporná mezera periodu jen zkrátí, obrovská pauza se zastropuje na 500 ms', () => {
    expect(nextPeriod(20, 0)).toBeCloseTo(18, 12);
    expect(nextPeriod(20, -5000)).toBeCloseTo(18, 12);
    expect(nextPeriod(20, -Infinity)).toBeCloseTo(18, 12);
    const huge = nextPeriod(20, 60_000), trillion = nextPeriod(20, 1e15), inf = nextPeriod(20, Infinity);
    expect(huge).toBeCloseTo(68, 12);
    expect(trillion).toBe(huge);
    expect(inf).toBe(huge);
  });

  it('nextPeriod: opakované obří mezery zůstanou pod stropem 500 ms a po normálním snímku klesají', () => {
    let p = 16.7;
    for (let i = 0; i < 300; i++) {
      p = nextPeriod(p, 1e12);
      expect(p).toBeLessThanOrEqual(500);
    }
    expect(p).toBeCloseTo(500, 6);
    expect(nextPeriod(p, 1000)).toBeCloseTo(500, 6);
    expect(nextPeriod(p, 0)).toBeCloseTo(450, 6);
    expect(nextPeriod(p, 16.7)).toBeCloseTo(451.67, 6);
  });

  it('nextPeriod: samotná jedna obrovská pauza po startu nepřepne na pomalé snímky (pod 100 ms)', () => {
    for (const gap of [1000, 10_000, 60_000, 1e12, Infinity]) {
      expect(nextPeriod(16.7, gap)).toBeLessThan(100);
    }
  });

  it('streamBudget: nulová, záporná i podprahová perioda berou rozpočet podle základu CPU', () => {
    expect(streamBudget(6, 0)).toBe(4);
    expect(streamBudget(11, 0)).toBeCloseTo(CPU_TARGET - 11, 12);
    expect(streamBudget(16, -20)).toBe(1);
    expect(streamBudget(16, 99.999)).toBe(1);
    expect(streamBudget(11, -Infinity)).toBeCloseTo(2.5, 12);
  });

  it('streamBudget: hranice 100 ms přepne z rezervy na desetinu periody', () => {
    expect(streamBudget(18, 99.99)).toBe(1);
    expect(streamBudget(18, 100)).toBe(10);
    expect(streamBudget(18, 100.01)).toBeCloseTo(10.001, 12);
  });

  it('streamBudget: extrémní základ CPU je bezpečný (záporný dá plný strop, obrovský 4 ms)', () => {
    expect(streamBudget(-1000, 16.7)).toBe(4);
    expect(streamBudget(1e9, 16.7)).toBe(4);
    expect(streamBudget(Infinity, 99)).toBe(4);
    expect(streamBudget(-Infinity, 16.7)).toBe(4);
  });

  it('workLeft: streamed mimo realitu drží meze 0,5 a max, záporný streamed vytáhne max', () => {
    expect(workLeft(9, 1e12, 3)).toBe(0.5);
    expect(workLeft(9, 100, 3)).toBe(0.5);
    expect(workLeft(9, -100, 3)).toBe(3);
    expect(workLeft(-100, 0, 3)).toBe(3);
    expect(workLeft(CPU_TARGET, 0, 3)).toBe(0.5);
    expect(workLeft(CPU_TARGET - 3, 0, 3)).toBe(3);
    expect(workLeft(CPU_TARGET - 2, 0, 3)).toBeCloseTo(2, 12);
  });

  it('workLeft: softwarový základ přesně na 25 ms už dává plný max, těsně pod ním minimum', () => {
    expect(workLeft(25, 1000, 3)).toBe(3);
    expect(workLeft(24.999, 0, 3)).toBe(0.5);
    expect(workLeft(24, 0, 2)).toBe(0.5);
    expect(workLeft(24, 0, 5)).toBe(0.5);
  });

  it('heavyStepOk: hranice 25 ms a přesné využití cíle 13,5 ms', () => {
    expect(heavyStepOk(25, 1e6, 0)).toBe(true);
    expect(heavyStepOk(24.999, 1e6, 0)).toBe(false);
    expect(heavyStepOk(10.5, 0, 0)).toBe(true);
    expect(heavyStepOk(10.501, 0, 0)).toBe(false);
    expect(heavyStepOk(-100, 0, 0)).toBe(true);
  });

  it('heavyStepOk: čekání těsně pod limitem ještě nepustí, přesně 120 ms a výš ano, záporné čekání ne', () => {
    expect(heavyStepOk(10.5, 2, 119.999)).toBe(false);
    expect(heavyStepOk(10.5, 2, 120)).toBe(true);
    expect(heavyStepOk(24.999, 1e6, 120)).toBe(true);
    expect(heavyStepOk(10.5, 2, 60_000)).toBe(true);
    expect(heavyStepOk(10.5, 2, -100)).toBe(false);
    expect(heavyStepOk(10.5, 2, Number.NaN)).toBe(false);
  });

  it('buildBudget: nulová a záporná perioda se chovají jako rychlý snímek', () => {
    expect(buildBudget(6, 0, 3, 0)).toBe(3);
    expect(buildBudget(13, 2, 3, 0)).toBe(0.5);
    expect(buildBudget(13, 2, 3, -50)).toBe(0.5);
    expect(buildBudget(9, 0, 3, 99.999)).toBe(3);
  });

  it('buildBudget: od 100 ms bere desetinu periody, ale nikdy méně než max', () => {
    expect(buildBudget(9, 0, 3, 100)).toBe(10);
    expect(buildBudget(13, 2, 3, 100)).toBe(10);
    expect(buildBudget(9, 0, 20, 120)).toBe(20);
    expect(buildBudget(9, 0, 3, 120)).toBe(12);
  });

  it('nextBaseCpu: záporný nebo nulový CPU vstup se ignoruje a průměr jen klesá', () => {
    expect(nextBaseCpu(10, 0, 0)).toBeCloseTo(9, 12);
    expect(nextBaseCpu(10, 2, 5)).toBeCloseTo(9, 12);
    expect(nextBaseCpu(10, -5, 0)).toBeCloseTo(9, 12);
    expect(nextBaseCpu(10, 0, 10)).toBeCloseTo(9, 12);
  });

  it('nextBaseCpu: jeden obří snímek po uspání karty se během stovek snímků vstřebá zpět k běžnému základu', () => {
    let b = nextBaseCpu(6, 30_000, 0);
    expect(b).toBeCloseTo(3005.4, 6);
    for (let i = 0; i < 100; i++) b = nextBaseCpu(b, 10, 0);
    expect(b).toBeGreaterThan(9);
    expect(b).toBeLessThan(11);
  });
});

describe('runBudgetedSteps', () => {
  function prepare(cap: number) {
    let time = 0, walkers = 0, cars = 0;
    const callbacks: number[] = [], order: string[] = [];
    while (walkers < 5 || cars < 3) {
      const start = time;
      runBudgetedSteps(() => {
        if (walkers < 5) { order.push('chodec ' + ++walkers); time += 1; }
        if (cars < 3) { order.push('auto ' + ++cars); time += 1; }
        return walkers === 5 && cars === 3;
      }, start, cap, () => time);
      callbacks.push(time - start);
    }
    return {callbacks, order};
  }
  it('zachová pořadí a skončí po dokončení ve stejném stavu jako po jednom kroku', () => {
    const single = prepare(0), batched = prepare(4);
    expect(batched.order).toEqual(single.order);
    expect(batched.callbacks).toEqual([4, 3, 1]);
    expect(single.callbacks).toEqual([2, 2, 2, 1, 1]);
  });
  it('počítá spotřebovaný čas snímku a provede první krok i bez rezervy', () => {
    let time = 7, calls = 0;
    runBudgetedSteps(() => { calls++; time += 2; return false; }, 0, 8, () => time);
    expect(calls).toBe(1);
    expect(time).toBe(9);
  });
  it('omezí počet pokusů i při zastavené časomíře', () => {
    let calls = 0;
    runBudgetedSteps(() => { calls++; return false; }, 0, 8, () => 0);
    expect(calls).toBe(8);
  });
});
