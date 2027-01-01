import { describe, expect, it } from 'vitest';
import { advance, AIR, bounce, createBird, dragForce, GRAVITY, stallSpeed, step, terminalSpeed, type BirdControl, type BirdState, type Vec } from '../../src/birds/flight';
import { BIRDS, type BirdSpec } from '../../src/birds/species';

const calm: Vec = { x: 0, y: 0, z: 0 };
const hold = (c: Partial<BirdControl> = {}): BirdControl => ({ pitch: 0, turn: 0, flap: 0, fold: 0, hover: false, ...c });
const run = (s: BirdSpec, b: BirdState, c: BirdControl, seconds: number, wind = calm, each?: () => void) => {
  for (let i = 0; i < seconds * 120; i++) { step(s, b, c, wind); each?.(); }
};
const ground = (b: BirdState) => Math.hypot(b.vel.x, b.vel.z);
const all = Object.values(BIRDS);

describe.each(all)('let: $id', (s) => {
  it('klouže ustáleně: rychlost i opadání drží a odpovídají silám', () => {
    const b = createBird(s, { x: 0, y: 1000, z: 0 });
    run(s, b, hold(), 40);
    const v = b.airspeed, y = b.pos.y;
    run(s, b, hold(), 5);
    expect(Math.abs(b.airspeed - v)).toBeLessThan(0.1);
    expect(v).toBeGreaterThan(s.trim * 0.85);
    expect(v).toBeLessThan(s.trim * 1.15);
    const sink = (y - b.pos.y) / 5, weight = s.mass * GRAVITY;
    expect(sink / b.airspeed).toBeCloseTo(dragForce(s, 0.5 * AIR * v * v, weight, 0) / weight, 2);
    expect(b.g).toBeCloseTo(1, 1);
    expect(b.stalled).toBe(false);
  });

  it('pod pádovou rychlostí se neudrží, nad ní ano', () => {
    const slow = createBird(s, { x: 0, y: 1000, z: 0 }, 0, stallSpeed(s) * 0.6);
    step(s, slow, hold({ pitch: 1 }));
    expect(slow.stalled).toBe(true);
    expect(slow.g).toBeLessThan(0.45);
    run(s, slow, hold(), 8);
    expect(slow.stalled).toBe(false);
    expect(slow.airspeed).toBeGreaterThan(stallSpeed(s));
    expect(stallSpeed(s)).toBeGreaterThan(3);
    expect(stallSpeed(s)).toBeLessThan(9);
  });

  it('střemhlav se složenými křídly míří k mezní rychlosti a nepřekročí ji', () => {
    const b = createBird(s, { x: 0, y: 5000, z: 0 });
    let top = 0;
    run(s, b, hold({ pitch: -1, fold: 1 }), 30, calm, () => { top = Math.max(top, b.airspeed); });
    expect(top).toBeLessThanOrEqual(terminalSpeed(s) * 1.01);
    expect(top).toBeGreaterThan(terminalSpeed(s) * 0.95);
  });

  it('vybere střemhlavý let v mezi přetížení', () => {
    const b = createBird(s, { x: 0, y: 5000, z: 0 });
    run(s, b, hold({ pitch: -1, fold: 1 }), 12);
    let most = 0;
    run(s, b, hold(), 8, calm, () => { most = Math.max(most, b.g); });
    expect(most).toBeGreaterThan(2);
    expect(most).toBeLessThanOrEqual(s.gMax + 1e-6);
    expect(b.vel.y).toBeGreaterThan(-6);
    expect(Math.hypot(b.vel.x, b.vel.z)).toBeGreaterThan(5);
  });

  it('při 30, 60 i 120 FPS dá stejný výsledek', () => {
    const at = (fps: number) => {
      const b = createBird(s, { x: 0, y: 200, z: 0 });
      for (let i = 0; i < 10 * fps; i++) advance(s, b, hold({ turn: 0.6, flap: 0.5 }), { x: 3, y: 0, z: 1 }, 1 / fps);
      return b.pos;
    };
    const ref = at(120);
    for (const fps of [30, 60]) { const p = at(fps); for (const k of ['x', 'y', 'z'] as const) expect(p[k]).toBeCloseTo(ref[k], 6); }
  });

  it('v náklonu zatáčí a máváním drží výšku', () => {
    const b = createBird(s, { x: 0, y: 200, z: 0 });
    run(s, b, hold({ turn: 1, flap: 1 }), 3);
    expect(b.bank).toBeCloseTo(s.bank, 2);
    const heading = Math.atan2(b.vel.x, b.vel.z);
    run(s, b, hold({ turn: 1, flap: 1 }), 0.3);
    // při pohledu po směru letu (+z) je vpravo −x
    expect(Math.sin(Math.atan2(b.vel.x, b.vel.z) - heading)).toBeLessThan(-0.05);
    const straight = createBird(s, { x: 0, y: 200, z: 0 });
    run(s, straight, hold({ flap: 1 }), 20);
    expect(straight.pos.y).toBeGreaterThan(198);
    expect(straight.airspeed).toBeGreaterThan(s.trim);
    expect(straight.stamina).toBeGreaterThan(0.85);
  });
});

it('rychlosti mávavého letu sedí k druhům: sokol nejrychlejší', () => {
  const top = (s: BirdSpec) => { const b = createBird(s, { x: 0, y: 200, z: 0 }); run(s, b, hold({ flap: 1, fold: 0.3 }), 40); return b.airspeed; };
  const [p, sw, k] = [top(BIRDS.peregrine), top(BIRDS.swift), top(BIRDS.kestrel)];
  expect(p).toBeGreaterThan(22); expect(p).toBeLessThan(42);
  expect(sw).toBeGreaterThan(17); expect(sw).toBeLessThan(31.1);
  expect(k).toBeGreaterThan(13); expect(k).toBeLessThan(22);
  expect(terminalSpeed(BIRDS.peregrine)).toBeGreaterThan(89);
});

describe('třepotání poštolky', () => {
  const s = BIRDS.kestrel;
  const settle = (wind: number) => {
    const b = createBird(s, { x: 0, y: 30, z: 0 });
    const w = { x: 0, y: 0, z: -wind }; // fouká proti směru letu
    run(s, b, hold({ hover: true }), 10, w);
    const at = { ...b.pos };
    run(s, b, hold({ hover: true }), 5, w);
    return { b, drift: Math.hypot(b.pos.x - at.x, b.pos.y - at.y, b.pos.z - at.z) };
  };
  it('proti větru stojí na místě s menším úsilím než za bezvětří', () => {
    const windy = settle(8.7), still = settle(0);
    expect(windy.drift).toBeLessThan(0.5);
    expect(still.drift).toBeLessThan(0.5);
    expect(ground(windy.b)).toBeLessThan(0.1);
    expect(windy.b.airspeed).toBeCloseTo(8.7, 1);
    expect(windy.b.effort).toBeLessThan(still.b.effort * 0.6);
  });
  it('se složenými křídly nevisí: třepotání křídla rozevře', () => {
    const b = createBird(s, { x: 0, y: 100, z: 0 }, 0, 0);
    b.fold = 1;
    run(s, b, hold({ hover: true, fold: 1 }), 5);
    expect(b.fold).toBe(0);
  });
  it('dokud se křídla teprve rozevírají, plný tah nemá', () => {
    const b = createBird(s, { x: 0, y: 100, z: 0 }, 0, 0);
    b.fold = 1;
    step(s, b, hold({ hover: true, fold: 1 }), { x: 0, y: 0, z: 0 });
    expect(b.vel.y).toBeLessThan(-0.05);
  });
  it('sokol se třepotat neumí', () => {
    const b = createBird(BIRDS.peregrine, { x: 0, y: 100, z: 0 });
    run(BIRDS.peregrine, b, hold({ hover: true }), 5);
    expect(ground(b)).toBeGreaterThan(5);
  });
});

it('náraz odrazí a zpomalí, od plochy letící nic', () => {
  const b = createBird(BIRDS.swift, { x: 0, y: 10, z: 0 }, 0, 20);
  bounce(b, { x: 0, y: 0, z: -1 });
  expect(b.vel.z).toBeCloseTo(-4, 6);
  bounce(b, { x: 0, y: 0, z: -1 });
  expect(b.vel.z).toBeCloseTo(-4, 6);
});
