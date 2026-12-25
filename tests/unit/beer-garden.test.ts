import { describe, expect, it } from 'vitest';
import { beerGardenOccupancy, beerGardenState, beerTableSeats } from '../../src/city/beerGardenLogic';
import { BEER_GARDENS } from '../../src/city/beerGardenPlaces';
import { toLocal } from '../../src/geo/proj';

const day = (m: number, d = 15) => new Date(2026, m - 1, d, 12);
const warm = { temp: 24, rain: 0, snow: 0 };

describe('venkovní pivní zahrádky', () => {
  it('sdílejí sezónu kaváren včetně hranic a neotevírají v prosinci', () => {
    for (const id of ['letna', 'riegrovy'] as const) {
      expect(beerGardenState(id, day(3, 31), 19, warm)).toBe('season');
      expect(beerGardenState(id, day(4, 1), 19, warm)).toBe('open');
      expect(beerGardenState(id, day(10, 31), 19, warm)).toBe('open');
      expect(beerGardenState(id, day(11, 1), 19, warm)).toBe('season');
      expect(beerGardenOccupancy(id, day(12, 12), 19, warm)).toBe(0);
    }
  });

  it('odlišuje všední den a víkend v Riegrových sadech a zavírá přesně na hranici', () => {
    expect(beerGardenState('riegrovy', day(6, 15), 13.99, warm)).toBe('hours'); // pondělí
    expect(beerGardenState('riegrovy', day(6, 15), 14, warm)).toBe('open');
    expect(beerGardenState('riegrovy', day(6, 14), 12, warm)).toBe('open'); // neděle
    expect(beerGardenOccupancy('riegrovy', day(6, 14), 22, warm)).toBe(0);
    expect(beerGardenState('letna', day(6), 11, warm)).toBe('open');
    expect(beerGardenState('letna', day(6), 23, warm)).toBe('hours');
  });

  it('podvečer je plnější než po otevření, chlad snižuje obsazenost a srážky vyprázdní místo', () => {
    const p = (h: number, w = warm) => beerGardenOccupancy('letna', day(6), h, w);
    expect(p(19)).toBeGreaterThan(0.90);
    expect(p(11)).toBeLessThan(p(19));
    expect(p(19, { ...warm, temp: 13 })).toBeLessThan(p(19));
    expect(p(19, { ...warm, temp: 11.9 })).toBe(0);
    expect(p(19, { ...warm, rain: 0.1 })).toBe(0);
    expect(p(19, { ...warm, snow: 0.5 })).toBe(0);
  });

  it('otočí obě lavice a všech šest lidí sedí čelem ke stolu', () => {
    const seats = beerTableSeats(10, 20, Math.PI / 2);
    expect(seats).toHaveLength(6);
    expect(seats[0].x).toBeCloseTo(9.38);
    expect(seats[5].x).toBeCloseTo(10.62);
    expect(Math.sin(seats[0].heading)).toBeCloseTo(1);
    expect(Math.sin(seats[5].heading)).toBeCloseTo(-1);
  });
});

it('nechá průchod v jižním dvoře Riegrových sadů volný', () => {
  const { tables, stall } = BEER_GARDENS.find(g => g.id === 'riegrovy')!;
  const [x, z] = toLocal(50.08049, 14.44264);
  // Osa pěšiny OSM 312378767 v metrech od středu záznamu zahrádky.
  const path = [[20.71, -3.78], [21.13, -2.11], [28.64, 19.63], [20.55, 22.66], [10.31, 26.48], [4.04, 8.70]];
  for (const piece of [...tables.map(p => ({ ...p, clearance: 3 })), { ...stall, clearance: 3.8 }]) {
    for (let i = 1; i < path.length; i++) {
      const [ax, az] = path[i - 1], [bx, bz] = path[i], vx = bx - ax, vz = bz - az;
      const dx = piece.x - x - ax, dz = piece.z - z - az;
      const t = Math.max(0, Math.min(1, (dx * vx + dz * vz) / (vx * vx + vz * vz)));
      expect(Math.hypot(dx - t * vx, dz - t * vz)).toBeGreaterThan(piece.clearance);
    }
  }
});
