// Ultra: přesná výměna omítek a souřadnice štítů dopočtené z hotové sítě.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PLASTER_TONES } from '../../src/world/facadeColour';
import { packFacade } from '../../src/world/facade';
import { GABLE_CURVED, GABLE_DECOR, GABLE_PACK, gableFrames } from '../../src/world/ultra/gableFrames';
import { HOUSE_TONES, SHADES, paintHouses, plainTable, toneTable } from '../../src/world/ultra/houseTones';

const bytes = (hex: string, k = 1): number[] => new THREE.Color(hex).multiplyScalar(k).toArray().map((v) => Math.round(v * 255));

describe('odstíny domů', () => {
  it('každá omítka má vlastní odstín a výměna je jednoznačná oběma směry', () => {
    expect(HOUSE_TONES).toHaveLength(PLASTER_TONES.length);
    expect(toneTable.size).toBe(PLASTER_TONES.length * SHADES.length);
    expect(plainTable.size).toBe(toneTable.size);
    for (const to of toneTable.values()) expect(toneTable.has(to)).toBe(false);
  });

  it('dům bez barvy přebarví na všech úrovních, barvu z dat nechá a po vypnutí vrátí původní', () => {
    const color = Uint8Array.from([...bytes(PLASTER_TONES[2]), 255, ...bytes(PLASTER_TONES[2], 0.92), 9, ...bytes('#d8aa9d'), 255]), before = color.slice();
    expect(paintHouses(color, 4)).toBe(true);
    expect([...color]).toEqual([...bytes(HOUSE_TONES[2]), 255, ...bytes(HOUSE_TONES[2], 0.92), 9, ...bytes('#d8aa9d'), 255]);
    paintHouses(color, 4, true);
    expect([...color]).toEqual([...before]);
  });
});

describe('štíty', () => {
  // zeď 10 × 9 m k ose +z a nad ní trojúhelník vysoký 5 m
  const eave = packFacade(9, 2);
  const mesh = (z: number, style: number) => ({
    position: [0, 0, 0, 10, 0, 0, 10, 9, 0, 0, 9, 0, 0, 9, 0, 10, 9, 0, 4, 14, 0],
    normal: Array.from({ length: 7 }, () => [0, 0, 1]).flat(),
    fac: [0, 0, z, style, 10, 0, z, style, 10, 9, z, style, 0, 9, z, style, 0, -1, 0, 0, 0, -1, 0, 0, 0, -1, 0, 0],
    index: [0, 1, 2, 0, 2, 3, 4, 5, 6],
  });

  it('výplň nad zdí s okny zdědí její styl a dostane míry od vrcholu', () => {
    const m = mesh(10, eave), { main: f, ends } = gableFrames(m.position, m.normal, m.fac, m.index)!;
    expect([...ends.slice(18)]).toEqual([0, 0, 9]); // okap 9 m nad terénem
    expect([...f.slice(0, 16)]).toEqual(new Array(16).fill(0));
    const [x, y, z, w] = f.slice(24);
    expect([x, y]).toEqual([0, 5]);
    expect([z % GABLE_PACK, Math.floor(z / GABLE_PACK)].sort((a, b) => a - b)).toEqual([40, 60]);
    expect(w).toBeCloseTo(5 + 3 * GABLE_DECOR);
    expect(Math.abs(f[16] - f[20])).toBeCloseTo(10);
  });

  it('výplň se svislými kraji má výšku krajů a není křivá', () => {
    const position = [0, 9, 0, 10, 9, 0, 10, 11, 0, 5, 14, 0, 0, 11, 0], fac = Array.from({ length: 5 }, () => [0, -1, 0, 0]).flat();
    const f = gableFrames(position, Array.from({ length: 5 }, () => [0, 0, 1]).flat(), fac, [0, 1, 3, 1, 2, 3, 0, 3, 4])!;
    expect([...f.ends.slice(0, 2)]).toEqual([2, 2]);
    expect(f.main[3]).toBeCloseTo(5);
  });

  it('nad holou zdí zůstane štít slepý a bez štítu se nic nepřidá', () => {
    const m = mesh(0, 0);
    expect(gableFrames(m.position, m.normal, m.fac, m.index)!.main[27]).toBeCloseTo(5);
    expect(gableFrames(m.position, m.normal, m.fac, m.index.slice(0, 6))).toBeNull();
  });
});

describe('okna nástaveb', () => {
  // průčelí domu s okny a stěny nástavby nad nižší střechou: každá má čtyři vlastní vrcholy
  const eave = packFacade(9, 2);
  const build = (walls: [number, number, number, number][], h: number, slant = 0) => {
    const position = [0, 0, 0, 20, 0, 0, 20, 9, 0, 0, 9, 0], normal = Array.from({ length: 4 }, () => [0, 0, 1]).flat(), index = [0, 1, 2, 0, 2, 3];
    const fac = [0, 0, 20, eave, 20, 0, 20, eave, 20, 9, 20, eave, 0, 9, 20, eave];
    for (const [ax, az, bx, bz] of walls) {
      const v = position.length / 3, l = Math.hypot(bx - ax, bz - az);
      position.push(ax, 9, az, bx, 9 + slant, bz, bx, 9 + h, bz, ax, 9 + h, az);
      for (let i = 0; i < 4; i++) { normal.push(-(bz - az) / l, 0, (bx - ax) / l); fac.push(0, -1, 0, 0); }
      index.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    const f = gableFrames(position, normal, fac, index, [0, 4, position.length / 3]);
    return walls.map((_, i) => (f ? Math.floor((f.main[(4 + i * 4) * 4 + 3] % GABLE_CURVED) / GABLE_DECOR) : 0));
  };

  it('vysoká a dlouhá stěna zdědí styl domu, nižší a krátká zůstane hladká', () => {
    expect(build([[2, -5, 12, -5]], 3)).toEqual([3]);
    expect(build([[2, -5, 12, -5]], 2.5)).toEqual([0]);
    expect(build([[2, -5, 5.9, -5]], 3)).toEqual([0]);
  });

  it('výtahová hlava do 25 m² okna nemá, větší nástavba ano', () => {
    const box = (w: number, d: number): [number, number, number, number][] => [[2, -5, 2 + w, -5], [2 + w, -5, 2 + w, -5 - d], [2 + w, -5 - d, 2, -5 - d], [2, -5 - d, 2, -5]];
    expect(build(box(4.8, 4.8), 3)).toEqual([0, 0, 0, 0]);
    expect(build(box(8, 5), 3)).toEqual([3, 3, 3, 3]);
  });

  it('nad průčelím má okna jen vysoká část, nižší stupeň vedle ní ne', () => {
    // výplň nad zdí s okny: vlevo 8 m vysokých 5,8 m, vpravo 12 m vysokých 2 m
    const position = [0, 0, 0, 20, 0, 0, 20, 9, 0, 0, 9, 0, 0, 9, 0, 20, 9, 0, 20, 11, 0, 8, 11, 0, 8, 14.8, 0, 0, 14.8, 0], blind = Array.from({ length: 6 }, () => [0, -1, 0, 0]).flat();
    const wall = [0, 0, 20, eave, 20, 0, 20, eave, 20, 9, 20, eave, 0, 9, 20, eave], index = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 4, 7, 8, 4, 8, 9];
    const normal = Array.from({ length: 10 }, () => [0, 0, 1]).flat(), { main } = gableFrames(position, normal, [...wall, ...blind], index)!;
    const [x, , z, w] = main.slice(16, 20);
    expect(Math.floor((w % GABLE_CURVED) / GABLE_DECOR)).toBe(3);
    expect([z % GABLE_PACK, Math.floor(z / GABLE_PACK)]).toEqual([40, 40]); // 4 m na obě strany od středu vysoké části
    expect(Math.abs(x)).toBeCloseTo(4);
    // nad slepou zdí k sousedovi zůstane hladká
    const party = gableFrames(position, normal, [...wall.map((q, i) => (i % 4 > 1 ? 0 : q)), ...blind], index)!;
    expect(Math.floor((party.main[19] % GABLE_CURVED) / GABLE_DECOR)).toBe(0);
  });

  it('stěna se šikmou patou podél střechy zůstane hladká', () => {
    expect(build([[2, -5, 12, -5]], 4, 1.2)).toEqual([0]);
  });
});
