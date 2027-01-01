import { describe, expect, it, vi } from 'vitest';
import { LandmarkQueue, type LandmarkStep, type PendingLandmark } from '../../src/world/landmarkQueue';

function setup() {
  const built: number[] = [], loaded = new Set<number>([1, 2, 3]);
  const world = { isAreaLoaded: (x: number) => loaded.has(x) };
  const pending: PendingLandmark<typeof world>[] = [1, 2, 3, 4].map((x) => ({ x, z: 0, run: () => built.push(x) }));
  return { built, loaded, world, pending, queue: new LandmarkQueue(pending) };
}

describe('fronta stavby památek', () => {
  it('vezme jen památky s načteným okolím a staví je po jedné v pořadí od konce seznamu', () => {
    const { built, world, pending, queue } = setup();
    let time = 0;
    queue.collect(world);
    expect(pending.map((p) => p.x)).toEqual([4]);
    queue.run(4, () => (time += 10));
    expect(built).toEqual([3]);
    queue.run(4, () => (time += 10));
    expect(built).toEqual([3, 2]);
    expect(queue.size).toBe(1);
  });

  it('při neomezeném rozpočtu postaví vše', () => {
    const { built, world, queue } = setup();
    queue.collect(world);
    queue.run(Infinity);
    expect(built).toEqual([3, 2, 1]);
  });

  it('památku s uvolněným okolím vrátí mezi čekající', () => {
    const { built, loaded, world, pending, queue } = setup();
    queue.collect(world);
    loaded.delete(3);
    queue.run(Infinity);
    expect(built).toEqual([2, 1]);
    expect(pending.map((p) => p.x)).toEqual([4, 3]);
  });

  it('před přesunem postaví jen zařazené kolem cíle', () => {
    const { built, world, queue } = setup();
    queue.collect(world);
    queue.runNear(1, 0, 1);
    expect(built).toEqual([2, 1]);
    expect(queue.size).toBe(1);
  });
});

describe('stavba na dva kroky', () => {
  function setup() {
    const tile = { a: 1 };
    const world = { loaded: true, tiles: [tile] as object[], isAreaLoaded: () => world.loaded, tilesNear: () => [...world.tiles] };
    const log: string[] = [], drop = vi.fn(), finish: Record<string, () => void> = {};
    const two = (name: string, x = 0) => ({ x, z: 0, run: (_: typeof world, later: (s: { finish(): void; drop(): void }) => void) => {
      log.push(`modely ${name}`);
      finish[name] ??= () => log.push(`scéna ${name}`);
      later({ finish: () => { finish[name](); }, drop });
    } });
    const pending: PendingLandmark<typeof world>[] = [two('B', 10), two('A')];
    const queue = new LandmarkQueue(pending);
    queue.collect(world);
    return { world, queue, pending, log, drop, finish };
  }
  /** každé volání hodin = 10 ms, takže rozpočet 4 ms stačí na jeden krok */
  const clock = () => { let t = 0; return () => (t += 10); };

  it('krok na snímek a nejvýš jedna rozpracovaná památka', () => {
    const { queue, log } = setup();
    for (let i = 0; i < 4; i++) queue.run(4, clock());
    expect(log).toEqual(['modely A', 'scéna A', 'modely B', 'scéna B']);
    expect(queue.size).toBe(0);
  });

  it('druhý krok počká na další volání, i když v rozpočtu zbylo', () => {
    const { queue, log } = setup();
    queue.run(4, () => 0);
    expect(log).toEqual(['modely A']);
    queue.run(4, () => 0);
    expect(log).toEqual(['modely A', 'scéna A', 'modely B']);
  });

  it('přesun a start dokončí rozpracovanou a blízké celé, nic dvakrát', () => {
    const { queue, log } = setup();
    queue.run(4, clock());
    queue.runNear(0, 0, 300);
    queue.runNear(0, 0, 300);
    queue.run(Infinity);
    expect(log).toEqual(['modely A', 'scéna A', 'modely B', 'scéna B']);
    const start = setup();
    start.queue.run(Infinity);
    expect(start.log).toEqual(['modely A', 'scéna A', 'modely B', 'scéna B']);
    expect(start.queue.size).toBe(0);
  });

  it('zahozený první krok se uvolní a postaví znovu', () => {
    const { queue, log, drop } = setup();
    queue.run(4, clock());
    queue.drop();
    queue.drop();
    expect(drop).toHaveBeenCalledTimes(1);
    expect(queue.size).toBe(2);
    queue.run(Infinity);
    expect(log).toEqual(['modely A', 'modely A', 'scéna A', 'modely B', 'scéna B']);
  });

  it('po výměně dlaždice se modely uvolní a stavba začne znovu', () => {
    const { world, queue, log, drop } = setup();
    queue.run(4, clock());
    world.tiles = [{ a: 2 }];
    queue.run(4, clock());
    expect(drop).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['modely A']);
    queue.run(Infinity);
    expect(log).toEqual(['modely A', 'modely A', 'scéna A', 'modely B', 'scéna B']);
  });

  it('po uvolnění okolí se modely uvolní a památka čeká', () => {
    const { world, queue, pending, log, drop } = setup();
    queue.run(4, clock());
    world.loaded = false;
    queue.run(Infinity);
    expect(drop).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['modely A']);
    expect(pending).toHaveLength(2);
    expect(queue.size).toBe(0);
  });

  it('chyba druhého kroku modely uvolní a frontu nezasekne', () => {
    const { queue, log, drop, finish } = setup();
    queue.run(4, clock());
    finish.A = () => { throw new Error('dávky'); };
    expect(() => queue.run(4, clock())).toThrow('dávky');
    expect(drop).toHaveBeenCalledTimes(1);
    queue.run(Infinity);
    expect(log).toEqual(['modely A', 'modely B', 'scéna B']);
    expect(queue.size).toBe(0);
  });
});

describe('řetěz kroků', () => {
  function setup(steps = 4) {
    const world = { loaded: true, tiles: [{}] as object[], isAreaLoaded: () => world.loaded, tilesNear: () => [...world.tiles] };
    const log: string[] = [], drop = vi.fn();
    let fail = 0;
    const step = (i: number): LandmarkStep => ({ drop, finish: () => {
      if (i === fail) throw new Error('krok');
      log.push(`${i}`);
      if (i < steps) return step(i + 1);
    } });
    const pending: PendingLandmark<typeof world>[] = [{ x: 0, z: 0, run: (_, later) => { log.push('1'); later(step(2)); } }];
    const queue = new LandmarkQueue(pending);
    queue.collect(world);
    return { world, queue, pending, log, drop, failAt: (i: number) => { fail = i; } };
  }
  const all = ['1', '2', '3', '4'];

  it('jeden krok na volání, i když rozpočet zbývá', () => {
    const { queue, log } = setup();
    for (let i = 1; i <= 4; i++) {
      expect(queue.size).toBe(1);
      queue.run(4, () => 0);
      expect(log).toEqual(all.slice(0, i));
    }
    expect(queue.size).toBe(0);
  });

  it.each([0, 1, 2, 3])('přesun i start po %i krocích dokončí zbytek hned a jen jednou', (done) => {
    for (const end of ['near', 'all'] as const) {
      const { queue, log, drop } = setup();
      for (let i = 0; i < done; i++) queue.run(0);
      if (end === 'near') queue.runNear(0, 0, 300);
      else queue.run(Infinity);
      expect(log).toEqual(all);
      expect(queue.size).toBe(0);
      expect(drop).not.toHaveBeenCalled();
    }
  });

  it.each([1, 2, 3])('zahození po %i krocích uvolní rozpracované a začne od začátku', (done) => {
    const { queue, log, drop } = setup();
    for (let i = 0; i < done; i++) queue.run(0);
    queue.drop();
    queue.drop();
    expect(drop).toHaveBeenCalledTimes(1);
    log.length = 0;
    queue.run(Infinity);
    expect(log).toEqual(all);
  });

  it.each([1, 2, 3])('výměna dlaždice po %i krocích začne od začátku, uvolnění okolí vrátí mezi čekající', (done) => {
    const swap = setup();
    for (let i = 0; i < done; i++) swap.queue.run(0);
    swap.world.tiles = [{}];
    swap.queue.run(0);
    expect(swap.drop).toHaveBeenCalledTimes(1);
    swap.log.length = 0;
    swap.queue.run(Infinity);
    expect(swap.log).toEqual(all);
    const gone = setup();
    for (let i = 0; i < done; i++) gone.queue.run(0);
    gone.world.loaded = false;
    gone.queue.run(Infinity);
    expect(gone.drop).toHaveBeenCalledTimes(1);
    expect(gone.pending).toHaveLength(1);
    expect(gone.queue.size).toBe(0);
  });

  it.each([2, 3, 4])('pád kroku %i uvolní rozpracované a frontu nezasekne', (failing) => {
    for (const end of ['step', 'whole'] as const) {
      const { queue, drop, failAt } = setup();
      failAt(failing);
      expect(() => { if (end === 'whole') queue.runNear(0, 0, 300); else for (let i = 0; i < 4; i++) queue.run(0); }).toThrow('krok');
      expect(drop).toHaveBeenCalledTimes(1);
      expect(queue.size).toBe(0);
    }
  });
});

describe('poloměr dlaždic památky', () => {
  it('čeká, staví i po druhém kroku hlídá jen svůj okruh', () => {
    const asked: number[] = [];
    const tile = {};
    const world = {
      isAreaLoaded: (_x: number, _z: number, r: number) => { asked.push(r); return r <= 110; },
      tilesNear: (_x: number, _z: number, r: number) => { asked.push(r); return [tile]; },
    };
    const finish = vi.fn(), drop = vi.fn();
    const pending: PendingLandmark<typeof world>[] = [
      { x: 0, z: 0, radius: 106, run: (_, later) => later({ finish, drop }) },
      { x: 5, z: 0, run: vi.fn() },
    ];
    const queue = new LandmarkQueue(pending);
    queue.collect(world);
    expect(pending.map((p) => p.x)).toEqual([5]);
    asked.length = 0;
    queue.run(0);
    queue.run(0);
    expect(finish).toHaveBeenCalled();
    expect(new Set(asked)).toEqual(new Set([106]));
  });

  it('na čekající památky se ptá jen do daného dosahu', () => {
    const pending: PendingLandmark<unknown>[] = [
      { x: 100, z: 0, radius: 60, run: vi.fn() },
      { x: 150, z: 0, run: vi.fn() },
      { x: 151, z: 0, run: vi.fn() },
    ];
    expect(new LandmarkQueue(pending as never).waiting(0, 0, 150)).toEqual([{ x: 100, z: 0, radius: 60 }, { x: 150, z: 0, radius: 220 }]);
  });
});
