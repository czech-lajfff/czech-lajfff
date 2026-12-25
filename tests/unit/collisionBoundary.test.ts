import { describe, expect, it } from 'vitest';
import { Collision, type Seg } from '../../src/world/Collision';
import { buildRoofIndex, roofGrid } from '../../src/world/roofIndex';

const bbox = { minX: -500, minZ: -500, maxX: 500, maxZ: 500 };
const grid = roofGrid(bbox);
const ring = (x0: number, z0: number, x1: number, z1: number) => new Float32Array([x0, z0, x1, z0, x1, z1, x0, z1]);
const house = (id: number, p: Float32Array, top = 5, extra: Record<string, unknown> = {}) =>
  ({ rec: { id, p, h: top, minH: 0 }, base: 0, top, ...extra }) as never;

interface Water { pool: (x: number, z: number) => number; levels: number[]; levelAt: (x: number, z: number, pool: number) => number }
const dry: Water = { pool: () => 0, levels: [0], levelAt: () => 0 };

function world(water: Water = dry, heightAt: (x: number, z: number) => number = () => 0) {
  const terrain = { bbox, heightAt, water };
  const bridges = { walls: [], deckAt: (_x: number, _z: number) => null as number | null };
  return { collision: new Collision(terrain as never, bridges as never), terrain, bridges };
}

describe('kolize na hranicích dlaždic a mřížky 16 m', () => {
  it('groundAt najde patro i střechu přesně na hraně buňky 16 m a dlaždice 500 m', () => {
    const { collision } = world();
    // Stěna dlaždic 1,0 a 2,0 i hrana buňky 16 m leží na x = 1000.
    expect((1000 - grid.minX) % grid.cell).toBe(0);
    collision.addTile('1,0', [house(1, ring(960, -20, 1040, 20), 5, { flatTop: true })]);
    collision.addTile('2,0', [house(2, ring(990, -10, 1060, 10), 8, { flatTop: true })]);
    expect(collision.groundAt(1000, 0, 20).y).toBe(8);
    collision.removeTile('2,0');
    expect(collision.groundAt(1000, 0, 20).y).toBe(5);
    collision.removeTile('1,0');
    expect(collision.groundAt(1000, 0, 20).y).toBe(0);

    // Šikmá střecha uložená v obou buňkách kolem hrany x = 8, s předaným i dopočteným indexem.
    const edge = grid.minX + Math.round((8 - grid.minX) / grid.cell) * grid.cell;
    const roof = new Float32Array([edge - 6, 7, -6, edge + 6, 7, -6, edge, 7, 6]);
    collision.addTile('roof', [], [], roof, buildRoofIndex(roof, grid));
    for (const dx of [-0.01, 0, 0.01]) expect(collision.groundAt(edge + dx, 0, 20).y).toBeCloseTo(7);
    expect(collision.groundAt(edge, 0, 0).y).toBe(0);
    collision.removeTile('roof');
    collision.addTile('roof', [], [], roof);
    expect(collision.groundAt(edge + 0.01, 0, 20).y).toBeCloseTo(7);
  });

  it('segment přes hranu dlaždice se uloží do obou stran a odebere jen se svou dlaždicí', () => {
    const { collision } = world();
    collision.addSegs('1,0', [{ ax: 980, az: 0, bx: 1020, bz: 0, base: 0, top: 4, id: 1 }]);
    collision.addSegs('2,0', [{ ax: 990, az: 2, bx: 1030, bz: 2, base: 0, top: 4, id: 2 }]);
    expect(collision.resolve(999, -0.1, 0.35, 0).hit).toBe(true);
    expect(collision.resolve(1001, -0.1, 0.35, 0).hit).toBe(true);
    expect(collision.resolve(1001, 1.9, 0.35, 0).hit).toBe(true);
    collision.removeTile('1,0');
    expect(collision.resolve(999, -0.1, 0.35, 0).hit).toBe(false);
    expect(collision.resolve(1001, -0.1, 0.35, 0).hit).toBe(false);
    expect(collision.resolve(1001, 1.9, 0.35, 0).hit).toBe(true);
    collision.removeTile('2,0');
    expect(collision.resolve(1001, 1.9, 0.35, 0).hit).toBe(false);
    expect(collision.segmentCount).toBe(0);
  });

  it('prázdná dlaždice po výpadku dat odstraní starou kolizi, patro, střechu i segmenty', () => {
    const { collision } = world(undefined, () => 2);
    const roof = new Float32Array([-10, 9, -10, 10, 9, -10, 0, 9, 10]);
    collision.addTile('tile', [house(1, ring(-10, -10, 10, 10), 5, { flatTop: true })], [], roof);
    expect(collision.groundAt(0, 0, 20)).toMatchObject({ y: 9, water: false });
    expect(collision.resolve(10.1, 0, 0.35, 2).hit).toBe(true);
    expect(collision.inside(0, 0, 2.5)).toBe(true);
    // Prázdná dlaždice (nouzová náhrada / místo bez dat) nesmí nechat v kolizi nic ze staré geometrie.
    collision.addTile('tile', []);
    expect(collision.groundAt(0, 0, 20)).toMatchObject({ y: 2, water: false });
    expect(collision.groundAt(0, 0, 20).level).toBe(2);
    expect(collision.buildingSurfaceAt(0, 0)).toBeUndefined();
    expect(collision.resolve(10.1, 0, 0.35, 2).hit).toBe(false);
    expect(collision.inside(0, 0, 2.5)).toBe(false);
    expect(collision.segmentCount).toBe(0);
  });
});

describe('hladina úseků řeky v Collision.groundAt', () => {
  it('vrací hladinu a dno podle úseku, most jen s výškovou nápovědou a patro po načtení', () => {
    const water: Water = {
      pool: (x) => (x < 0 ? 0 : x < 100 ? 1 : 2),
      levels: [0, 1.5, -4.5],
      levelAt: (_x, _z, pool) => pool === 1 ? 1.5 : pool === 2 ? -4.5 : 0,
    };
    const { collision, bridges } = world(water, (x) => x < 0 ? 10 : water.levels[water.pool(x, 0)] - 1);
    bridges.deckAt = (x) => x > 40 && x < 60 ? 4 : null;
    expect(collision.groundAt(-10, 0)).toEqual({ y: 10, water: false, bridge: false, level: 10 });
    expect(collision.groundAt(25, 0)).toEqual({ y: -1, water: true, bridge: false, level: 1.5 });
    expect(collision.groundAt(125, 0)).toEqual({ y: -7, water: true, bridge: false, level: -4.5 });
    expect(collision.groundAt(50, 0, 10)).toEqual({ y: 4, water: false, bridge: true, level: 4 });
    expect(collision.groundAt(50, 0, 0)).toEqual({ y: -1, water: true, bridge: false, level: 1.5 });

    collision.addTile('1,0', [house(1, ring(20, -10, 30, 10), 5, { flatTop: true })]);
    expect(collision.groundAt(25, 0, 100)).toEqual({ y: 5, water: false, bridge: false, level: 5 });
    collision.removeTile('1,0');
    expect(collision.groundAt(25, 0)).toEqual({ y: -1, water: true, bridge: false, level: 1.5 });
  });

  it('zem nad hladinou nebo mělko pod ní je i v masce vody pevný břeh, hlouběji je řeka', () => {
    const water: Water = { pool: () => 1, levels: [0, 1.5], levelAt: () => 1.5 };
    // 10 m nad hladinou, 30 cm pod ní (brodí se) a metr pod ní
    const { collision } = world(water, (x) => x < 0 ? 11.5 : x < 10 ? 1.2 : 0.5);
    expect(collision.groundAt(-5, 0)).toEqual({ y: 11.5, water: false, bridge: false, level: 11.5 });
    expect(collision.groundAt(5, 0)).toEqual({ y: 1.2, water: false, bridge: false, level: 1.2 });
    expect(collision.groundAt(15, 0)).toEqual({ y: -1, water: true, bridge: false, level: 1.5 });
    // plavidlo se řídí jen maskou, na mělčině neuvázne
    expect(collision.groundAt(5, 0, -Infinity)).toMatchObject({ water: true, level: 1.5 });
  });

  it('zaplavená souš mimo řeku použije hladinu záplavy a načtené patro zůstane suché', () => {
    const { collision } = world(undefined, () => 2);
    collision.floodAt = (x) => x > 0 ? { depth: 0.5, level: 2.5 } : null;
    expect(collision.groundAt(10, 0)).toEqual({ y: 2, water: true, bridge: false, level: 2.5 });
    collision.addTile('1,0', [house(1, ring(5, -10, 15, 10), 5, { flatTop: true })]);
    expect(collision.groundAt(10, 0, 100)).toEqual({ y: 5, water: false, bridge: false, level: 5 });
  });
});

describe('paprsek přes buňky mřížky 16 m', () => {
  it('najde zeď v buňce, kterou protne jen u rohu', () => {
    const { collision } = world();
    collision.addSegs('1,0', [{ ax: -25, az: -10, bx: -25, bz: -8.5, base: 0, top: 4, id: 1 }]);
    expect(collision.rayDistance(-16, -16, -32, -4, 2)).toBeCloseTo(11.25);
  });

  it('výšku stěny interpoluje mezi top a topB v obou paprscích', () => {
    const { collision } = world();
    // stěna podél osy x: top 1 → topB 5, v x = 5 je strop ve výšce 4
    collision.addSegs('ramp', [{ ax: -10, az: 0, bx: 10, bz: 0, base: 0, top: 1, topB: 5, id: 1 }]);
    expect(collision.rayDistance(5, -2, 5, 2, 3.9)).toBeCloseTo(2);
    expect(collision.rayDistance(5, -2, 5, 2, 4.1)).toBeCloseTo(4);
    expect(collision.rayDistance3d(5, 3.9, -2, 5, 3.9, 2)).toBeCloseTo(2);
    expect(collision.rayDistance3d(5, 4.1, -2, 5, 4.1, 2)).toBeNull();
    // opačný sklon: top 5 → topB 1, v x = 5 je strop ve výšce 2
    collision.addSegs('ramp', [{ ax: -10, az: 0, bx: 10, bz: 0, base: 0, top: 5, topB: 1, id: 1 }]);
    expect(collision.rayDistance(5, -2, 5, 2, 3)).toBeCloseTo(4);
    expect(collision.rayDistance3d(5, 3, -2, 5, 3, 2)).toBeNull();
  });

  it('nepřeteče, když paprsek skončí přesně v rohu mřížky a osy míří opačně', () => {
    const { collision } = world();
    expect(collision.rayDistance(8, 24, 16, 16, 2)).toBeCloseTo(Math.hypot(8, 8));
    collision.addSegs('wall', [{ ax: 11.5, az: 19.5, bx: 12.5, bz: 20.5, base: 0, top: 4, id: 1 }]);
    expect(collision.rayDistance(8, 24, 16, 16, 2)).toBeCloseTo(Math.hypot(4, 4));
    // Skutečný roh mřížky Collision: hrany jsou posunuté o minX = -25000.
    const other = world().collision;
    const cx = grid.minX + Math.ceil((16 - grid.minX) / grid.cell) * grid.cell;
    const cz = grid.minX + Math.ceil((0 - grid.minX) / grid.cell) * grid.cell;
    expect(other.rayDistance(cx - 8, cz + 8, cx, cz, 2)).toBeCloseTo(Math.hypot(8, 8));
  });

  it('projde všech osm směrů přes roh a najde stěnu před ním', () => {
    const dirs: [number, number][] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    const cx = grid.minX + Math.ceil((16 - grid.minX) / grid.cell) * grid.cell;
    const cz = grid.minX + Math.ceil((16 - grid.minZ) / grid.cell) * grid.cell;
    for (const [sx, sz] of dirs) {
      const { collision } = world();
      const l = Math.hypot(sx, sz), ux = sx / l, uz = sz / l;
      const px = cx - ux * 2, pz = cz - uz * 2;
      collision.addSegs('wall', [{
        ax: px + uz * 0.5, az: pz - ux * 0.5, bx: px - uz * 0.5, bz: pz + ux * 0.5, base: 0, top: 4, id: 1,
      }]);
      expect(collision.rayDistance(cx - ux * 8, cz - uz * 8, cx + ux * 8, cz + uz * 8, 2)).toBeCloseTo(6);
    }
  });

  it('nulová délka paprsku vrátí nulu bez průchodu mřížkou', () => {
    const { collision } = world();
    collision.addSegs('wall', [{ ax: 9, az: 9, bx: 11, bz: 11, base: 0, top: 4, id: 1 }]);
    expect(collision.rayDistance(10, 10, 10, 10, 2)).toBe(0);
  });

  it('náhodné paprsky se pevným semínkem projdou prostý průchod všech segmentů', () => {
    let seed = 0x1234abcd;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const { collision } = world();
    const segs: Seg[] = [];
    for (let i = 0; i < 80; i++) {
      const ax = rnd() * 400 - 200, az = rnd() * 400 - 200;
      const angle = rnd() * Math.PI * 2, length = 5 + rnd() * 25;
      const base = -rnd() * 0.5, top = 2 + rnd() * 3;
      segs.push({
        ax, az, bx: ax + Math.cos(angle) * length, bz: az + Math.sin(angle) * length,
        base, endBase: base + rnd() * 0.4, top, topB: 2 + rnd() * 3, id: i,
      });
    }
    collision.addSegs('random', segs);
    const brute = (x0: number, z0: number, x1: number, z1: number, y: number) => {
      const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
      let best = len;
      for (const s of segs) {
        const ex = s.bx - s.ax, ez = s.bz - s.az;
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-6) continue;
        const u = ((s.ax - x0) * ez - (s.az - z0) * ex) / den;
        const v = ((s.ax - x0) * dz - (s.az - z0) * dx) / den;
        if (u < 0 || u > 1 || v < 0 || v > 1) continue;
        const base = s.base + ((s.endBase ?? s.base) - s.base) * v;
        const top = s.top + ((s.topB ?? s.top) - s.top) * v;
        if (y >= base && y <= top) best = Math.min(best, u * len);
      }
      return best;
    };
    for (let i = 0; i < 500; i++) {
      const x0 = rnd() * 300 - 150, z0 = rnd() * 300 - 150;
      const x1 = rnd() * 300 - 150, z1 = rnd() * 300 - 150, y = rnd() * 4;
      expect(collision.rayDistance(x0, z0, x1, z1, y)).toBeCloseTo(brute(x0, z0, x1, z1, y), 6);
    }
  });
});
