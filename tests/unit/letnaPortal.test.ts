import { preparedTest } from '../lib/preparedTest';
// Dolní ústí Letenského tunelu nad vydanými daty: vozovka navazuje na podlahu trouby bez strmé rampy.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readRoads } from '../../tools/lib/road-files.mjs';
import { decodeTerrain, decodeTile, tileFile, unpackTerrainSync, unpackWorldSync } from '../../src/data/worldCodec.mjs';
import { RoadGraph } from '../../src/roads/RoadGraph';
import { fitLetnaPortalTerrain, fitLetnaTile, fitLetnaTunnel, LETNA_GRASS, LETNA_LEAD, LETNA_PORTAL_Y, LETNA_TUBE, fitLetnaPathGraph } from '../../src/roads/letnaPortal';
import { parkedLook } from '../../src/vehicles/StreetParking';
import { BODY_SPECS } from '../../src/vehicles/carSpecs';
import { Collision, type Seg } from '../../src/world/Collision';
import { portalFloorAt, applyPortalCoverProfiles, setPortalLead, Bore, LETNA_COVER, letnaCoverFaces, portalRoofAt } from '../../src/roads/tunnels';
import { letnaKeep, letnaCuts, tunnelMesh } from '../../src/roads/tunnelMesh';
import { addGroundPatch } from '../../src/world/groundPatch';
import { sampleHeight } from '../../src/world/heightfield';
import { BufferAttribute, BufferGeometry } from 'three';

const terrain = decodeTerrain(unpackTerrainSync(readFileSync('public/data/terrain.bin')));
const before = terrain.heights.slice();
fitLetnaPortalTerrain(terrain);
const roads = readRoads();
fitLetnaTunnel(roads);
const graph = new RoadGraph(roads);
setPortalLead(graph, LETNA_TUBE, 0, LETNA_LEAD.length, LETNA_LEAD.from);
const insets = applyPortalCoverProfiles(roads, [new Bore(LETNA_TUBE, graph)], (x, z) => sampleHeight(terrain, x, z), graph);
const tunnel = new Bore(LETNA_TUBE, graph);
tunnel.portalInsets = insets.get(LETNA_TUBE)!;
const { axis, halfWidth } = tunnel;

/** výška kresleného terénu: trojúhelníky a–d–c a a–c–b jako v buildClipmapGeometry */
function drawnHeight(x: number, z: number): number {
  const fx = (x - terrain.x0) / terrain.cell, fz = (z - terrain.z0) / terrain.cell, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const h = (a: number, b: number) => terrain.heights[b * terrain.nx + a];
  return v > u ? h(i, j) * (1 - v) + h(i, j + 1) * (v - u) + h(i + 1, j + 1) * u : h(i, j) * (1 - u) + h(i + 1, j) * (u - v) + h(i + 1, j + 1) * v;
}

describe('dolní ústí Letenského tunelu', () => {
  const p = axis.at(-1)!, q = axis.at(-2)!, l = Math.hypot(p.x - q.x, p.z - q.z), ox = (p.x - q.x) / l, oz = (p.z - q.z) / l;
  const at = (out: number, side: number) => sampleHeight(terrain, p.x + ox * out - oz * side, p.z + oz * out + ox * side);

  it('vozovka u průčelí leží na podlaze trouby po celé šířce', () => {
    expect(p.y).toBe(LETNA_PORTAL_Y);
    for (const side of [-halfWidth, 0, halfWidth]) for (const out of [0, 2, 4]) expect(at(out, side)).toBeCloseTo(p.y, 1);
  });
  it('příjezd od nábřeží nemá přes 20 %', () => {
    for (let out = 0; out < 16; out++) expect(Math.abs(at(out + 1, 0) - at(out, 0))).toBeLessThan(0.2);
  });
  it('trouba klesá plynule, nejvýš o 11 %, a navazuje na severní příjezd', () => {
    expect(axis[0].y).toBeCloseTo(41.8, 1);
    for (let i = 1; i < axis.length; i++) {
      const slope = (axis[i - 1].y - axis[i].y) / Math.hypot(axis[i].x - axis[i - 1].x, axis[i].z - axis[i - 1].z);
      expect(slope).toBeGreaterThan(-0.01); expect(slope).toBeLessThan(0.11);
    }
  });
  it('severní zářez má zábradlí po obou stranách a nad portálem souvislou kolizi', () => {
    let guards: Seg[] = [];
    const mesh = tunnelMesh(tunnel, (x, z) => sampleHeight(terrain, x, z), undefined, { onGuards: (s) => { guards = s; } });
    const collision = new Collision({ bbox: { minX: 0, maxX: 500, minZ: -1500 } } as never, { walls: [] } as never);
    collision.addSegs('letna:guards', guards);
    const across = guards.at(-1)!;
    expect(Math.hypot(across.bx - across.ax, across.bz - across.az)).toBeGreaterThan(2 * halfWidth);
    const n = (guards.length - 1) / 2;
    expect(guards[n - 1].bx).toBe(across.ax);
    expect(guards[2 * n - 1].bx).toBe(across.bx);
    const floor = portalFloorAt([tunnel]);
    for (const g of guards) {
      expect(g.top - sampleHeight(terrain, g.ax, g.az)).toBeCloseTo(1.1);
      expect(g.base).toBeLessThan(sampleHeight(terrain, g.ax, g.az));
      const len = Math.hypot(g.bx - g.ax, g.bz - g.az);
      for (let d = 0; d < len; d += 0.2) {
        const x = g.ax + (g.bx - g.ax) * d / len, z = g.az + (g.bz - g.az) * d / len;
        const y = sampleHeight(terrain, x, z);
        expect(collision.resolve(x, z, 0.3, y).hit).toBe(true);
        expect(collision.resolve(x, z, 0.3, y - 5).hit).toBe(false);
        expect(floor(x, z), `pata v zářezu ${x},${z}`).toBeUndefined();
      }
    }
    const { position, section } = mesh.geometry.attributes;
    // Obě boční zdi mají souvislé staničení pro vazbu kamenů. Obruba
    // dosahuje od zábradlí až nad líc zdi, bez odkrytého asfaltu.
    const masonry: number[] = [], concrete: number[] = [];
    for (let i = 0; i < section.count; i++) {
      if (section.getZ(i) === 3.75) masonry.push(i);
      if (section.getZ(i) === 4) concrete.push(i);
    }
    for (let j = 0; j < 2; j++) {
      let previous = -1;
      for (const g of guards.slice(j * n, (j + 1) * n)) {
        const dx = g.bx - g.ax, dz = g.bz - g.az, len = Math.hypot(dx, dz);
        const inward = (j ? 1 : -1) / len;
        const near = (i: number, offset: number) => Math.hypot(position.getX(i) - g.ax + dz * inward * offset,
          position.getZ(i) - g.az - dx * inward * offset) < 0.04;
        const wall = masonry.find(i => near(i, 0.48));
        expect(wall).toBeDefined();
        expect(section.getX(wall!)).toBeGreaterThan(previous);
        previous = section.getX(wall!);
        for (const offset of [0.50, -0.24]) expect(concrete.some(i => near(i, offset)
          && Math.abs(position.getY(i) - (g.top - 1.1 + 0.12)) < 0.01)).toBe(true);
      }
    }
    expect(mesh.geometry.index!.count / 3).toBeLessThan(8000);
    mesh.geometry.dispose();
  });
  it('zaparkované vozy vedle horního ústí nepřečnívají přes hranu zářezu', () => {
    const cars = decodeTile(unpackWorldSync(readFileSync(`public/data/world/${tileFile(0, -3)}`))).cars!;
    const floor = portalFloorAt([tunnel]);
    let checked = 0;
    for (let i = 0; i < cars.length; i += 3) {
      const x = cars[i], z = cars[i + 1], h = cars[i + 2];
      if (Math.hypot(x - axis[0].x, z - axis[0].z) > 70 || floor(x, z) !== undefined) continue;
      const { width, length } = BODY_SPECS[parkedLook(x, z).body];
      checked++;
      for (const a of [-length / 2, 0, length / 2]) for (const b of [-width / 2, width / 2]) {
        expect(floor(x + a * Math.sin(h) + b * Math.cos(h), z + a * Math.cos(h) - b * Math.sin(h)), `vůz ${x},${z}`).toBeUndefined();
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
  it('klenba nevystupuje nad příčnou vozovku Nad Štolou ani u jejích okrajů (#1599)', () => {
    const roof = portalRoofAt([tunnel]);
    // Od čela nesmí klenba vykouknout ani v chodníku před ulicí.
    const [p, q] = axis, length = Math.hypot(q.x - p.x, q.z - p.z);
    for (let d = tunnel.portalInsets[0] + 0.1; d <= LETNA_LEAD.length + 9; d += 0.25) {
      const x = p.x + (q.x - p.x) * d / length, z = p.z + (q.z - p.z) * d / length;
      expect(roof(x, z)).toBeLessThan(sampleHeight(terrain, x, z));
    }
    let samples = 0;
    for (let s = 0; s <= 19; s += 0.25) for (const offset of [-3.25, 0, 3.25]) {
      const x = 84.3 + 0.961 * s + 0.277 * offset, z = -1168.4 - 0.277 * s + 0.961 * offset;
      const y = roof(x, z);
      if (y === undefined) continue;
      samples++;
      expect(y).toBeLessThan(sampleHeight(terrain, x, z));
    }
    expect(samples).toBeGreaterThan(100);
  });
  preparedTest('cyklostezka nad průčelím klesá plynule, drží se mapy a graf chodců vede po ní', 4, function* () {
    const load = () => decodeTile(unpackWorldSync(readFileSync(`public/data/world/${tileFile(0, -2)}`)));
    const old = load(), tile = load(), path = (t: typeof tile) => t.roads.find((r) => r.id === 1025620292)!.p;
    yield;
    fitLetnaTile(tile);
    const a = path(old), b = path(tile), y: number[] = [];
    let turn = 0;
    expect([...b].filter((v, i) => v !== a[i])).toHaveLength(14);
    for (let i = 0; i + 3 < b.length; i += 2) {
      const dx = b[i + 2] - b[i], dz = b[i + 3] - b[i + 1], n = Math.max(1, Math.round(Math.hypot(dx, dz)));
      if (b[i] < 330 || b[i] > 440) continue;
      for (let k = 0; k < n; k++) {
        const x = b[i] + dx * k / n, z = b[i + 1] + dz * k / n;
        y.push(drawnHeight(x, z));
        expect(Math.abs(sampleHeight(terrain, x, z) - y.at(-1)!)).toBeLessThan(1.4);
      }
      if (b[i] > 335) turn = Math.max(turn, Math.abs(Math.atan2(dz, dx) - Math.atan2(b[i + 1] - b[i - 1], b[i] - b[i - 2])));
      // nejkratší vzdálenost k původní trase z OSM
      let off = Infinity;
      for (let j = 0; j + 3 < a.length; j += 2) {
        const ux = a[j + 2] - a[j], uz = a[j + 3] - a[j + 1], t = Math.max(0, Math.min(1, ((b[i] - a[j]) * ux + (b[i + 1] - a[j + 1]) * uz) / (ux * ux + uz * uz)));
        off = Math.min(off, Math.hypot(a[j] + ux * t - b[i], a[j + 1] + uz * t - b[i + 1]));
      }
      expect(off).toBeLessThan(5);
    }
    for (let i = 1; i < y.length; i++) expect(Math.abs(y[i] - y[i - 1])).toBeLessThan(0.34);
    // žádná prohlubeň: trasa nikde nevystoupá víc než o metr nad předchozí minimum
    let low = Infinity;
    for (const v of y) { low = Math.min(low, v); expect(v - low).toBeLessThan(1); }
    expect(turn).toBeLessThan(0.44);
    yield;
    const raw = readRoads(), d = readRoads();
    yield;
    fitLetnaPathGraph(d);
    expect(d.shape.filter((v, i) => v !== raw.shape[i])).toHaveLength(14);
    const changed = [...d.edges.len.keys()].filter((e) => d.edges.len[e] !== raw.edges.len[e]), graph = new RoadGraph(d);
    yield;
    expect(changed.length).toBeGreaterThan(0);
    for (const e of changed) {
      let len = 0;
      graph.forEachSeg(e, (x, z, bx, bz) => { len += Math.hypot(bx - x, bz - z); });
      expect(d.edges.len[e]).toBeCloseTo(len, 2); expect(Math.abs(len - raw.edges.len[e])).toBeLessThan(2.5);
    }
  });
  it('zásyp za průčelím zakryje výřez terénu a navazuje na stráň i v kolizích', () => {
    const bore = new Bore(LETNA_TUBE, new RoadGraph(roads)), roof = portalRoofAt([bore]), h = (x: number, z: number) => sampleHeight(terrain, x, z);
    const [x, z] = [p.x - ox * 1, p.z - oz * 1];
    expect(roof(x, z)! - p.y).toBeCloseTo(6.55, 1);
    const [cut] = letnaCuts(bore, h).slice(-1), depth = Math.hypot(cut[2] - p.x, cut[3] - p.z);
    expect(depth).toBeLessThan(LETNA_COVER.length);
    // na konci výřezu je zásyp nejvýš 0,6 m od terénu, za ním už pod ním
    expect(Math.abs(roof(cut[2], cut[3])! - h(cut[2], cut[3]))).toBeLessThan(0.6);
    expect(roof(p.x - ox * 10.9, p.z - oz * 10.9)!).toBeLessThan(at(-10.9, 0) + 0.1);
  });
  it('povrch zásypu kreslí terén: leží na kolizích, míří nahoru a svah z něj vystupuje bez spáry', () => {
    const bore = new Bore(LETNA_TUBE, new RoadGraph(roads)), faces = letnaCoverFaces(bore), corners = faces[0], keep = letnaKeep(bore), roof = portalRoofAt([bore]);
    const h = (x: number, z: number) => sampleHeight(terrain, x, z), mid = corners[0].map((_, i) => corners.reduce((s, c) => s + c[i] / 4, 0));
    expect(roof(mid[0], mid[2])!).toBeCloseTo(mid[1], 1);
    // výřez vynechává jen terén pod zásypem; na jeho konci už je svah buď pod zásypem, nebo se nevyřezává
    expect(keep).toBeLessThan(Math.min(...corners.map((c) => c[1])));
    expect(keep).toBeGreaterThan(LETNA_PORTAL_Y + 5);
    for (const [x, y, z] of corners.slice(2)) expect(h(x, z)).toBeGreaterThan(y - 0.6);
    const base = new BufferGeometry();
    for (const name of ['position', 'normal', 'aMorph']) base.setAttribute(name, new BufferAttribute(new Float32Array(9), 3));
    base.setIndex([0, 1, 2]); base.userData.levelEnd = [3];
    const g = addGroundPatch(base, [corners], 320, -960, 2), at = (i: number, k: number) => g.attributes.position.getComponent(i, k);
    expect([...g.index!.array]).toEqual([3, 4, 5, 3, 5, 6, 0, 1, 2]);
    expect(g.userData.levelEnd).toEqual([9]);
    for (let i = 3; i < 7; i++) {
      const [x, y, z] = [at(i, 0) * 2 + 320, at(i, 1), at(i, 2) * 2 - 960];
      expect(corners.some((c) => Math.hypot(c[0] - x, c[1] - y, c[2] - z) < 0.01)).toBe(true);
      expect(g.attributes.normal.getY(i)).toBeGreaterThan(0.9); expect(g.attributes.aMorph.getZ(i)).toBe(-1);
    }
  });
  it('za průčelím ani za křídly není jáma a obvod zásypu nevisí nad terénem', () => {
    const roof = portalRoofAt([new Bore(LETNA_TUBE, new RoadGraph(roads))]);
    const world = (u: number, s: number) => [p.x - ox * s - u * oz, p.z - oz * s + u * ox] as const;
    const top = (u: number, s: number) => { const [x, z] = world(u, s); return Math.max(drawnHeight(x, z), roof(x, z) ?? -99) - p.y; };
    // za korunou průčelí je po celé šířce zem, svah odtud stoupá bez schodů
    for (let u = -9.8; u <= 9.8; u += 0.4) for (let s = 0.2; s < 14; s += 0.4) {
      expect(top(u, s), `${u} ${s}`).toBeGreaterThan(5.4);
      expect(Math.abs(top(u, s + 0.4) - top(u, s)), `krok ${u} ${s}`).toBeLessThan(0.9);
    }
    const step: string[] = [];
    for (const side of [-1, 1]) for (let u = 10; u < 22; u += 0.4) for (let s = -4; s < 14; s += 0.4) {
      if (s < 0 && (u - 10) / 2 < -s / 5 + 0.25) continue; // před křídlem
      const d = Math.max(Math.abs(top(side * u, s + 0.4) - top(side * u, s)), Math.abs(top(side * (u + 0.4), s) - top(side * u, s)));
      if (d > 1) step.push(`${(side * u).toFixed(1)}/${s.toFixed(1)}:${d.toFixed(1)}`);
    }
    expect(step).toEqual([]);
  });
  it('zatravněný půdorys pokrývá zásyp i konec silnice a začíná v průčelí', () => {
    const local = (x: number, z: number) => [(x - p.x) * -ox + (z - p.z) * -oz, (x - p.x) * oz - (z - p.z) * ox];
    const ring = [0, 2, 4, 6].map((i) => local(LETNA_GRASS[i], LETNA_GRASS[i + 1]));
    for (const i of [0, 3]) expect(Math.abs(ring[i][0])).toBeLessThan(0.15);
    for (const i of [1, 2]) expect(ring[i][0]).toBeGreaterThan(8.5);
    for (const [, side] of ring) expect(Math.abs(side)).toBeGreaterThan(halfWidth + 2);
  });
  it('síť tunelu už vlastní trávu nemá', () => {
    const g = tunnelMesh(new Bore(LETNA_TUBE, new RoadGraph(roads)), (x, z) => sampleHeight(terrain, x, z)).geometry;
    for (let i = 0; i < g.attributes.section.count; i++) expect(g.attributes.section.getZ(i)).not.toBe(4);
  });
  it('mění jen uzly u průčelí a jen dolů', () => {
    const changed = [...terrain.heights.keys()].filter((i) => terrain.heights[i] !== before[i]);
    expect(changed.length).toBe(8);
    for (const i of changed) expect(terrain.heights[i]).toBeLessThan(before[i]);
  });
});
