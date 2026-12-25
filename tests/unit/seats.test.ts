import { describe, expect, it } from 'vitest';
import { benchParty, SEAT_PERIOD, seatKey, seatOccupancy, seatTaken, seatsOf } from '../../src/city/seatLogic';

const summer = { temp: 24, rain: 0, snow: 0 };
const winter = { temp: -2, rain: 0, snow: 0 };

describe('místa k sezení', () => {
  it('lavička: tři místa podél sedáku, pohled ve směru lavičky', () => {
    const h = 0.7, s = seatsOf('bench', 10, 20, h);
    expect(s).toHaveLength(3);
    for (const q of s) {
      expect(q.heading).toBeCloseTo(h);
      expect(q.top).toBeCloseTo(0.5);
      expect(Math.hypot(q.x - 10, q.z - 20)).toBeLessThan(0.6);
    }
    // krajní místa jsou od sebe 1,1 m napříč směrem pohledu
    const ax = s[2].x - s[0].x, az = s[2].z - s[0].z;
    expect(Math.hypot(ax, az)).toBeCloseTo(1.1);
    expect(ax * Math.sin(h) + az * Math.cos(h)).toBeCloseTo(0);
  });

  it('stolek: dvě židle naproti sobě, obě koukají ke stolku', () => {
    for (const h of [0, 1.2, -2.5]) {
      const s = seatsOf('cafe_table', 5, -3, h);
      expect(s).toHaveLength(2);
      for (const q of s) {
        const tx = 5 - q.x, tz = -3 - q.z, d = Math.hypot(tx, tz);
        expect(d).toBeCloseTo(0.68);
        // pohled míří ke středu stolku
        expect((Math.sin(q.heading) * tx + Math.cos(q.heading) * tz) / d).toBeCloseTo(1);
      }
    }
  });

  it('ostatní mobiliář nemá místa', () => {
    expect(seatsOf('waste_basket', 0, 0, 0)).toEqual([]);
    expect(seatsOf('parasol', 0, 0, 0)).toEqual([]);
  });
});

describe('obsazenost', () => {
  it('zahrádky: v poledne a večer plné, v noci a ráno zavřené, v dešti prázdné', () => {
    expect(seatOccupancy('cafe_table', 13, summer)).toBeGreaterThan(0.45);
    expect(seatOccupancy('cafe_table', 19.5, summer)).toBeGreaterThan(0.5);
    expect(seatOccupancy('cafe_table', 3, summer)).toBe(0);
    expect(seatOccupancy('cafe_table', 7, summer)).toBe(0);
    expect(seatOccupancy('cafe_table', 13, { ...summer, rain: 0.6 })).toBeLessThan(0.06);
    expect(seatOccupancy('cafe_table', 13, { ...summer, temp: 8 })).toBeLessThan(seatOccupancy('cafe_table', 13, summer));
  });

  it('lavičky: odpoledne v létě nejvíc, v zimě a v noci skoro nikdo', () => {
    const day = seatOccupancy('bench', 15, summer);
    expect(day).toBeGreaterThan(0.3);
    expect(day).toBeLessThan(0.5);
    expect(seatOccupancy('bench', 15, winter)).toBeLessThan(0.06);
    expect(seatOccupancy('bench', 2, summer)).toBeLessThan(0.05);
    expect(seatOccupancy('bench', 15, { ...summer, snow: 0.5 })).toBeLessThan(0.03);
  });

  it('obsazení je deterministické a v půlhodinovém úseku stálé, podíl odpovídá pravděpodobnosti', () => {
    let n = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const k = seatKey(i * 3.7, i * -1.3, i % 3);
      expect(seatTaken(k, 42, 0.3)).toBe(seatTaken(k, 42, 0.3));
      if (seatTaken(k, 42, 0.3)) n++;
    }
    expect(n / N).toBeGreaterThan(0.27);
    expect(n / N).toBeLessThan(0.33);
    expect(SEAT_PERIOD).toBe(1800);
  });

  it('u stolku sedí lidé spíš ve dvojici, celkový podíl zůstává', () => {
    let pairs = 0, single = 0, taken = 0;
    const N = 4000, p = 0.5;
    for (let i = 0; i < N; i++) {
      const a = seatTaken(seatKey(i, 0, 0), 7, p), b = seatTaken(seatKey(i, 0, 1), 7, p, a);
      if (a && b) pairs++; else if (a || b) single++;
      taken += +a + +b;
    }
    expect(pairs).toBeGreaterThan(single);
    expect(taken / (2 * N)).toBeGreaterThan(0.45);
    expect(taken / (2 * N)).toBeLessThan(0.55);
  });

  it('zasněžený park je skoro prázdný a po 22. hodině nesedí skoro nikdo ani v létě', () => {
    const frost = seatOccupancy('bench', 15, { temp: -4, rain: 0, snow: 0, snowCover: 0.6 });
    expect(frost).toBeGreaterThan(0); expect(frost).toBeLessThan(0.01);
    for (const h of [22.5, 0, 4]) { expect(seatOccupancy('bench', h, summer)).toBeLessThan(0.01); expect(seatOccupancy('bench', h, winter)).toBeLessThan(0.001); }
    const cool = { temp: 11, rain: 0, snow: 0 };
    expect(seatOccupancy('bench', 15, { ...cool, wind: 10 })).toBeLessThan(0.5 * seatOccupancy('bench', 15, cool));
  });

  it('na lavičkách jsou mezery: třetina volná, nejčastěji jednotlivci a dvojice u sebe', () => {
    const N = 6000, sizes = [0, 0, 0, 0];
    let pairs = 0, people = 0, inFrost = 0;
    for (let i = 0; i < N; i++) {
      const party = benchParty(i * 2.3, i * -1.7, 9, 0.4), n = party.filter(Boolean).length;
      sizes[n]++; people += n;
      if (n === 2 && party[1]) {
        const [a, b] = party.map((s, k) => s && { at: (k - 1) * 0.55 + s.shift, turn: s.turn }).filter((s) => s !== null);
        if (a!.turn > 0 && b!.turn < 0) pairs++;
        expect(b!.at - a!.at).toBeGreaterThan(0.5);
      }
      expect(benchParty(i * 2.3, i * -1.7, 9, 0.4)).toEqual(party);
      inFrost += benchParty(i * 2.3, i * -1.7, 9, 0.006).filter(Boolean).length;
    }
    expect(sizes[0] / N).toBeGreaterThan(0.3); expect(sizes[1]).toBeGreaterThan(sizes[2]); expect(sizes[3] / N).toBeLessThan(0.08);
    expect(pairs / N).toBeGreaterThan(0.12); expect(people / N).toBeGreaterThan(0.85);
    expect(inFrost / N).toBeLessThan(0.04); expect(inFrost).toBeGreaterThan(0);
  });
});
