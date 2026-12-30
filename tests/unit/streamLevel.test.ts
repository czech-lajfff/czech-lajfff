// Šárecký potok klesá s údolím, rybníky zůstávají vodorovné (#1368).
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { createWater } from '../../src/world/Environment';
import { sampleHeight, waterLevelOf } from '../../src/world/heightfield';
import { groundWaterSampler, SHALLOW } from '../../src/world/groundWater';
import { readRiver } from '../../tools/lib/river-files.mjs';
import { RiverMask } from '../../src/world/river';
import { toLocal } from '../../src/geo/proj';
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
  it('cullShore vybírá u ležících rybníků jemné nebo úsporné dálkové dělení podle vzdálenosti a výšky, bez díry pod terénem', () => {
    const slope = (x: number) => 100 + x / 10;
    const bumped = (x: number, z: number) => slope(x) + Math.max(0, 0.6 - Math.hypot(x - 20, z - 20) / 8);
    const area = { id: 1, k: 'water' as const, p: Float32Array.from(pond), holes: [] };
    const river = new RiverMask([], null, { minX: -100, minZ: -100, maxX: 100, maxZ: 100 });
    const water = createWater([area], () => 102.25, river, { bridges: [], floorAt: bumped, drawnHeightAt: bumped, deckAt: () => undefined } as never);
    const pos = water.mesh.geometry.getAttribute('position'), idx = water.mesh.geometry.getIndex()!;
    const fullTris = water.mesh.geometry.drawRange.count / 3;
    expect(fullTris).toBeGreaterThan(2);

    const triYAt = (start: number, count: number, px: number, pz: number): number | null => {
      for (let i = start; i < start + count; i += 3) {
        const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
        const ax = pos.getX(i0), az = pos.getZ(i0), bx = pos.getX(i1), bz = pos.getZ(i1), cx = pos.getX(i2), cz = pos.getZ(i2);
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
        if (Math.abs(d) <= 1e-12) continue;
        const u = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d;
        const v = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
        const w = 1 - u - v;
        if (u >= -1e-5 && v >= -1e-5 && w >= -1e-5) return u * pos.getY(i0) + v * pos.getY(i1) + w * pos.getY(i2);
      }
      return null;
    };

    // zblízka: plné dělení
    water.cullShore(new THREE.Vector3(20, 105, 20));
    expect(water.mesh.geometry.drawRange.count / 3).toBe(fullTris);

    // daleko na zemi (> 700 + rad): dálková podoba (rybník nezmizí a ušetří trojúhelníky)
    water.cullShore(new THREE.Vector3(1000, 105, 20));
    const farCount = water.mesh.geometry.drawRange.count;
    const farTris = farCount / 3;
    expect(farTris).toBeGreaterThan(0);
    expect(farTris).toBeLessThan(fullTris);

    // ověření krytí a převýšení v ploše včetně středu hrbolu (20, 20)
    const centerY = triYAt(0, farCount, 20, 20);
    expect(centerY).not.toBeNull();
    expect(centerY!, 'hrbol uprostřed nesmí vyčnívat nad hladinu').toBeGreaterThanOrEqual(bumped(20, 20) - 1e-4);
    expect(centerY! - (bumped(20, 20) + STREAM_ABOVE), 'převýšení nad jemnou nejvýš 1 m').toBeLessThanOrEqual(1.0 + 1e-4);
    for (let x = 2; x <= 38; x += 3) for (let z = 2; z <= 38; z += 3) {
      const yFar = triYAt(0, farCount, x, z);
      expect(yFar, `chybí voda v (${x},${z})`).not.toBeNull();
      expect(yFar!, `pod zemí v (${x},${z})`).toBeGreaterThanOrEqual(bumped(x, z) - 0.02);
      expect(yFar! - (bumped(x, z) + STREAM_ABOVE), `nad jemnou > 1 m v (${x},${z})`).toBeLessThanOrEqual(1.0 + 1e-4);
    }

    // stejné oko po rychlé otočce o 180°: beze změny, bez probliknutí
    water.cullShore(new THREE.Vector3(1000, 105, 20));
    expect(water.mesh.geometry.drawRange.count / 3).toBe(farTris);

    // z letadla ve výšce 350 m se dosah rozšíří o eye.y (700 + 350 + rad > 980)
    water.cullShore(new THREE.Vector3(1000, 350, 20));
    expect(water.mesh.geometry.drawRange.count / 3).toBe(fullTris);
  });
  it('všech 95 skutečných ležících rybníků drží dálkovou hladinu nad terénem a nejvýš 1 m nad jemnou', () => {
    const river = new RiverMask(base.water, readRiver(), base.bbox);
    const emptyRiver = new RiverMask([], null, base.bbox);
    let checked = 0, worstOver = -Infinity, worstUnder = Infinity, totalFine = 0, totalFar = 0;
    for (const a of base.water) {
      if (a.k !== 'water' || streamLevel(a, terrain)) continue;
      const flat = waterLevelOf(a, terrain, false);
      const lie = hoverLevel(a.p, flat, land, (x, z) => river.pool(x, z));
      if (!lie) continue;
      checked++;
      const water = createWater([a], () => flat, emptyRiver, { bridges: [], floorAt: land, drawnHeightAt: land, deckAt: () => undefined } as never);
      const pos = water.mesh.geometry.getAttribute('position'), idx = water.mesh.geometry.getIndex()!;
      const fineCount = water.mesh.geometry.drawRange.count;
      const fineTris: { ax: number; az: number; bx: number; bz: number; cx: number; cz: number; ya: number; yb: number; yc: number }[] = [];
      for (let i = 0; i < fineCount; i += 3) {
        const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
        fineTris.push({
          ax: pos.getX(i0), az: pos.getZ(i0), ya: pos.getY(i0),
          bx: pos.getX(i1), bz: pos.getZ(i1), yb: pos.getY(i1),
          cx: pos.getX(i2), cz: pos.getZ(i2), yc: pos.getY(i2),
        });
      }
      water.cullShore(new THREE.Vector3(a.p[0] + 5000, 100, a.p[1]));
      const farCount = water.mesh.geometry.drawRange.count;
      totalFine += fineCount / 3;
      totalFar += farCount / 3;
      const farTris: typeof fineTris = [];
      for (let i = 0; i < farCount; i += 3) {
        const i0 = idx.getX(i), i1 = idx.getX(i + 1), i2 = idx.getX(i + 2);
        farTris.push({
          ax: pos.getX(i0), az: pos.getZ(i0), ya: pos.getY(i0),
          bx: pos.getX(i1), bz: pos.getZ(i1), yb: pos.getY(i1),
          cx: pos.getX(i2), cz: pos.getZ(i2), yc: pos.getY(i2),
        });
      }
      const farY = (px: number, pz: number): number | null => {
        for (const t of farTris) {
          const d = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz);
          if (Math.abs(d) <= 1e-12) continue;
          const u = ((t.bz - t.cz) * (px - t.cx) + (t.cx - t.bx) * (pz - t.cz)) / d;
          const v = ((t.cz - t.az) * (px - t.cx) + (t.ax - t.cx) * (pz - t.cz)) / d;
          const w = 1 - u - v;
          if (u >= -1e-4 && v >= -1e-4 && w >= -1e-4) return u * t.ya + v * t.yb + w * t.yc;
        }
        // zaokrouhlení float32 na tenkém okraji trojúhelníku (|coord * d| <= 0,05 m² ~ vzdálenost < 2 mm)
        for (const t of farTris) {
          const d = (t.bz - t.cz) * (t.ax - t.cx) + (t.cx - t.bx) * (t.az - t.cz);
          if (Math.abs(d) <= 1e-12) continue;
          const u = ((t.bz - t.cz) * (px - t.cx) + (t.cx - t.bx) * (pz - t.cz)) / d;
          const v = ((t.cz - t.az) * (px - t.cx) + (t.ax - t.cx) * (pz - t.cz)) / d;
          const w = 1 - u - v;
          const tol = 0.05 / Math.abs(d);
          if (u >= -tol && v >= -tol && w >= -tol && Math.min(u, v, w) >= -0.02) {
            const cu = Math.max(0, u), cv = Math.max(0, v), cw = Math.max(0, w), s = cu + cv + cw;
            return (cu * t.ya + cv * t.yb + cw * t.yc) / s;
          }
        }
        return null;
      };
      // Kontrola spojitosti v dálkové síti: všechny sdílené vrcholy mají stejnou výšku a nikde není T-spoj.
      const vHeights = new Map<string, number>();
      const vKey = (x: number, z: number) => `${x.toFixed(3)},${z.toFixed(3)}`;
      const edgeVerts: [number, number, number, number, string, string][] = [];
      const uniqVerts: [number, number, string][] = [];
      const seenV = new Set<string>();
      for (const t of farTris) {
        const vs: [number, number, number][] = [[t.ax, t.az, t.ya], [t.bx, t.bz, t.yb], [t.cx, t.cz, t.yc]];
        for (const [vx, vz, vy] of vs) {
          const k = vKey(vx, vz);
          const prev = vHeights.get(k);
          if (prev !== undefined) expect(Math.abs(prev - vy), `rybník ${a.id} výškový schod ve vrcholu ${k}`).toBeLessThanOrEqual(1e-4);
          else vHeights.set(k, vy);
          if (!seenV.has(k)) { seenV.add(k); uniqVerts.push([vx, vz, k]); }
        }
        for (let e = 0; e < 3; e++) {
          const p0 = vs[e], p1 = vs[(e + 1) % 3];
          edgeVerts.push([p0[0], p0[1], p1[0], p1[1], vKey(p0[0], p0[1]), vKey(p1[0], p1[1])]);
        }
      }
      for (const [ex0, ez0, ex1, ez1, k0, k1] of edgeVerts) {
        const dx = ex1 - ex0, dz = ez1 - ez0, l2 = dx * dx + dz * dz;
        if (l2 < 1e-6) continue;
        const len = Math.sqrt(l2);
        for (const [vx, vz, vk] of uniqVerts) {
          if (vk === k0 || vk === k1) continue;
          const px = vx - ex0, pz = vz - ez0, u = (px * dx + pz * dz) / l2;
          if (u > 1e-3 && u < 1 - 1e-3) {
            const dist = Math.abs(px * dz - pz * dx) / len;
            expect(dist, `rybník ${a.id} má T-spoj ve vrcholu ${vk} na hraně ${k0}|${k1}`).toBeGreaterThan(1e-3);
          }
        }
      }
      for (const ft of fineTris) {
        const pts: [number, number][] = [
          [ft.ax, ft.az], [ft.bx, ft.bz], [ft.cx, ft.cz],
          [(ft.ax + ft.bx + ft.cx) / 3, (ft.az + ft.bz + ft.cz) / 3],
          [(ft.ax + ft.bx) / 2, (ft.az + ft.bz) / 2],
          [(ft.bx + ft.cx) / 2, (ft.bz + ft.cz) / 2],
          [(ft.cx + ft.ax) / 2, (ft.cz + ft.az) / 2],
        ];
        for (const [px, pz] of pts) {
          const yf = lie(px, pz);
          const yFar = farY(px, pz);
          expect(yFar, `rybník ${a.id} nemá dálkovou hladinu v (${px.toFixed(1)}, ${pz.toFixed(1)})`).not.toBeNull();
          const diff = yFar! - yf;
          if (diff > worstOver) worstOver = diff;
          if (diff < worstUnder) worstUnder = diff;
          expect(diff, `rybník ${a.id} převýšení > 1 m`).toBeLessThanOrEqual(1.0 + 1e-4);
          expect(diff, `rybník ${a.id} pod terénem`).toBeGreaterThanOrEqual(-STREAM_ABOVE - 1e-4);
        }
      }
    }
    console.log(`ověřeno ležících rybníků: ${checked}, fine ${totalFine} → far ${totalFar} (úspora ${totalFine - totalFar}), diff [${worstUnder.toFixed(3)}, ${worstOver.toFixed(3)}] m`);
    expect(checked).toBe(95);
  }, 30_000);
  it('na skutečných datech ušetří v old, mala i petrin přes 3,5 tisíce trojúhelníků v jednom meshi', () => {
    const river = new RiverMask(base.water, readRiver(), base.bbox);
    const emptyRiver = new RiverMask([], null, base.bbox);
    const realPonds = base.water.filter((a) => {
      if (a.k !== 'water' || streamLevel(a, terrain)) return false;
      const flat = waterLevelOf(a, terrain, false);
      return hoverLevel(a.p, flat, land, (x, z) => river.pool(x, z)) !== null;
    });
    const water = createWater(realPonds, (a) => waterLevelOf(a, terrain, false), emptyRiver, { bridges: [], floorAt: land, drawnHeightAt: land, deckAt: () => undefined } as never);
    const allFine = water.mesh.geometry.drawRange.count / 3;
    const saved: Record<string, number> = {};
    for (const [name, lat, lon] of [['old', 50.08745, 14.42095], ['mala', 50.0883, 14.4043], ['petrin', 50.0835, 14.3985]] as const) {
      const [x, z] = toLocal(lat, lon);
      water.cullShore(new THREE.Vector3(x, land(x, z) + 2, z));
      const drawn = water.mesh.geometry.drawRange.count / 3;
      saved[name] = allFine - drawn;
      expect(saved[name], name).toBeGreaterThanOrEqual(3500);
    }
    console.log('úspora trojúhelníků v old/mala/petrin:', JSON.stringify(saved));
  }, 30_000);
});
