import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain, decodeTile, tileFile } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import { Bridges } from '../../src/world/Bridges';
import { CANAL_BOX, canalInset, CANAL_CUT, canalLadders, canalOf, canalTexel, exactCanal, groundBefore, inCanal, packCanal, raiseBanks } from '../../src/world/canal';
import { canalGeometry } from '../../src/world/canalMesh';
import { sampleHeight, waterLevelOf } from '../../src/world/heightfield';
import { highFoot } from '../../src/world/roofHeights';
import { RiverMask } from '../../src/world/river';
import { noiseData, Terrain } from '../../src/world/Terrain';
import { sinkWeirHumps, weirWalls } from '../../src/world/weirWalls';
import { readRiver } from '../../tools/lib/river-files.mjs';

const DATA = 'public/data/', base = decodeBase(readFileSync(DATA + 'world/base.bin')), old = decodeTerrain(readFileSync(DATA + 'terrain.bin'));
const data = { ...old, heights: old.heights.slice() }, canal = canalOf(base.water)!, was = raiseBanks(data, canal, base.water);
// stejné pořadí jako ve hře (Game.ts)
const river = new RiverMask(base.water, readRiver(), base.bbox), weirs = weirWalls(base.water, river);
exactCanal(canal, river);
sinkWeirHumps(data, river, weirs);
const terrain = new Terrain(data, base.bbox, river, 1);
terrain.setCanal(canal);
const houses = [-3, -2, -1].flatMap((tx) => [-1, 0, 1].map((tz) => `${DATA}world/${tileFile(tx, tz)}`)).filter(existsSync)
  .flatMap((f) => decodeTile(readFileSync(f)).buildings).filter((b) => b.p[0] > -1100 && b.p[0] < -880 && b.p[1] > 0 && b.p[1] < 620);
const inHouse = (x: number, z: number) => houses.some((b) => pointInRing(x, z, b.p) && !b.holes?.some((h) => pointInRing(x, z, h)));
/** body po metru podél břehů: [x, z, normála na břeh] */
const shore = canal.edges.flatMap((e) => {
  const n = Math.max(1, Math.round(Math.hypot(e.bx - e.ax, e.bz - e.az)));
  return Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; return [e.ax + (e.bx - e.ax) * t, e.az + (e.bz - e.az) * t, e.nx, e.nz]; });
});

describe('koryto Čertovky u Kampy', () => {
  it('data obrys mají a soubor s výškami se nemění', () => {
    expect(canal.edges.length).toBeGreaterThan(50);
    expect(was.size).toBeGreaterThan(100);
    expect(createHash('sha256').update(readFileSync(DATA + 'terrain.bin')).digest('hex')).toMatch(/^77835c0e/);
    expect(canalOf(base.water.filter((a) => a.id !== 19221))).toBeNull();
  });

  it('uvnitř obrysu je všude voda a dno dost hluboko', () => {
    let n = 0;
    for (let z = 12; z < 590; z += 3) for (let x = -1049; x < -904; x += 3) {
      if (!inCanal(canal, x, z)) continue;
      n++;
      expect(river.pool(x, z), `${x},${z}`).toBeGreaterThan(0);
      expect(terrain.heightAt(x, z), `${x},${z}`).toBeLessThan(terrain.waterLevelNear(x, z) - 2);
    }
    expect(n).toBeGreaterThan(400);
  });

  it('ani v drobném zubu obrysu nečouhá terén před líc zdi', () => {
    let out = 0;
    for (const e of canal.edges) {
      const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
      for (let s = 0; s <= len; s += 0.1) {
        const x = e.ax + (e.bx - e.ax) * s / len, z = e.az + (e.bz - e.az) * s / len;
        // 0,2 m = CANAL_CUT; u ústí za výřezem masky terén do vody klesá sám
        if (x < CANAL_BOX.maxX - 3 && z > CANAL_BOX.minZ + 2 && canalInset(canal, x - e.nx * 0.05, z - e.nz * 0.05) <= -0.2) out++;
      }
    }
    expect(out).toBe(0);
  });

  it('břeh je metr od vody suchý a nad hladinou, bez kopců a jam', () => {
    let steep = 0;
    for (const [x, z, nx, nz] of shore) {
      const a = [x + nx, z + nz], b = [x + nx * 5, z + nz * 5];
      if (canalInset(canal, a[0], a[1]) > -0.3 || z < 24 || z > 560 || a[0] > -916) continue; // ostrý roh; ústí do Vltavy, kde se břeh nezvedá
      expect(river.pool(a[0], a[1]), `${a}`).toBe(0);
      const y = terrain.heightAt(a[0], a[1]);
      expect(y, `${a}`).toBeGreaterThan(terrain.waterLevelNear(x, z) + 0.6);
      if (canalInset(canal, b[0], b[1]) < -0.3 && !river.pool(b[0], b[1]) && Math.abs(terrain.heightAt(b[0], b[1]) - y) > 0.8) steep++;
    }
    expect(steep).toBeLessThan(shore.length * 0.02);
  });

  it('do 1,5 m od stěn domů voda není, jen přímo v korytě pod zdí', () => {
    let walls = 0;
    for (const { p } of houses) for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, len = Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]);
      for (let s = 1; s < len; s += 2) {
        const x = p[i] + (p[j] - p[i]) * s / len, z = p[i + 1] + (p[j + 1] - p[i + 1]) * s / len;
        if (x > -930 || z < 24 || z > 560 || x < -1045 || inHouse(x + 0.2, z) && inHouse(x - 0.2, z)) continue;
        for (const side of [1, -1]) {
          const q = [x + (p[j + 1] - p[i + 1]) / len * 1.5 * side, z - (p[j] - p[i]) / len * 1.5 * side];
          if (inHouse(q[0], q[1]) || inCanal(canal, q[0], q[1])) continue;
          walls++;
          expect(river.pool(q[0], q[1]), `${q}`).toBe(0);
          expect(terrain.heightAt(q[0], q[1]), `${q}`).toBeGreaterThan(z < 145 ? 0.6 : 1.75);
        }
      }
    }
    expect(walls).toBeGreaterThan(200);
  });

  it('střechy domů a hladiny ploch se počítají z původních výšek', () => {
    const before = groundBefore(data, was), first = (x: number, z: number) => sampleHeight(old, x, z);
    for (const b of houses) expect(highFoot(b.p, before)).toBeCloseTo(highFoot(b.p, first), 4);
    for (const a of base.water.filter((w) => [19221, 156392957].includes(w.id)))
      expect(waterLevelOf(a, data, false, before)).toBeCloseTo(waterLevelOf(a, old, false), 1);
  });

  describe('mostky končí na dlažbě břehu bez schodu', () => {
    const bridges = new Bridges(base, terrain, null);
    it.each([27629454, 28702005, 28702063, 102252345, 102684606, 102684608])('mostek %i', id => {
      const { p } = base.bridges.find((b) => b.id === id)!, n = p.length;
      for (const [x, z, ix, iz] of [[p[0], p[1], p[2], p[3]], [p[n - 2], p[n - 1], p[n - 4], p[n - 3]]]) {
        const l = Math.hypot(x - ix, z - iz), qx = x + (x - ix) / l * 0.4, qz = z + (z - iz) / l * 0.4, deck = bridges.deckAt(qx, qz);
        expect(deck, `${id}`).not.toBeNull();
        const y = typeof deck === 'number' ? deck : (deck as unknown as { y: number }).y;
        expect(Math.abs(y - terrain.heightAt(qx, qz)), `${id}`).toBeLessThan(0.7);
      }
    });
  });

  it('zdi sahají od dlažby pod dno a okraj řezu kryje deska', () => {
    const geo = canalGeometry(canal, { bank: (x, z) => sampleHeight(data, x, z), level: (x, z) => terrain.waterLevelNear(x, z) });
    const p = geo.attributes.position, n = geo.attributes.normal;
    expect(p.count / 3).toBeLessThan(4000);
    for (let i = 0; i < p.count; i += 3) {
      const [ax, ay, az, bx, by, bz] = [1, 2].flatMap((k) => [p.getX(i + k) - p.getX(i), p.getY(i + k) - p.getY(i), p.getZ(i + k) - p.getZ(i)]);
      const dot = (ay * bz - az * by) * n.getX(i) + (az * bx - ax * bz) * n.getY(i) + (ax * by - ay * bx) * n.getZ(i);
      expect(dot).toBeGreaterThanOrEqual(-1e-6);
    }
  });

  it('dno pod jezem u mlýna nemá díru: skok mezi dlaždicemi zakrývá svislá stěna k nižší hladině', () => {
    const geo = canalGeometry(canal, { bank: (x, z) => sampleHeight(data, x, z), level: (x, z) => terrain.waterLevelNear(x, z) });
    const p = geo.attributes.position, n = geo.attributes.normal, floors = new Map<string, number>(), steps = new Set<string>();
    for (let i = 0; i < p.count; i += 6) {
      const at = [0, 1, 2, 3, 4, 5].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]), mid = [0, 1, 2].map((a) => (Math.min(...at.map((v) => v[a])) + Math.max(...at.map((v) => v[a]))) / 2);
      const wide = Math.max(...at.map((v) => v[0])) - Math.min(...at.map((v) => v[0]));
      if (n.getY(i) === 1 && at.every((v) => v[1] === at[0][1]) && wide === 5) floors.set(`${mid[0]},${mid[2]}`, at[0][1]);
      else if (n.getY(i) === 0 && Math.abs(n.getZ(i)) === 1 && wide === 5) steps.add(`${mid[0]},${mid[2]},${n.getZ(i)}`);
    }
    let drops = 0;
    for (const [key, y] of floors) for (const way of [-1, 1]) {
      const [x, z] = key.split(',').map(Number), low = floors.get(`${x},${z + 5 * way}`);
      if (low === undefined || low > y - 0.01) continue;
      drops++;
      expect(steps.has(`${x},${z + 2.5 * way},${way}`), key).toBe(true);
    }
    expect(drops).toBeGreaterThan(2);
  });

  it('za výřezem u severního ústí terén nevyčnívá z vody a výřez nezabere nábřeží Kampy', () => {
    const wet = (x: number, z: number) => base.water.some((a) => a.k === 'water' && pointInRing(x, z, a.p) && !a.holes?.some((h) => pointInRing(x, z, h)));
    for (let x = CANAL_BOX.maxX; x < CANAL_BOX.maxX + 12; x += 0.5) for (let z = CANAL_BOX.minZ; z < 60; z += 0.5)
      // jen u jižní zdi ústí: výškopis s krokem 10 m tam do metru od ní nese nízký břežní pás; jinde a dál od zdi je všude voda
      if (wet(x, z)) {
        const strip = x < -874 && z > 10 && z < 14.5 && ![[1, 0], [-1, 0], [0, 1], [0, -1]].every(([u, v]) => wet(x + u, z + v));
        expect(terrain.heightAt(x, z), `${x},${z}`).toBeLessThan(strip ? 0.4 : 0);
      }
    for (let x = -902.5; x < CANAL_BOX.maxX; x += 1) for (let z = 35; z < 440; z += 1) expect(inCanal(canal, x, z), `${x},${z}`).toBe(false);
  });

  it('u ústí leží břeh za krycí deskou nad hladinou, neprosvítá za ní voda', () => {
    const arms = base.water.filter((a) => a.k === 'water');
    let n = 0;
    for (const [x, z, nx, nz] of shore) for (const d of [0.6, 1, 1.5]) {
      const px = x + nx * d, pz = z + nz * d;
      if (z > 45 || arms.some((a) => pointInRing(px, pz, a.p) && !a.holes?.some((h) => pointInRing(px, pz, h)))) continue;
      n++;
      expect(terrain.heightAt(px, pz) - terrain.waterLevelAt(px, pz), `${px.toFixed(1)},${pz.toFixed(1)}`).toBeGreaterThan(0.2);
    }
    expect(n).toBeGreaterThan(200);
  });

  it('přes okraje výřezu je voda souvislá, lodě ústím proplují', () => {
    const arms = base.water.filter((a) => a.k === 'water'), plain = new RiverMask(base.water, readRiver(), base.bbox);
    // Mnoho bodů leží na stejném řádku. Průsečíky jako v pointInRing počítáme
    // pro každé přesné z jen jednou, bez zaokrouhlení nebo změny hranic ostrovů.
    const contains = (p: ArrayLike<number>) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) {
        x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]);
        z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]);
      }
      const rows = new Map<number, number[]>();
      return (x: number, z: number) => {
        if (x < x0 || x > x1 || z < z0 || z > z1) return false;
        let cuts = rows.get(z);
        if (!cuts) {
          cuts = [];
          for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
            const zi = p[i + 1], zj = p[j + 1];
            if ((zi > z) !== (zj > z)) cuts.push(((p[j] - p[i]) * (z - zi)) / (zj - zi) + p[i]);
          }
          rows.set(z, cuts);
        }
        let inside = false;
        for (const cut of cuts) if (x < cut) inside = !inside;
        return inside;
      };
    };
    const water = arms.map(a => ({ outline: contains(a.p), holes: a.holes?.map(contains) }));
    const wet = (x: number, z: number) => water.some(a => a.outline(x, z) && !a.holes?.some(h => h(x, z)));
    // dva metry od břehu, ať nerozhoduje hrubost rastru po 4 m
    const open = (x: number, z: number) => [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [1.5, 1.5], [1.5, -1.5], [-1.5, 1.5], [-1.5, -1.5]].every(([u, v]) => wet(x + u, z + v));
    let n = 0;
    const check = (x: number, z: number) => { if (plain.pool(x, z) && open(x, z)) { n++; expect(river.pool(x, z), `${x.toFixed(1)},${z.toFixed(1)}`).toBeGreaterThan(0); } };
    for (let z = 20; z <= 26; z += 0.1) for (let x = -906; x <= -880; x += 0.1) check(x, z);
    expect(n).toBeGreaterThan(3000);
    n = 0;
    for (const edge of [-960, -903, CANAL_BOX.maxX]) for (let z = 5; z < 597; z += 0.5) for (let x = edge - 2; x <= edge + 2; x += 0.1) check(x, z);
    for (const edge of [CANAL_BOX.minZ, 60, 430, CANAL_BOX.maxZ]) for (let x = -1052; x < -880; x += 0.5) for (let z = edge - 2; z <= edge + 2; z += 0.1) check(x, z);
    expect(n).toBeGreaterThan(5000);
  });

  it('v úžině mezi ústím a Vltavou je aspoň 5 m vody hluboké pro veslici', () => {
    const deep = (x: number, z: number) => river.isWater(x, z) && river.levelAt(x, z) - terrain.heightAt(x, z) >= 0.3;
    // vzdálenost k nejbližší mělčině, největší na příčném řezu
    const room = (x: number, z: number) => { for (let r = 0.25; r < 6; r += 0.25) for (let a = 0; a < 32; a++) if (!deep(x + Math.cos(a * Math.PI / 16) * r, z + Math.sin(a * Math.PI / 16) * r)) return r; return 6; };
    for (let s = -14; s <= 14; s += 0.5) {
      let best = 0;
      for (let t = -9; t <= 9; t += 0.25) { const x = -855 + (s * 0.9 - t * 0.44), z = -5 - (s * 0.44 + t * 0.9); if (deep(x, z)) best = Math.max(best, room(x, z)); }
      expect(best * 2, `řez ${s}`).toBeGreaterThanOrEqual(5);
    }
  });

  it('řez v alfě šumu země je stejný jako z celé masky a barvy šumu nemění', () => {
    const noise = noiseData(), was = noise.slice(), { x0, z0, nx, nz, data: mask } = canal.mask;
    packCanal(canal.mask, noise);
    for (let k = 0; k < noise.length; k++) if (k % 4 < 3 && noise[k] !== was[k]) throw new Error(`barva šumu ${k}`);
    const packed = (i: number, j: number) => { const k = canalTexel(i, j); return k < 0 ? 0 : noise[k * 4 + 3]; }, full = (i: number, j: number) => mask[j * nx + i];
    const cut = (at: (i: number, j: number) => number, u: number, v: number) => {
      const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
      return ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b) / 255 > Number(CANAL_CUT);
    };
    let n = 0, bad = 0;
    for (let v = 0.05; v < nz - 1; v += 0.25) for (let u = 0.05; u < nx - 1; u += 0.25) { const a = cut(full, u, v); if (a) n++; if (a !== cut(packed, u, v)) bad++; }
    expect(n * 0.0625).toBeGreaterThan(5000);
    expect(bad).toBe(0);
    expect([x0, z0]).toEqual([CANAL_BOX.minX, CANAL_BOX.minZ]);
  });

  it('plavec má z obou částí koryta žebřík na volný břeh', () => {
    const ladders = canalLadders(canal, (x, z) => terrain.heightAt(x, z), (x, z) => terrain.waterLevelNear(x, z));
    for (const l of ladders) {
      expect(river.pool(l.x + l.nx * 0.5, l.z + l.nz * 0.5)).toBeGreaterThan(0);
      for (const k of [-0.7, -1.5, 0.5]) expect(inHouse(l.x + l.nx * k, l.z + l.nz * k), `${l.x},${l.z}`).toBe(false);
      expect(l.top - l.ground).toBeGreaterThan(2);
      expect(l.top).toBeCloseTo(terrain.heightAt(l.x - l.nx * 0.7, l.z - l.nz * 0.7), 3);
    }
    expect(new Set(ladders.map((l) => river.pool(l.x + l.nx * 0.5, l.z + l.nz * 0.5))).size).toBe(2);
  });
});
