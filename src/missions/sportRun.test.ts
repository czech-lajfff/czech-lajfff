import { describe, expect, it } from 'vitest';
import { cancelSportRun, finishSportScoreRun, gateCrossing, sampleSportRun, sportLanding, sportTrick, startSportRun, startSportScoreRun, type SportGate, type SportRoute } from './sportRun';

const position = (x: number, y = 2, z = 0) => ({ x, y, z });
const gate = (x: number): SportGate => ({ a: { x, z: 2 }, b: { x, z: -2 }, minY: 1, maxY: 3 });
const route: SportRoute = { id: 'test', discipline: 'run', gates: [gate(2), gate(4), gate(6)], maxStep: 10 };
const start = () => startSportRun(route, position(0));
const result = (seconds: number, score = 0) => ({ state: 'done', result: { routeId: 'test', discipline: 'run', seconds, score } });

describe('sportovní průběh', () => {
  it('svislá brána: krajní bod a dolní mez výšky se počítají i při dojezdu přesně na bránu', () => {
    const vertical = gate(2);
    const onGate = position(2, 1, 2);
    expect(gateCrossing(position(0, 1, 2), onGate, vertical)).toBe(1);
    expect(gateCrossing(onGate, position(3, 1, 2), vertical)).toBeNull();
    expect(gateCrossing(onGate, onGate, vertical)).toBeNull();
    expect(gateCrossing(position(2, 0), position(2, 4), vertical)).toBeNull();
    const stopped = sampleSportRun(start(), position(0), 0.1);
    expect(stopped).toMatchObject({ state: 'active', nextGate: 0, seconds: 0.1 });
  });

  it('brána šikmo v půdorysu: bod průjezdu musí ležet na úsečce a ve výškovém rozsahu', () => {
    const diagonal: SportGate = { a: { x: 1, z: 3 }, b: { x: 3, z: 1 }, minY: 1, maxY: 3 };
    expect(gateCrossing(position(0, 4, 2), position(4, 2, 2), diagonal)).toBe(0.5);
    expect(gateCrossing(position(4, 2, 2), position(0, 4, 2), diagonal)).toBeNull();
    expect(gateCrossing(position(0, 4, 2), position(4, 3, 2), diagonal)).toBeNull();
    expect(gateCrossing(position(-1, 2, 4), position(1, 2, 4), diagonal)).toBeNull();
  });

  it('protne tři brány mezi vzorky a čas zastaví u poslední, ne za ní', () => {
    const run = sampleSportRun(start(), position(0), 1);
    expect(sampleSportRun(run, position(8), 0.4)).toEqual(result(1.3));
  });

  it('stejný pohyb rozdělený na více kroků má stejný výsledek, včetně dojezdu na bránu', () => {
    let run = start();
    for (const x of [2, 4, 6, 8]) run = sampleSportRun(run, position(x), 0.25);
    expect(run).toEqual(result(0.75));
  });

  it('neprojde opačným směrem ani mimo konce úsečky', () => {
    expect(sampleSportRun(startSportRun(route, position(3)), position(1), 0.1)).toMatchObject({ nextGate: 0 });
    expect(sampleSportRun(startSportRun(route, position(0, 2, 3)), position(8, 2, 3), 0.1)).toMatchObject({ nextGate: 0 });
  });

  it('počítá interpolovanou výšku v průsečíku, nikoli výšku koncového vzorku', () => {
    expect(sampleSportRun(startSportRun(route, position(0, 6)), position(8), 0.1)).toMatchObject({ nextGate: 0 });
    expect(sampleSportRun(startSportRun(route, position(0, 0)), position(4, 4), 0.1)).toMatchObject({ nextGate: 1 });
  });

  it('neuzná bránu překonanou před jejím předchůdcem', () => {
    const run = startSportRun({ ...route, gates: [gate(6), gate(2)] }, position(0));
    expect(sampleSportRun(run, position(8), 0.1)).toMatchObject({ state: 'active', nextGate: 1 });
  });

  it('teleport přes práh i krátký výslovně označený teleport přeruší pokus bez výsledku', () => {
    for (const [pos, flag] of [[position(20), false], [position(8), true], [position(0, 50), false]] as const) {
      const stopped = sampleSportRun(start(), pos, 0.1, flag);
      expect(stopped).toEqual({ state: 'failed', reason: 'teleport' });
      expect(sampleSportRun(stopped, position(8), 0.1)).toBe(stopped);
    }
    expect(cancelSportRun(start())).toEqual({ state: 'failed', reason: 'cancelled' });
  });

  it('opakovaný trik přidá body, jen změna triku zvýší násobič; dopad připíše jednou', () => {
    let run = start();
    for (const trick of ['a', 'a', 'b', 'a']) run = sportTrick(run, trick, 10);
    expect(run).toMatchObject({ score: 0, combo: { points: 40, multiplier: 3 } });
    run = sportLanding(run, true);
    expect(sportLanding(run, true)).toBe(run);
    expect(sampleSportRun(run, position(8), 1)).toEqual(result(0.75, 120));
  });

  it('pád i cíl zruší otevřené kombo, nemění již připsané body', () => {
    const banked = sportLanding(sportTrick(start(), 'a', 25), true);
    const open = sportTrick(banked, 'b', 500);
    const afterFall = sportLanding(open, false);
    expect(afterFall).toMatchObject({ score: 25, combo: null });
    expect(sampleSportRun(sportLanding(afterFall, true), position(8), 1)).toEqual(result(0.75, 25));
    expect(sampleSportRun(open, position(8), 1)).toEqual(result(0.75, 25));
    expect(cancelSportRun(open)).toEqual({ state: 'failed', reason: 'cancelled' });
  });

  it('stejné události komba dávají stejné skóre při různém dělení simulačního kroku', () => {
    const replay = (steps: number) => {
      let run = sportTrick(start(), 'a', 10);
      for (let i = 1; i <= steps; i++) run = sampleSportRun(run, position(4 * i / steps), 0.5 / steps);
      run = sportLanding(sportTrick(run, 'b', 15), true);
      for (let i = 1; i <= steps; i++) run = sampleSportRun(run, position(4 + 4 * i / steps), 0.5 / steps);
      return run;
    };
    expect(replay(1)).toEqual(result(0.75, 50));
    expect(replay(8)).toEqual(result(0.75, 50));
  });

  it('skórovací zápas běží bez brány, uloží body do disciplíny a neplete se do časovek', () => {
    let run = startSportScoreRun('basketball-433244966', 'basketball_1v1', position(0));
    run = sampleSportRun(run, position(5, 2, 1), 0.5);
    expect(run).toMatchObject({ state: 'active', scoreOnly: true, seconds: 0.5 });
    run = sportLanding(sportTrick(run, 'basketball-shot', 2), true);
    const done = finishSportScoreRun(run);
    expect(done).toEqual({ state: 'done', result: {
      routeId: 'basketball-433244966', discipline: 'basketball_1v1', seconds: 0.5, score: 2, recordTime: false,
    } });
    expect(finishSportScoreRun(done)).toBe(done);
    expect(cancelSportRun(run)).toEqual({ state: 'failed', reason: 'cancelled' });
  });

  it('mezičasy se ukládají v místě průjezdu a cíl zastaví čas uvnitř kroku', () => {
    const timed: SportRoute = {
      ...route, distanceMeters: 8, splitMeters: [4],
      gates: [gate(2), { ...gate(4), splitMeters: 4 }, gate(6)],
    };
    let run = startSportRun(timed, position(0));
    run = sampleSportRun(run, position(8), 1);
    expect(run).toEqual({ state: 'done', result: {
      routeId: 'test', discipline: 'run', seconds: 0.75, score: 0,
      splits: [{ distanceMeters: 4, seconds: 0.5 }],
    } });
  });

  it('variabilní trasa přijímá maratonské mezičasy, ale odmítá neřazená data', () => {
    const splits = Array.from({ length: 42 }, (_, i) => (i + 1) * 1000);
    expect(startSportRun({ ...route, distanceMeters: 42_195, splitMeters: splits }, position(0)).state).toBe('active');
    expect(() => startSportRun({ ...route, distanceMeters: 42_195, splitMeters: [2000, 1000] }, position(0))).toThrow(RangeError);
  });
});
