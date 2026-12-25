import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../src/data/worldCodec.mjs';
import type { BuildingRec, WorldManifest } from '../../src/data/types';
import { buildTileQuadrants, markFreeEdges, type GeoArrays, type PlacedBuilding } from '../../src/world/buildingGeometry';
import { INSURANCE_CENTRE, INSURANCE_PORTAL } from '../../src/world/insurancePortal';
import { SCHIER_CENTRE, SCHIER_PORTAL } from '../../src/world/schierPortal';
import * as THREE from 'three';
import { Buildings } from '../../src/world/Buildings';
import { FarSlotIndex } from '../../src/world/nearFacadeIndex';
import { RICHTER_CENTRE, RICHTER_PORTICO } from '../../src/world/richterPortico';

const CENTRE = new Map([[INSURANCE_PORTAL, INSURANCE_CENTRE.x], [RICHTER_PORTICO[0], RICHTER_CENTRE.x], [SCHIER_PORTAL, SCHIER_CENTRE.x]]);
const build = (file: string, id: number, midX: number, midZ: number) => {
  const list = decodeTile(new Uint8Array(readFileSync('public/data/world/' + file)).buffer).buildings as BuildingRec[];
  const rec = list.find((b) => b.id === id)!;
  return buildTileQuadrants([{ rec, base: 6, top: 6 + rec.h }], () => false, midX, midZ).find((g) => g)!;
};

describe.each([['pojišťovna', build('t_-1_-1.bin', INSURANCE_PORTAL, -250, -250)], ['Richtrův dům', build('t_-1_0.bin', RICHTER_PORTICO[0], -250, 250)], ['Schierův dům', build('t_-1_-1.bin', SCHIER_PORTAL, -250, -250)]] as const)('portál z dálky: %s', (_, g) => {
  const [near] = g.near!, slot = g.far![0], body = g.detail!.start / 3, size = slot.runs.reduce((n, [, count]) => n + count, 0);
  const pick = (index: ArrayLike<number>) => slot.runs.flatMap(([at, count]) => Array.from({ length: count }, (_, k) => index[at + k]));
  it('zdálky má nejvýš 250 trojúhelníků, zblízka plný model', () => {
    // kroužky mříže mají zvlášť podobu pro Ultra a pro ostatní úrovně
    expect(g.near!.filter((r) => r.ultra === undefined).length).toBe(1);
    expect(g.near!.filter((r) => r.ultra === true).length).toBe(g.near!.filter((r) => r.ultra === false).length);
    expect(g.far!.length).toBe(1);
    expect(size).toBeGreaterThan(100);
    expect(body).toBeLessThanOrEqual(250);
    expect(body + near.count / 3).toBeGreaterThan(1500);
  });
  it('podoba do dálky leží v těle domů a v dosahu detailů je prázdná', () => {
    const idx = new FarSlotIndex(g.far!, g.index), out = g.index.slice(), at = (d: number) => ({ x: near.x + d, y: near.y, z: near.z });
    for (const [start, count] of idx.runs) expect(start + count).toBeLessThanOrEqual(g.detail!.start);
    expect(idx.select(at(61), 60, out, true)).toBe(false);
    expect(idx.select(at(59), 60, out, true)).toBe(true);
    expect(new Set(pick(out)).size).toBe(slot.runs.length);
    expect(Array.from(out).filter((v, i) => v !== g.index[i]).length).toBeLessThanOrEqual(size);
    expect(idx.select(at(20), 60, out, true)).toBe(false);
    expect(idx.select(at(20), 60, out, false)).toBe(true); // podoba zblízka se nekreslí
    expect(out).toEqual(g.index);
  });
  it('obě podoby mají stejný obrys a líce podle normál', () => {
    const far = new Set(slot.runs.flatMap(([at, count]) => Array.from({ length: count }, (_, k) => at + k)));
    const box = (use: (i: number) => boolean) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; g.index.forEach((v, i) => { if (use(i)) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], g.position[v * 3 + k]); hi[k] = Math.max(hi[k], g.position[v * 3 + k]); } }); return [...lo, ...hi]; };
    const a = box((i) => !far.has(i)), b = box((i) => i < g.detail!.start);
    a.forEach((v, k) => expect(Math.abs(v - b[k])).toBeLessThan(0.16));
    const P = g.position, N = g.normal;
    for (let i = 0; i < g.index.length; i += 3) {
      const [p, q, r] = [0, 1, 2].map((k) => g.index[i + k] * 3), u = [0, 1, 2].map((k) => P[q + k] - P[p + k]), v = [0, 1, 2].map((k) => P[r + k] - P[p + k]);
      expect((u[1] * v[2] - u[2] * v[1]) * N[p] + (u[2] * v[0] - u[0] * v[2]) * N[p + 1] + (u[0] * v[1] - u[1] * v[0]) * N[p + 2]).toBeGreaterThan(-1e-5);
    }
  });
});

describe.each([['pojišťovna', 't_-1_-1.bin', INSURANCE_PORTAL, -1, -1], ['Richtrův dům', 't_-1_0.bin', RICHTER_PORTICO[0], -1, 0], ['Schierův dům', 't_-1_-1.bin', SCHIER_PORTAL, -1, -1]] as const)('celý kvadrant s římsami: %s', (_, file, id, tx, tz) => {
  const list = decodeTile(new Uint8Array(readFileSync('public/data/world/' + file)).buffer).buildings as BuildingRec[];
  const placed: PlacedBuilding[] = list.map((rec) => ({ rec, base: 6, top: 6 + rec.h }));
  markFreeEdges(placed);
  const quads = buildTileQuadrants(placed, () => false, tx * 500 + 250, tz * 500 + 250);
  const q = quads.findIndex((g) => g?.far), g = quads[q]!, start = g.detail!.start, original = g.index.slice(), slot = g.far!.find((f) => f.x === CENTRE.get(id))!;
  // zblízka se skryje každý portál v dosahu, v jednom kvadrantu jich může být víc
  const near = g.near!.find((r) => r.x === slot.x)!, buildings = new Buildings({ tileSize: 500 } as WorldManifest);
  buildings.addTile(`${tx},${tz}`, tx, tz, [], quads.map((x, k) => (k === q ? x : null)) as (GeoArrays | null)[]);
  const mesh = (buildings as unknown as { tiles: Map<string, { meshes: THREE.Mesh[] }> }).tiles.get(`${tx},${tz}`)!.meshes[0], geo = mesh.geometry, index = geo.index!;
  const look = (d: number): number => { buildings.updateLod(new THREE.Vector3(slot.x + d, slot.y, slot.z)); return geo.drawRange.count; };
  const body = () => Array.from(index.array.slice(0, start)), plain = Array.from(original.slice(0, start));
  it('z dálky se kreslí jen tělo s jednoduchým portálem, zblízka ho nahradí podrobný a římsy se vrátí', () => {
    expect(list.some((b) => b.id === id)).toBe(true);
    expect(g.near![0].start).toBeGreaterThan(start); // v kvadrantu jsou římsy
    for (let round = 0; round < 2; round++) {
      expect(look(600)).toBe(start);
      expect(body()).toEqual(plain);
      index.clearUpdateRanges(); // jako po nahrání do GPU
      expect(look(10)).toBeGreaterThanOrEqual(g.near![0].start + near.count);
      const now = body(), inSlot = (i: number) => g.far!.some(({ runs }) => runs.some(([at, count]) => i >= at && i < at + count));
      expect(now.every((v, i) => inSlot(i) || v === plain[i])).toBe(true);
      for (const [at] of slot.runs) expect(new Set(now.slice(at, at + 3)).size).toBe(1);
      // do GPU jde díl v těle i podrobný portál
      for (const [at, count] of slot.runs) expect(index.updateRanges).toContainEqual({ start: at, count });
      expect(index.updateRanges.some((r) => r.start === g.near![0].start)).toBe(true);
      expect(Array.from(index.array.slice(start, g.near![0].start))).toEqual(Array.from(original.slice(start, g.near![0].start)));
    }
  });
  it('z dálky se portál ořezává v pásech spolu s domy', () => {
    const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 4000);
    const draw = (px: number, y: number, tx: number): number => {
      look(600);
      cam.position.set(px, y, slot.z); cam.lookAt(tx, y, slot.z); cam.updateMatrixWorld();
      mesh.onBeforeRender({} as never, {} as never, cam, geo, buildings.material as never, null as never);
      const { count } = geo.drawRange;
      mesh.onAfterRender({} as never, {} as never, cam, geo, buildings.material as never, null as never);
      expect(geo.drawRange.count).toBe(start);
      return count;
    };
    // vodorovné střechy leží před prvním pásem a neořezávají se: ze země se přeskočí, shora zbudou jen ty pod okem
    const levels = g.capLevels!;
    expect(draw(slot.x + 600, 2, slot.x + 1200)).toBe(0);
    expect(draw(slot.x + 600, 40, slot.x + 1200)).toBe(levels.at(-1)!.end - (levels.filter((l) => l.y > 40).at(-1)?.end ?? 0));
    // portál patří do pásu podle polohy, ne až za poslední pás
    const last = g.strips!.at(-1)!;
    expect(last.end).toBe(start);
    expect(slot.runs.every(([at]) => g.strips!.some((s) => at >= s.start && at < s.end))).toBe(true);
  });
});
