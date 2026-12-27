import { planBounds } from '../lib/planBounds';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeBase, decodeTerrain } from '../../src/data/worldCodec.mjs';
import { pointInRing } from '../../src/core/util';
import type { Collision } from '../../src/world/Collision';
import { sampleHeight } from '../../src/world/heightfield';
import type { LockWater } from '../../src/world/lockWater';
import { cutSegments, piecePool, RiverMask, splitByCuts, weirGeometry, type RiverData } from '../../src/world/river';
import { inLockCut, lockCut, lockSites } from '../../src/world/lockSites';
import { QUAY_FAR } from '../../src/world/quayCut';
import { RiverLocks } from '../../src/world/RiverLocks';
import { inWallCut, lockWalls, lowerUnder, sinkWeirHumps, wallCut, weirWalls } from '../../src/world/weirWalls';
import { weirWallGeometry } from '../../src/world/weirWallMesh';
import { readRiver } from '../../tools/lib/river-files.mjs';

const buf = (f: string) => { const b = readFileSync(`public/data/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe('jezy na Vltavě ve skutečných datech', () => {
  const world = decodeBase(buf('world/base.bin')), data = decodeTerrain(buf('terrain.bin'));
  const river = new RiverMask(world.water, readRiver() as RiverData, world.bbox), walls = weirWalls(world.water, river);
  const at = (x: number, z: number) => sampleHeight(data, x, z) - river.levelAt(x, z);

  it('na Karlově mostě se kreslí jen zdi Staroměstského jezu', () => {
    const all = weirWalls(world.water, river), segs: string[] = [];
    const locks = new RiverLocks([], { addSegs: (k: string) => segs.push(k) } as unknown as Collision, {} as LockWater, all), total = weirWallGeometry(all).attributes.position.count;
    const near = weirWallGeometry(all.filter((w) => Math.hypot(w.p[0] + 711, w.p[1] - 113) < 595)).attributes.position.count;
    locks.updateView(new Vector3(-711, 12, 113), 1);
    expect(locks.weirs.visible).toBe(true);
    expect(near).toBeLessThan(total * 0.6);
    expect(locks.weirs.geometry.drawRange.count).toBe(near);
    locks.updateView(new Vector3(-711, 12, 113), 100);
    expect(locks.weirs.geometry.drawRange).toEqual({ start: 0, count: total });
  });

  it('dno pod Staroměstským a Šítkovským jezem nevyčnívá z vody', () => {
    const humps = [[-854, 369], [-630, 1209], [-790, 1241], [-710, 281], [-830, 361]];
    for (const [x, z] of humps) expect(at(x, z), `${x}, ${z} před opravou`).toBeGreaterThan(0.1);
    expect(sinkWeirHumps(data, river, walls)).toBeGreaterThan(10);
    for (const [x, z] of [...humps, [-738, 330], [-738, 322]]) expect(sampleHeight(data, x, z), `${x}, ${z}`).toBeLessThan(river.levels[river.poolNear(x, z, 2)] - 0.8);
  });

  it('v propusti je jediný přepad a nad ním všude horní voda', () => {
    const segs = cutSegments(river.cuts), pool = (x: number, z: number) => {
      const out: number[][] = [];
      splitByCuts([x - 1, z - 1, x + 1, z - 1, x + 1, z + 1, x - 1, z + 1], segs, out);
      return [...new Set(out.map((p) => piecePool(river, p, segs)))].join();
    };
    for (const [x, z] of [[-750, 330], [-746, 328], [-744, 324], [-740, 320]]) expect(pool(x, z), `${x}, ${z}`).toBe('2');
    for (const [x, z] of [[-752, 322], [-748, 316], [-744, 312]]) expect(pool(x, z), `${x}, ${z}`).toBe('3');
    // koruna přepadu uvnitř propusti leží jen na jejím vlastním řezu
    const w = weirGeometry(river);
    for (let i = 0; i < w.length; i += 4) if (w[i + 3] === 1 && w[i] > -750 && w[i] < -743 && w[i + 2] > 316 && w[i + 2] < 331) expect(Math.abs((w[i] + 754) * 16 + (w[i + 2] - 330) * 14) / Math.hypot(16, 14), `${w[i]}, ${w[i + 2]}`).toBeLessThan(0.1);
  });

  it('vorové propusti mají hlavu z kvádrů, nižší zeď po proudu a svodidlo z klád proti proudu', () => {
    // čtyři zdi v centru, jedna s nižším koncem, dva pilíře v Troji, zeď slalomové dráhy a pilíř u elektrárny
    expect(walls.map((w) => w.kind[0]).join('')).toBe('lssslsslsslssssss');
    expect(walls.filter((w) => w.kind === 'logs')).toHaveLength(4);
    const over = (w: (typeof walls)[number]) => Math.max(...w.top.map((y, i) => y - w.water[i]));
    for (const w of walls) {
      expect(Math.min(...w.top.map((y, i) => y - w.water[i]))).toBeGreaterThan(0.1);
      if (Math.max(...w.water) > 0.5 || w.kind === 'logs') expect(over(w)).toBeLessThan(1.7);
      // hladina u zdi je ta, která u ní opravdu je
      const n = w.p.length / 2, x = w.p.reduce((a, v, i) => a + (i % 2 ? 0 : v), 0) / n, z = w.p.reduce((a, v, i) => a + (i % 2 ? v : 0), 0) / n, [, , tx, tz] = w.axis;
      const near = [-1, 1].map((e) => river.levels[river.poolNear(x - tz * 4 * e, z + tx * 4 * e, 3)]);
      expect(Math.min(...near.map((v) => Math.min(...w.water.map((q) => Math.abs(q - v))))), `${x}, ${z}`).toBeLessThan(0.01);
    }
  });

  it('u Staroměstského jezu na sebe obě hrany přepadu navazují', () => {
    // koruna přepadu: dvojice bodů s pěnou 1, mezi x −875 a −850 bez mezery
    const w = weirGeometry(river), edge: [number, number][] = [];
    for (let i = 0; i < w.length; i += 24) if (w[i + 3] === 1 && w[i + 2] > 380 && w[i + 2] < 400) edge.push([Math.min(w[i], w[i + 4]), Math.max(w[i], w[i + 4])]);
    for (let x = -875; x < -850; x += 0.5) expect(edge.filter(([a, b]) => x >= a - 0.01 && x <= b + 0.01).length, `x ${x}`).toBeGreaterThan(0);
    const segs = cutSegments(river.cuts), out: number[][] = [];
    splitByCuts([-867, 387, -865, 387, -865, 389, -867, 389], segs, out);
    expect(out.map((p) => piecePool(river, p, segs))).toEqual([3]);
  });

  it('mezi slalomovou dráhou a řekou v Troji stojí zeď, ne díra v hladině', () => {
    const w = walls[walls.length - 2];
    for (const [x, z] of [[412, -2788.5], [430, -2785.8], [445, -2783.4], [462, -2780.6], [474, -2778.8]]) {
      expect(odd(w.p, x, z) ? 'zeď' : 'díra', `${x}, ${z}`).toBe('zeď');
      expect(sampleHeight(data, x, z), `terén ${x}, ${z}`).toBeLessThan(river.levels[river.poolNear(x, z, 3)]);
    }
    // u horní vody koruna přesahuje hladinu, za jezem klesne k dolní
    expect(Math.max(...w.top)).toBeCloseTo(-3.8, 1);
    expect(Math.min(...w.top)).toBeCloseTo(-8.8, 1);
  });

  it('dlouhá dělicí zeď stojí mezi plavebním kanálem a řekou na Kampě i u Helmovského jezu', () => {
    const used = new Set<ArrayLike<number>>(); weirWalls(world.water, river, used);
    const long = lockWalls(world.water, river, used, world.bridges, lockSites(river));
    for (const [x, z, y] of [[-869.5, 410, 2.15], [-908, 552, 2.15], [-916, 700, 2.15]]) {
      const w = long.find((q) => odd(q.p, x, z));
      expect(w, `${x}, ${z}`).toBeDefined();
      expect(Math.max(...w!.top)).toBeCloseTo(y, 0);
    }
    const w = long.find((q) => Math.hypot(q.p[0] - 709, q.p[1] + 923) < 150)!;
    expect([Math.max(...w.water), Math.min(...w.water)].map((v) => Math.round(v * 10) / 10)).toEqual([0, -4.4]);
    // příčný řez klesající korunou slalomové dráhy je vodorovný
    const { position: p, normal: n } = weirWallGeometry([walls[walls.length - 2]]).attributes;
    for (let i = 0; i < p.count; i += 3) if (n.getY(i) > 0.99) {
      const y = [0, 1, 2].map((k) => p.getY(i + k));
      expect(Math.max(...y) - Math.min(...y)).toBeLessThan(1.4);
    }
  });

  it('země pod jezem v Troji nevyčnívá z dolní vody', () => {
    for (let z = -2772; z < -2745; z += 3) for (let x = 440; x < 461; x += 2) expect(sampleHeight(data, x, z), `${x}, ${z}`).toBeLessThan(-9.6);
  });

  it('břeh vedle jezu v Troji zůstává, jak ho dodala pipeline', () => {
    const raw = decodeTerrain(buf('terrain.bin'));
    for (const [x, z] of [[438, -2650], [436, -2650], [470, -2795]]) {
      expect(river.pool(x, z), `${x}, ${z} je souš`).toBe(0);
      expect(sampleHeight(data, x, z), `${x}, ${z}`).toBeGreaterThan(sampleHeight(raw, x, z) - 0.3);
    }
  });

  it('jez v Troji končí v pilíři u elektrárny, v jejím nátoku není přepad', () => {
    const w = weirGeometry(river), pier = walls[walls.length - 1];
    for (let i = 0; i < w.length; i += 4) if (w[i] > 425 && w[i] < 470) expect(w[i + 2], `${w[i]}, ${w[i + 2]}`).toBeLessThan(-2654);
    // pilíř zakrývá jámu, kterou mřížka terénu nechala pod hladinou, a drží nad horní vodou
    for (const [x, z] of [[445, -2656], [455, -2655]]) {
      expect(sampleHeight(data, x, z)).toBeLessThan(-4.4);
      expect(pointInRing(x, z, pier.p), `${x}, ${z}`).toBe(true);
    }
    expect(Math.min(...pier.top)).toBeCloseTo(-3.9);
    expect(river.pool(445, -2647)).toBe(river.pool(480, -2660));
  });

  it('koruna zdi přesně zakrývá svůj obrys', () => {
    for (const w of walls) if (w.kind === 'stone') {
      let outline = 0, crown = 0;
      for (let i = 0, j = w.p.length - 2; i < w.p.length; j = i, i += 2) outline += (w.p[j] * w.p[i + 1] - w.p[i] * w.p[j + 1]) / 2;
      const { position: p, normal: n } = weirWallGeometry([w]).attributes;
      for (let i = 0; i < p.count; i += 3) if (n.getY(i) > 0.99) crown += Math.abs((p.getX(i + 1) - p.getX(i)) * (p.getZ(i + 2) - p.getZ(i)) - (p.getX(i + 2) - p.getX(i)) * (p.getZ(i + 1) - p.getZ(i))) / 2;
      expect(Math.abs(crown - Math.abs(outline)), `${w.p[0]}, ${w.p[1]}`).toBeLessThan(0.1 + Math.abs(outline) * 0.002);
    }
  });

  it('stěny zdí koukají ven a klády od své osy', () => {
    const mesh = new RiverLocks([], { addSegs() {} } as unknown as Collision, {} as LockWater, walls.filter((w) => w.kind === 'stone')).weirs, p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal;
    let up = 0, down = 0, out = 0, inside = 0;
    const hit = (x: number, z: number) => walls.some((w) => w.kind === 'stone' && odd(w.p, x, z));
    for (let i = 0; i < p.count; i += 3) {
      if (n.getY(i) > 0.5) { up++; continue; }
      if (n.getY(i) < -0.5) { down++; continue; }
      const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
      // styk hlavy se zdí za jezem je uvnitř kamene
      if (hit(x + n.getX(i) * 0.05, z + n.getZ(i) * 0.05) && !hit(x - n.getX(i) * 0.05, z - n.getZ(i) * 0.05)) inside++; else out++;
    }
    expect([up > 30, down, out > 100, inside]).toEqual([true, 0, true, 0]);
    // objem uzavřené sítě klád je kladný, jen když všechny stěny koukají ven
    const g = weirWallGeometry(walls.filter((w) => w.kind === 'logs')).attributes.position;
    const [a, b, c] = [0, 1, 2].map(() => new Vector3()), o = new Vector3().fromBufferAttribute(g, 0);
    let volume = 0;
    for (let i = 0; i < g.count; i += 3) volume += a.fromBufferAttribute(g, i).sub(o).dot(b.fromBufferAttribute(g, i + 1).sub(o).cross(c.fromBufferAttribute(g, i + 2).sub(o))) / 6;
    expect(volume).toBeGreaterThan(40);
    expect(volume).toBeLessThan(150);
    expect((p.count + g.count) / 3).toBeLessThan(6000);
  });
});

describe('dělicí zdi komor a paty pilířů ve skutečných datech', () => {
  const world = decodeBase(buf('world/base.bin')), data = decodeTerrain(buf('terrain.bin'));
  const river = new RiverMask(world.water, readRiver() as RiverData, world.bbox), used = new Set<ArrayLike<number>>(), sites = lockSites(river);
  const weirs = weirWalls(world.water, river, used), walls = lockWalls(world.water, river, used, world.bridges, sites);
  sinkWeirHumps(data, river, weirs); lowerUnder(data, walls);
  const at = (x: number, z: number) => walls.filter((w) => pointInRing(x, z, w.p));

  it('stojí na Štvanici, u Janáčkova nábřeží a pod Hlávkovým mostem, propusti jezů se neopakují', () => {
    // střed zdi podle jejího obrysu
    const mid = (w: (typeof walls)[number]) => { const n = w.p.length / 2; return [w.p.reduce((a, v, i) => a + (i % 2 ? 0 : v), 0) / n, w.p.reduce((a, v, i) => a + (i % 2 ? v : 0), 0) / n]; };
    for (const [x, z] of [[1330, -815], [1220, -818], [1340, -785], [-888, 570], [-602, 1180], [710, -925]]) expect(walls.some((w) => { const [a, b] = mid(w); return Math.hypot(a - x, b - z) < 45; }), `${x}, ${z}`).toBe(true);
    for (const w of weirs) expect(at((w.p[0] + w.p[4]) / 2, (w.p[1] + w.p[5]) / 2)).toHaveLength(0);
  });
  it('koruna je nad oběma hladinami a obě strany zdi ji mají stejnou', () => {
    for (const { p, top, water, axis: [ox, oz, tx, tz] } of walls) {
      const s = top.map((_, i) => (p[i * 2] - ox) * tx + (p[i * 2 + 1] - oz) * tz);
      top.forEach((y, i) => {
        expect(y - water[i]).toBeGreaterThan(0.4);
        const k = river.poolNear(p[i * 2], p[i * 2 + 1], 2); if (k) expect(y).toBeGreaterThan(river.levels[k] + 0.4);
        for (let j = 0; j < i; j++) if (Math.abs(s[i] - s[j]) < 0.05) expect(Math.abs(y - top[j])).toBeLessThan(0.05);
      });
    }
  });
  it('vedle komory je koruna nad její plnou hladinou a dům na zdi neztratí zem', () => {
    let beside = 0;
    for (const { outline, high } of sites) for (let k = 0; k < outline.length; k++) {
      const [ax, az] = outline[k], [bx, bz] = outline[(k + 1) % outline.length], l = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s <= l; s += 2) for (const e of [-1.5, 1.5]) {
        const x = ax + ((bx - ax) * s - (bz - az) * e) / l, z = az + ((bz - az) * s + (bx - ax) * e) / l;
        for (const w of at(x, z)) {
          const near = w.top.reduce((a, y, i) => { const d = Math.hypot(w.p[i * 2] - x, w.p[i * 2 + 1] - z); return d < a[0] ? [d, y] : a; }, [Infinity, 0]);
          beside++; expect(near[1], `${x}, ${z}`).toBeGreaterThan(high + 0.4);
        }
      }
    }
    expect(beside).toBeGreaterThan(100);
    // dům 231315351 na dělicí zdi Štvanice: pod ním leží koruna, terén se skoro nezmění
    const before = decodeTerrain(buf('terrain.bin')); sinkWeirHumps(before, river, weirs);
    for (let x = 1222; x <= 1233; x++) for (const z of [-817, -818, -820]) expect(sampleHeight(before, x, z) - sampleHeight(data, x, z), `${x}, ${z}`).toBeLessThan(0.3);
  });
  it('terén zdí neprorůstá', () => {
    let through = 0, all = 0;
    for (const w of walls) {
      const xs = w.p.filter((_, i) => !(i % 2)), zs = w.p.filter((_, i) => i % 2);
      for (let x = Math.min(...xs); x < Math.max(...xs); x += 1) for (let z = Math.min(...zs); z < Math.max(...zs); z += 1) if (pointInRing(x, z, w.p)) {
        let top = 0, d = Infinity;
        for (let k = 0; k < w.top.length; k++) { const e = Math.hypot(w.p[k * 2] - x, w.p[k * 2 + 1] - z); if (e < d) { d = e; top = w.top[k]; } }
        all++; if (sampleHeight(data, x, z) > top) through++;
      }
    }
    console.log(`zdi komor: ${walls.length}, ${all} m², terén nad korunou ${through} m²`);
    expect(through / all).toBeLessThan(0.02);
  });
  function wallSurvey() {
    const all = [...weirs, ...walls], cut = wallCut(river, all)!, cuts = sites.map(lockCut), seen = new Set<string>();
    const bounds = all.map(w => planBounds(w.p));
    /** Nejbližší zeď. Pro souš stačí rozhodnout, zda je do pěti metrů. */
    const gap = (x: number, z: number, limit = Infinity) => {
      let d = Infinity;
      for (const { p, x0, x1, z0, z1 } of bounds) {
        const r = Math.min(limit, d);
        if (x < x0 - r || x > x1 + r || z < z0 - r || z > z1 + r) continue;
        for (let i = 0; i < p.length; i += 2) {
          const ax = p[i], az = p[i + 1], dx = p[(i + 2) % p.length] - ax, dz = p[(i + 3) % p.length] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
        }
      }
      return d;
    };
    const dry = (x: number, z: number) => !river.pool(x, z) && !at(x, z).length && gap(x, z, 5) > 5;
    let before = 0, after = 0, land = 0;
    const scan = (group: typeof walls) => {
      for (const w of group) for (let i = 0; i < w.p.length; i += 2) for (let dx = -20; dx <= 20; dx++) for (let dz = -20; dz <= 20; dz++) {
        const x = Math.round(w.p[i]) + dx, z = Math.round(w.p[i + 1]) + dz, k = `${x},${z}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if (at(x, z).length) continue;
        const pool = river.pool(x, z);
        if (!pool && gap(x, z, 5) > 5) { if (inWallCut(cut, x, z)) land++; continue; }
        if (!pool || sampleHeight(data, x, z) < river.levels[pool] + 0.05) continue;
        const d = gap(x, z); let shore = false;
        // okraj břehu patří k souši, ne ke zdi (řez se drží o krok masky dál)
        for (let j = 0; j < 16 && !shore; j++) for (const r of [d / 2, d, d + 4, d + 8]) if (dry(x + Math.cos(j * Math.PI / 8) * r, z + Math.sin(j * Math.PI / 8) * r)) { shore = true; break; }
        if (shore) continue;
        before++;
        if (!inWallCut(cut, x, z) && !cuts.some((c) => inLockCut(c, x, z))) after++;
      }
    };
    return { scan, counts: () => ({ before, after, land }) };
  }

  describe('okolí zdí komor', () => {
    let survey: ReturnType<typeof wallSurvey>;
    beforeAll(() => { survey = wallSurvey(); }, 5000);
    // Jeden společný seznam bodů, aby se překryvy sousedních zdí počítaly jen jednou.
    const batch = 4;
    for (let i = 0; i < walls.length; i += batch) beforeAll(() => {
      survey.scan(walls.slice(i, i + batch));
    }, 5000);

    it('mezi zdí a břehem netrčí z vody kužely dna a řez nesáhne na souš', () => {
      const { before, after, land } = survey.counts();
      console.log(`kužely dna u zdí: ${before} → ${after} m², vyříznutá souš ${land} m²`);
      expect(before).toBeGreaterThan(300); expect(after).toBeLessThan(before / 50); expect(land).toBe(0);
    });
  });
  it('kde se terén u zdí vynechává, zdi se kreslí i v nízké kvalitě', () => {
    const all = [...weirs, ...walls], cut = wallCut(river, all)!, locks = new RiverLocks([], { addSegs() {} } as unknown as Collision, {} as LockWater, all);
    const eye = new Vector3(), holes: string[] = [];
    // řez zředěný na 12 m, kamera po 40 m
    const open: number[] = [];
    for (let j = 0; j < cut.nz; j += 3) for (let i = 0; i < cut.nx; i += 3) if (cut.data[j * cut.nx + i]) open.push(cut.x0 + i * cut.cell, cut.z0 + j * cut.cell);
    expect(open.length).toBeGreaterThan(200);
    for (let x = cut.x0 - 480; x < cut.x0 + cut.nx * cut.cell + 480; x += 40) for (let z = cut.z0 - 480; z < cut.z0 + cut.nz * cut.cell + 480; z += 40) {
      let near = false;
      for (let i = 0; i < open.length && !near; i += 2) near = Math.hypot(open[i] - x, open[i + 1] - z) < QUAY_FAR;
      if (!near) continue;
      locks.updateView(eye.set(x, 5, z), 0.3);
      if (!locks.weirs.visible) holes.push(`${x},${z}`);
    }
    expect(holes).toEqual([]);
  });
  it('řez komory leží mezi lícem a zadní hranou zdi a končí ve vratech', () => {
    for (const s of sites) {
      const c = lockCut(s);
      for (const g of [s.upper, s.lower]) for (const [k, sign] of [[0, -1], [1, 1]] as const) {
        const [a, b] = [g[0], g[1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l * sign, uz = (b[1] - a[1]) / l * sign;
        const inward = g === s.upper ? 1 : -1, px = g[k][0] + c.axis[2] * inward * 2, pz = g[k][1] + c.axis[3] * inward * 2;
        expect(inLockCut(c, px - ux * 0.3, pz - uz * 0.3), `${s.kind} před lícem`).toBe(true);
        expect(inLockCut(c, px + ux * 1, pz + uz * 1), `${s.kind} za korunou`).toBe(false);
      }
    }
  });
  it('zdi stojí nejvýš 6 000 trojúhelníků', () => { expect(weirWallGeometry(walls).attributes.position.count / 3).toBeLessThan(6000); });
});

function odd(p: ArrayLike<number>, x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > z) !== (p[j + 1] > z) && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
}
