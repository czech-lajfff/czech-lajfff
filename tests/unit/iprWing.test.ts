import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeIprTile, type RoofPoint } from '../../src/data/ipr3dCodec.mjs';
import { decodeTerrain, decodeTile } from '../../src/data/worldCodec.mjs';
import { originalWing, wingFronts } from '../../src/world/buildingGeometry';
import { sampleHeight } from '../../src/world/heightfield';
import { cutPanels } from '../../src/world/iprPanelCut';
import { fitIprRoof, roofNormal } from '../../src/world/iprRoof';

const data = (file: string) => readFileSync('public/data/' + file);
const terrain = decodeTerrain(data('terrain.bin'));
const key = ([x, , z]: RoofPoint) => Math.fround(x) + ',' + Math.fround(z);

for (const { id, x, z, slot, area, wingArea, steps } of [
  { id: 27820693, x: -1, z: -1, slot: 221, area: 228.654933, wingArea: 1.515619, steps: 5 },
  { id: 2122812, x: 2, z: -2, slot: 3076, area: 686.15355, wingArea: 109.086292, steps: 4 },
  { id: 31777120, x: 1, z: 1, slot: 1446, area: 778.595454, wingArea: 70.68416, steps: 4 },
  { id: 31518926, x: 1, z: 2, slot: 1677, area: 466.60547, wingArea: 25.98744, steps: 6 },
  { id: 30765096, x: -2, z: -1, slot: 4386, area: 551.41889, wingArea: 29.21434, steps: 2 },
]) {
  const file = 't_' + x + '_' + z + '.bin';
  const rec = decodeTile(data('world/' + file)).buildings.find(b => b.id === id)!;
  const faces = decodeIprTile(Uint8Array.from(data('ipr-3d/' + (id === 2122812 ? 't_2_-2.roofs.bin' : file))).buffer, x, z).get(slot)!;
  const ring = Array.from({ length: rec.p.length / 2 }, (_, i): [number, number] => [rec.p[i * 2], rec.p[i * 2 + 1]]);
  const base = Math.min(...ring.map(([a, b]) => sampleHeight(terrain, a, b)));
  const footprint = [rec.p, ...(rec.holes ?? [])].map(p => {
    const path = Array.from({ length: p.length / 2 }, (_, i): [number, number] => [p[i * 2], p[i * 2 + 1]]);
    return [...path, path[0]];
  });
  const panels = faces.filter(f => f.kind === 1).map(f => f.points);

  if (id === 31777120) it('D151 drží celá patra nad římsou jen na hlavním tělese', () => {
    const roof = fitIprRoof(rec, faces, base)!;
    const fronts = wingFronts(roof, rec.p, roof.eave)!;
    expect(fronts.walls.size).toBe(19);
    for (const i of [17, 18, 19]) expect(fronts.walls.has(i)).toBe(false);
    expect(fronts.levels.size).toBe(56);
    for (const [join, y] of fronts.levels) {
      expect(y).toBeCloseTo(42.42644, 4);
      expect(y).toBeLessThanOrEqual(Math.min(join.a[1], join.b[1]));
    }
    const reversed = roof.joins.slice().reverse().map(j => ({ ...j, a: j.b, b: j.a }));
    expect(wingFronts({ ...roof, joins: reversed }, rec.p, roof.eave)?.walls).toEqual(fronts.walls);
    reversed.splice(1, 1);
    expect(wingFronts({ ...roof, joins: reversed }, rec.p, roof.eave)).toBeUndefined();
  });

  it('D139 zachová původní křídlo a celý profil štítu v obou LOD pro ' + id, () => {
    const roof = fitIprRoof(rec, faces, base)!;
    expect(roof.near).toBe(roof.far);
    expect(roof.risers).toBe(roof.farRisers);
    expect(roof.seamWidth).toBeLessThan(0.8);
    const wing = [...roof.wing!.keys()];
    expect(wing.reduce((s, t) => s + roofNormal(t)[1] / 2, 0)).toBeCloseTo(wingArea, 4);
    expect(roof.near.reduce((s, t) => s + roofNormal(t)[1] / 2, 0)).toBeCloseTo(area, 4);
    const edges = new Map<string, number>();
    for (const t of roof.near) {
      expect(roofNormal(t.map(p => p.map(Math.fround)) as typeof t)[1]).toBeGreaterThan(0);
      for (let i = 0; i < 3; i++) {
        const a = t[i], b = t[(i + 1) % 3];
        const e = key(a) + '/' + key(b);
        expect(edges.has(e)).toBe(false);
        edges.set(e, Math.fround(a[1]));
      }
    }
    let joined = 0;
    for (const t of wing) {
      const { uv, normal } = roof.wing!.get(t)!;
      expect(normal[1]).toBeGreaterThan(0);
      expect(uv.every(([u, v]) => Number.isFinite(u) && Math.fround(v) <= -1)).toBe(true);
      for (let i = 0; i < 3; i++) {
        const a = t[i], b = t[(i + 1) % 3];
        const upper = edges.get(key(b) + '/' + key(a));
        if (upper === undefined || upper === Math.fround(b[1])) continue;
        const riser = roof.risers.find(s => key(s.a) === key(b) && key(s.b) === key(a))!;
        expect(upper).toBe(Math.fround(riser.a[1]));
        expect(Math.fround(riser.lowA)).toBe(Math.fround(b[1]));
        expect(Math.fround(riser.lowB)).toBe(Math.fround(a[1]));
        expect(riser.a[1]).toBeGreaterThan(riser.lowA);
        expect(riser.b[1]).toBeGreaterThan(riser.lowB);
        joined++;
      }
    }
    expect(joined).toBe(steps);
  });

  if (id === 27820693) {
    it('D172 zachová valbu po stěnu 43012 a jedno patro nad římsou', () => {
      const roof = fitIprRoof(rec, faces, base)!;
      const wing = originalWing(rec, base)!;
      expect(roof.wing!.size).toBe(6);
      const fronts = wingFronts(roof, rec.p, roof.eave, 1)!;
      expect([...fronts.walls.keys()].sort()).toEqual([0, 4, 5, 6, 7]);
      for (const [join, y] of fronts.levels) {
        expect(y).toBeCloseTo(25.519218, 5);
        expect(y).toBeLessThanOrEqual(Math.min(join.a[1], join.b[1]));
      }
      expect(wingFronts(roof, rec.p, roof.eave, 2)).toBeUndefined();
      expect(fitIprRoof(rec, faces.slice(1), base)).toBeNull();
      expect(fitIprRoof(rec, faces, base + 1)).toBeNull();
      expect(() => cutPanels(footprint, panels, { ...wing, segments: 2 })).toThrow(/štít/);
      expect(() => cutPanels(footprint, panels, { ...wing, tip: -1 })).toThrow();
      expect(() => cutPanels(footprint, panels, { ...wing, eave: 30 })).toThrow();
    });
    continue;
  }

  if (id === 2122812) {
    it('D168 ukončí původní kryt na čtyřech stěnách a zachová dvůr', () => {
      const roof = fitIprRoof(rec, faces, base)!;
      const wing = originalWing(rec, base)!;
      expect(roof.wing!.size).toBe(16);
      const measured = roof.near.filter(t => !roof.wing!.has(t));
      const gpu = measured.reduce((s, t) => s + roofNormal(t.map(p => p.map(Math.fround)) as typeof t)[1] / 2, 0);
      expect(gpu).toBeCloseTo(577.067148, 5);
      expect(gpu / area).toBeGreaterThan(0.75);
      for (const t of roof.wing!.keys()) for (const p of t) expect(p[1]).toBe(wing.eave);
      const walls = roof.risers.filter(r => r.lowA === wing.eave);
      expect(walls.every(r => r.lowB === wing.eave)).toBe(true);
      expect(walls.map(r => r.a[1]).sort()).toEqual([13.225, 13.609, 13.609, 13.609]);
      expect(fitIprRoof({ ...rec, holes: [] }, faces, base)).toBeNull();
      expect(fitIprRoof(rec, faces.slice(1), base)).toBeNull();
      expect(fitIprRoof(rec, faces, base + 1)).toBeNull();
      expect(() => cutPanels(footprint, panels, { ...wing, segments: 3 })).toThrow(/štít/);
      expect(() => cutPanels(footprint, panels, { ...wing, eave: 14 })).toThrow();
      expect(() => cutPanels(footprint, panels, { ...wing, tip: -1 })).toThrow();
    });
    continue;
  }

  it('D139 odmítne neúplný či soupeřící zdroj, cizí část a křížení štítu pro ' + id, () => {
    const wing = originalWing(rec, base)!;
    expect(() => cutPanels(footprint, panels, { ...wing, segments: wing.segments + 1 })).toThrow(/styk/);
    expect(fitIprRoof(rec, faces.slice(1), base)).toBeNull();
    expect(fitIprRoof(rec, [...faces, faces[0]], base)).toBeNull();
    expect(fitIprRoof({ ...rec, h: rec.h + 1 }, faces, base)).toBeNull();
    expect(fitIprRoof(rec, faces, base + 1)).toBeNull();
    expect(() => cutPanels(footprint, panels)).toThrow(/spáry/);
    expect(() => cutPanels(footprint, panels, { ...wing, tip: -1 })).toThrow(/křídlo/);
    const raised = wing.pos.map((v, i) => i % 3 === 1 ? v + 20 : v);
    expect(() => cutPanels(footprint, panels, { ...wing, pos: raised, eave: wing.eave + 20 })).toThrow(/štítu|křížení/);
    expect(() => cutPanels(footprint, [...panels, panels[0]], wing)).toThrow();
  });
}
