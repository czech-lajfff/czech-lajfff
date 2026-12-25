import { describe, expect, it } from 'vitest';
import { component, frame, guard, obstruction } from '../../tools/ipr-3d/kampa-sever-clun.mjs';

const route = { id: 28702005, x: -7, z: 0, ux: 1, uz: 0, length: 14 };
const axis = frame(route);
const a = [-7, 3.2, -3], b = [7, 3.1, -3], c = [7, 3.1, 3], d = [-7, 3.2, 3];
const faces = [[a, b, c], [c, d, a]];
const deck = obstruction(axis, faces, 2, 3.4);
const hull = { fore: 5, aft: 4.46, radius: 1.8 };
const { overlaps, blocks } = guard(axis, deck, hull);
const pose = (z, heading = 0, x = 0) => ({ x, z, heading });

describe('V019 · pouze celá nízká herní deska', () => {
  it('odečítá místní hladinu, ne nulu', () => {
    expect(deck.min).toBeCloseTo(1.1);
    expect(deck.max).toBeCloseTo(1.2);
    expect(() => obstruction(axis, faces, -1, 3.4)).toThrow();
    expect(() => obstruction(axis, faces, 2, 1.15)).toThrow();
  });
  it('nepřijme díru, překryv místo úhlopříčky ani jiný most', () => {
    expect(() => obstruction(axis, faces.slice(0, 1), 2, 3.4)).toThrow();
    expect(() => obstruction(axis, [faces[0], [a, b, d]], 2, 3.4)).toThrow();
    expect(() => frame({ ...route, id: 1 })).toThrow();
  });
  it('otáčí i posouvá příď s osou mostu', () => {
    const f = frame({ ...route, ux: 0.6, uz: -0.8 });
    const boat = { ...f.world(-11.99, 0), heading: f.heading + Math.PI / 2 };
    expect(guard(f, deck, hull).overlaps(boat)).toBe(true);
    expect(guard(f, deck, hull).overlaps({ ...boat, heading: boat.heading + Math.PI })).toBe(false);
  });
});

describe('V019 · stop, vycouvání a obnovený překryv', () => {
  it.each([-1, 1])('směr %i včetně skoku přes celý most', sign => {
    const at = n => pose(sign * n, sign === 1 ? 0 : Math.PI);
    expect(blocks(at(-9), at(-8))).toBe(true);
    expect(blocks(at(-9), at(10))).toBe(true);
    expect(blocks(at(-8.001), at(-9))).toBe(false);
    expect(blocks(at(8), at(7.4))).toBe(true);
    expect(blocks(at(7.5), at(8))).toBe(false);
    expect(blocks(at(0), at(-0.02))).toBe(false);
    expect(blocks(at(-0.02), at(0.01))).toBe(true);
    expect(blocks(at(-1), at(-2))).toBe(false);
    expect(blocks(at(-1), at(9))).toBe(true);
  });
  it('bok, motor, konec desky a volná voda za ním', () => {
    expect(overlaps(pose(7.46))).toBe(true);
    expect(overlaps(pose(7.47))).toBe(false);
    expect(overlaps(pose(4.79, Math.PI / 2))).toBe(true);
    expect(overlaps(pose(4.81, Math.PI / 2))).toBe(false);
    expect(blocks(pose(-10, 0, 8.79), pose(10, 0, 8.79))).toBe(true);
    expect(blocks(pose(-10, 0, 8.81), pose(10, 0, 8.81))).toBe(false);
  });
  it('při otočení může roh protnout desku mezi dvěma volnými polohami', () => {
    const h = Math.atan2(1.8, 5);
    const p = pose(-8.31, h - 0.1), q = pose(-8.31, h + 0.1);
    expect(overlaps(p) || overlaps(q)).toBe(false);
    expect(overlaps(pose(-8.31, h))).toBe(true);
    expect(blocks(p, q)).toBe(true);
  });
});

describe('V019 · dosažitelnost v masce', () => {
  // Kanál k severní hranici okna, jedna buňka široký.
  const water = {
    bbox: { minX: -1100, minZ: -50 }, cell: 4,
    pool: (x, z) => x >= -980 && x < -976 && z < 210 ? 3 : 0,
  };
  const f = frame({ ...route, x: -985, z: 100 });
  it('neprohlásí únik přes hranici okna za uzavřené rameno', () => {
    expect(component(water, f, null).closed).toBe(false);
    expect(component(water, f, deck).closed).toBe(true);
  });
  it('neuzavře obchvat konce krátké desky', () => {
    expect(component(water, f, { s: 1, n: 3 }).closed).toBe(false);
  });
});
