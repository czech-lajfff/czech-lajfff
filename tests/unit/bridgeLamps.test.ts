import { describe, expect, it } from 'vitest';
import { layoutLamps } from '../../src/city/lampLayout';
import { BRIDGE_LAMP, bridgeWalker } from '../../src/world/bridgeWalk';
import type { RoadRec } from '../../src/data/types';

// mimo historické jádro a mosty s vlastním rozmístěním lamp
const road = (id: number, z: number, w: number, t = 'secondary'): RoadRec => ({ id, p: new Float32Array([4000, z, 4200, z]), w, t, bridge: 1 }) as RoadRec;
const fromAxis = (z: number, axis: number) => Math.abs(z - axis);

describe('lampy a chodci na mostě', () => {
  it('lampa stojí na chodníku mostovky u zábradlí', () => {
    const lamps = layoutLamps([road(1, 3000, 8)], [], { deck: (_x, z) => fromAxis(z, 3000) < 6 });
    expect(lamps.length).toBeGreaterThan(3);
    for (const l of lamps) expect(fromAxis(l.z, 3000)).toBeCloseTo(5.5);
  });
  it('mezi jízdními pásy směrově děleného mostu nestojí ve vozovce sousedního pásu', () => {
    const lamps = layoutLamps([road(1, 3000, 8), road(2, 3009, 8)], [], { deck: () => true });
    expect(lamps.length).toBeGreaterThan(3);
    for (const l of lamps) for (const axis of [3000, 3009]) expect(fromAxis(l.z, axis)).toBeGreaterThan(4);
  });
  it('lampa nestojí v ose samostatného chodníku mostu, ale u obruby', () => {
    const lamps = layoutLamps([road(1, 3000, 8), road(2, 3005.5, 2.5, 'footway'), road(3, 2994.5, 2.5, 'footway')], [], { deck: () => true });
    const main = lamps.filter((l) => fromAxis(l.z, 3000) < 5);
    expect(main.length).toBeGreaterThan(3);
    for (const l of main) expect(fromAxis(l.z, 3000)).toBeCloseTo(4.3);
  });
  it('kde vlastní model mostu chodník vedle osy nemá, zůstane lampa na jeho kraji', () => {
    const lamps = layoutLamps([road(1, 3000, 8)], [], { deck: (_x, z) => fromAxis(z, 3000) < 4 });
    expect(lamps.length).toBeGreaterThan(3);
    for (const l of lamps) expect(fromAxis(l.z, 3000)).toBeCloseTo(3.6);
  });
  it('most se zábradlím hned u krajního pruhu dostane stožáry v linii zábradlí', () => {
    const lamps = layoutLamps([road(1, 3000, 12)], [], { deck: (_x, z) => fromAxis(z, 3000) < 5.5, blocked: () => true });
    expect(lamps.length).toBeGreaterThan(3);
    for (const l of lamps) expect(fromAxis(l.z, 3000)).toBeGreaterThan(5.3);
    for (let x = 4000; x <= 4200; x += 5) expect(Math.min(...lamps.map((l) => Math.hypot(l.x - x, l.z - 3000)))).toBeLessThan(28);
  });
  it('chodci jdou po chodníku mostovky, na úzké lávce uvnitř', () => {
    expect(bridgeWalker(8)).toEqual({ walk: 4.8, inner: 3.1 });
    expect(bridgeWalker(3).walk).toBe(0.8);
    // mezi tělem chodce (0,25 m) a sloupkem (0,2 m) zbývá místo
    expect(4 + BRIDGE_LAMP - bridgeWalker(8).walk).toBeGreaterThan(0.6);
  });
});
