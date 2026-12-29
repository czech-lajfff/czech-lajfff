// Šárecký potok klesá s údolím, rybníky zůstávají vodorovné (#1368).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { createWater } from '../../src/world/Environment';
import { sampleHeight, waterLevelOf } from '../../src/world/heightfield';
import { groundWaterSampler, SHALLOW } from '../../src/world/groundWater';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { bumpyEdge, hoverLevel, splitLong, STREAM_ABOVE, streamLevel } from '../../src/world/streamLevel';

const base = decodeBase(readFileSync('public/data/world/base.bin')), terrain = decodeTerrain(readFileSync('public/data/terrain.bin'));
const land = (x: number, z: number) => sampleHeight(terrain, x, z);

describe('hladina potoka ve svahu', () => {
  it('svažitý je jen Šárecký potok a krátké potůčky, Vltava ani rybníky ne', () => {
    const steep = base.water.filter((a) => streamLevel(a, terrain));
    console.log('svažité plochy', steep.map((a) => `${a.id} (${a.p.length / 2} bodů)`).join(', '));
    expect(steep.some((a) => a.id === 12900091)).toBe(true);
    expect(steep.some((a) => a.id === 19221)).toBe(false);
    expect(steep.some((a) => a.id === 465653411), 'jezírko u Strahova je vodorovné').toBe(false);
    expect(steep.length).toBeLessThan(12);
  });
  it('dělením se plocha nezmění a hrany jsou krátké', () => {
    const parts = splitLong([0, 0, 80, 0, 80, 4]);
    const area = parts.reduce((sum, [a, b, c, d, e, f]) => sum + Math.abs((c - a) * (f - b) - (e - a) * (d - b)) / 2, 0);
    expect(area).toBeCloseTo(160);
    for (const t of parts) for (let i = 0; i < 6; i += 2) expect(Math.hypot(t[(i + 2) % 6] - t[i], t[(i + 3) % 6] - t[i + 1])).toBeLessThanOrEqual(15);
  });
  it('malíř země dostane u potoka mělčinu přesně v každém bodě, ne z buňky 4 m', () => {
    const area = base.water.filter((a) => a.id === 12900091).sort((a, b) => b.p.length - a.p.length)[0];
    const water = groundWaterSampler([area], terrain, base.bbox, readRiver());
    for (let i = 0; i < area.p.length; i += 2) {
      const x = area.p[i], z = area.p[i + 1], level = water.waterLevelAt(x, z);
      if (level === undefined) continue;
      expect(level - land(x, z)).toBeGreaterThan(0); expect(level - land(x, z)).toBeLessThan(SHALLOW);
    }
  });
  it('do potoka se nezasadí strom, ani kde ho rastr po 4 m vynechá', () => {
    const { sunk } = groundWaterSampler(base.water, terrain, base.bbox, readRiver());
    expect(sunk(-2699, -3452.1)).toBe(true);
    expect(sunk(-2699, -3440)).toBe(false);
  });
  it('kreslená voda leží všude těsně nad zemí', () => {
    const area = base.water.filter((a) => a.id === 12900091).sort((a, b) => b.p.length - a.p.length)[0];
    const flat = waterLevelOf(area, terrain, false), { mesh } = createWater([area], (a) => streamLevel(a, terrain) ?? flat);
    const p = mesh.geometry.getAttribute('position'), idx = mesh.geometry.getIndex()!;
    let low = Infinity, high = -Infinity, bottom = Infinity, top = -Infinity, buried = 0, points = 0;
    for (let i = 0; i < idx.count; i += 3) {
      const [x, y, z] = ['getX', 'getY', 'getZ'].map((k) => [0, 1, 2].reduce((s, j) => s + p[k as 'getX'](idx.getX(i + j)) / 3, 0));
      const over = y - land(x, z);
      points++; low = Math.min(low, over); high = Math.max(high, over); bottom = Math.min(bottom, y); top = Math.max(top, y);
      if (over < 0) buried++;
    }
    console.log(`trojúhelníků ${points}, nad zemí ${low.toFixed(2)} až ${high.toFixed(2)} m, pod zemí ${buried}, hladina ${bottom.toFixed(1)} až ${top.toFixed(1)} m`);
    expect(buried).toBe(0);
    expect(points).toBeLessThan(2000);
    expect(high).toBeLessThan(0.5);
    expect(top - bottom).toBeGreaterThan(20);
  });
});

describe('stojatá voda ve svahu', () => {
  const pond = [0, 0, 40, 0, 40, 40, 0, 40], dry = () => 0;
  it('na rovině a u mělkého okraje zůstane vodorovná', () => {
    expect(hoverLevel(pond, 10.25, () => 10, dry)).toBeNull();
    expect(hoverLevel(pond, 10.25, (x) => 9.5 + x / 80, dry)).toBeNull();
  });
  it('hladina visící nad nízkým břehem si lehne na terén, u řeky ne', () => {
    const slope = (x: number) => 100 + x / 10;
    const lie = hoverLevel(pond, 102.25, slope, dry);
    expect(lie?.(20, 20)).toBeCloseTo(102 + STREAM_ABOVE);
    expect(hoverLevel(pond, 102.25, slope, (x) => (x > 30 ? 1 : 0))).toBeNull();
    expect(hoverLevel(pond.map((v) => v * 20), 182.25, slope, dry), 'velká plocha').toBeNull();
  });
  it('v datech lehne rybník ve svahu, rovný rybník ne', () => {
    const lies = (id: number) => {
      const a = base.water.find((w) => w.id === id)!;
      return hoverLevel(a.p, waterLevelOf(a, terrain, false), land, dry) !== null;
    };
    expect(lies(1607338)).toBe(true);
    expect(lies(55936406)).toBe(true);
    expect(lies(14873578)).toBe(false);
  });
  it('hrbol pod hladinou rozdělí i krátkou hranu, rovinu ne', () => {
    const flat = [0, 0, 12, 0, 0, 9];
    expect(splitLong(flat, [], bumpyEdge(() => 0))).toHaveLength(1);
    const bump = splitLong(flat, [], bumpyEdge((x, z) => Math.max(0, 1 - Math.hypot(x - 6, z) / 3)));
    expect(bump.length).toBeGreaterThan(1);
    const area = bump.reduce((sum, [a, b, c, d, e, f]) => sum + Math.abs((c - a) * (f - b) - (e - a) * (d - b)) / 2, 0);
    expect(area).toBeCloseTo(54);
    expect(splitLong(flat, [], bumpyEdge((x, z) => -Math.max(0, 1 - Math.hypot(x - 6, z) / 3))).length, 'prohlubeň').toBeGreaterThan(1);
    // skok terénu (zeď, koryto) nesmí dělení zacyklit
    expect(splitLong([0, 0, 40, 0, 0, 0.5], [], bumpyEdge((x) => (x > 17.3 ? 5 : 0))).length).toBeLessThan(2000);
  });
});
