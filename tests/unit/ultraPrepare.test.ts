import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../src/core/util';
import { Nearest } from '../../src/people/ultra/ultraNearest';
import { atOnce, nextOrder, paced } from '../../src/people/ultra/ultraPace';

describe('nejbližší body přes mřížku', () => {
  const r = mulberry32(7), raw = Array.from({ length: 900 }, () => [r() * 0.3 - 0.15, r() * 0.3 + 1.4, r() * 0.3 - 0.15]);
  // švy textury mají vrcholy dvakrát na stejném místě
  const points = [...raw, ...raw.slice(0, 200)], p = { count: points.length, getX: (i: number) => points[i][0], getY: (i: number) => points[i][1], getZ: (i: number) => points[i][2] };
  const brute = (q: number[], n: number) => points.map((v, i) => [(v[0] - q[0]) ** 2 + (v[1] - q[1]) ** 2 + (v[2] - q[2]) ** 2, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, n);
  it('vrátí totéž co projití všech bodů, i u zdvojených vrcholů a mimo síť', () => {
    const grid = new Nearest(p, points.keys());
    for (let k = 0; k < 400; k++) {
      const q = k < 200 ? points[k] : [r() * 0.6 - 0.3, r() * 0.6 + 1.2, r() * 0.6 - 0.3];
      expect(grid.find(q[0], q[1], q[2], 6)).toBe(true);
      expect(Array.from({ length: grid.count }, (_, i) => [grid.square[i], grid.index[i]])).toEqual(brute(q, 6));
    }
  });
  it('dál než povolená vzdálenost nic nenajde, kratší seznam vrátí celý', () => {
    const grid = new Nearest(p, [3, 5]);
    expect(grid.find(0, 5, 0, 3, 0.05)).toBe(false);
    expect(grid.find(...points[3] as [number, number, number], 3)).toBe(true);
    expect(grid.count).toBe(2);
    expect(grid.index[0]).toBe(3);
  });
});

describe('příprava postav po kouskách', () => {
  const work = function* (name: string, log: string[], steps: number): Generator<void, string> { for (let i = 0; i < steps; i++) { log.push(name); const t = performance.now(); while (performance.now() - t < 1.2); yield; } return name; };
  it('kdo začal dřív, dokončí se dřív', async () => {
    const log: string[] = [], a = nextOrder(), b = nextOrder();
    const second = paced(work('b', log, 5), b), first = paced(work('a', log, 5), a);
    expect(await Promise.all([first, second])).toEqual(['a', 'b']);
    expect(log.lastIndexOf('a')).toBeLessThan(log.indexOf('b'));
  });
  it('mezi kousky pustí ke slovu snímek', async () => {
    let frames = 0;
    const timer = setInterval(() => frames++, 1);
    await paced(work('a', [], 30));
    clearInterval(timer);
    expect(frames).toBeGreaterThan(5);
  });
  it('co mezitím dopočítal někdo jiný, nepočítá znovu', async () => {
    const log: string[] = [];
    expect(await paced(work('a', log, 5), 0, () => true)).toBeUndefined();
    expect(log).toEqual([]);
    expect(atOnce(work('c', log, 3))).toBe('c');
  });
});

describe('výpadek výsledku kroku při přípravě Ultra', () => {
  it('po chybějícím výsledku yield dokončí postavu bez opakování práce', async () => {
    const log: string[] = [];
    function* prepare() {
      log.push('tělo'); yield;
      log.push('vlasy'); yield;
      return 'postava';
    }
    const steps = prepare(), next = steps.next.bind(steps);
    let first = true;
    steps.next = () => {
      const result = next();
      if (first) { first = false; return undefined as never; }
      return result;
    };
    expect(await paced(steps)).toBe('postava');
    expect(log).toEqual(['tělo', 'vlasy']);
  });

  it('nezamění ztracenou návratovou hodnotu za úspěšnou přípravu', async () => {
    const steps = (function* () { return 'tělo'; })(), next = steps.next.bind(steps);
    steps.next = () => { steps.next = next; next(); return undefined as never; };
    await expect(paced(steps)).rejects.toThrow('Ultra');
  });

  it('opakovaný výpadek oznámí a nezablokuje další postavy', async () => {
    const broken = (function* () { yield; })();
    let calls = 0;
    broken.next = () => { calls++; return undefined as never; };
    await expect(paced(broken)).rejects.toThrow('Ultra');
    expect(calls).toBe(2);
    expect(await paced((function* () { return 7; })())).toBe(7);
  });
});
